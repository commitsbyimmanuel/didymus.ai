import { CHAT_PROCESSING_TEXT } from "../data/chatCopy.js";
import { CHAT_CHURCHES } from "../data/churches.js";

// These keys are the API's protocol strings; editable display copy lives in chatCopy.js.
const API_STAGE_KEYS = new Map([
  ["Understanding your follow-up…", "followup"],
  ["Looking through the sermons…", "search"],
  ["Writing the answer…", "answer"],
]);

export function processingText(message) {
  const key = API_STAGE_KEYS.get(message);
  return key ? CHAT_PROCESSING_TEXT[key] : message;
}

export function processingStage(message) {
  return API_STAGE_KEYS.get(message) || "search";
}

// The dev server proxies /api; production talks directly to the public API.
// No credentials or model/retrieval settings belong in this client.
export const CHAT_API_BASE = import.meta.env?.DEV ? "" : "https://api.didymus.ai";
const HISTORY_TURNS = 6;
const MAX_REQUEST_BYTES = 128 * 1024;
const MAX_RECORD_CHARS = 256 * 1024;
const MAX_ANSWER_CHARS = 128 * 1024;
const REQUEST_TIMEOUT_MS = 190_000;

export class ChatError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ChatError";
    this.code = code;
  }
}

function protocolError() {
  return new ChatError("response", "The answer was interrupted. Please try again.");
}

function requestBody(question, messages) {
  const pairs = [];
  let user = null;
  for (const message of messages) {
    if (message.streaming || typeof message.content !== "string" || !message.content.trim()) continue;
    if (message.role === "user") user = { role: "user", content: message.content };
    else if (message.role === "assistant" && user) {
      pairs.push([user, {
        role: "assistant", content: message.content.replace(/\[S\d+\]/g, "").trim(),
      }]);
      user = null;
    }
  }
  const recent = [];
  for (const pair of pairs.slice(-HISTORY_TURNS).reverse()) {
    if (pair.some((message) => !message.content || message.content.length > 16000)) break;
    const trial = [pair, ...recent];
    const bytes = new TextEncoder().encode(JSON.stringify({ question, messages: trial.flat() }));
    if (bytes.byteLength > MAX_REQUEST_BYTES) break;
    recent.unshift(pair);
  }
  return JSON.stringify({ question, messages: recent.flat() });
}

function sourcesFrom(value) {
  if (!Array.isArray(value) || value.length > 30) throw protocolError();
  const seen = new Set();
  return value.map((source) => {
    if (!source || typeof source !== "object" || !/^S[1-9]\d*$/.test(source.id)
      || seen.has(source.id)
      || ["id", "title", "preacher", "date", "text"].some((key) => typeof source[key] !== "string")) {
      throw protocolError();
    }
    seen.add(source.id);
    return Object.fromEntries(["id", "title", "preacher", "date", "text"].map((key) => [key, source[key]]));
  });
}

function answerFrom(value) {
  if (!value || typeof value.answer !== "string" || !value.answer.trim()
    || value.answer.length > MAX_ANSWER_CHARS) throw protocolError();
  return { answer: value.answer, sources: sourcesFrom(value.sources) };
}

function httpError(response) {
  if (response.status === 429) {
    const seconds = Number(response.headers.get("Retry-After"));
    const wait = Number.isFinite(seconds) && seconds > 0 && seconds <= 3600
      ? ` Try again in about ${Math.ceil(seconds)} ${Math.ceil(seconds) === 1 ? "second" : "seconds"}.`
      : " Please try again later.";
    return new ChatError("busy", `The chat is busy.${wait}`);
  }
  if (response.status === 504) return new ChatError("timeout", "The answer took too long. Please try again.");
  if (response.status === 404) return new ChatError("unavailable", "Chat isn’t available for this church yet.");
  return new ChatError("unavailable", "The chat is unavailable right now. Please try again shortly.");
}

async function* readEvents(reader, checkAbort) {
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let buffer = "";
  let name = "message";
  let data = [];
  let recordSize = 0;
  while (true) {
    checkAbort();
    const { value, done } = await reader.read();
    checkAbort();
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    let newline;
    while ((newline = /[\r\n]/.exec(buffer))) {
      const index = newline.index;
      // A CRLF separator may itself be split across network chunks.
      if (!done && buffer[index] === "\r" && index === buffer.length - 1) break;
      const separator = buffer[index] === "\r" && buffer[index + 1] === "\n" ? 2 : 1;
      const line = buffer.slice(0, index);
      buffer = buffer.slice(index + separator);
      recordSize += line.length;
      if (recordSize > MAX_RECORD_CHARS) throw protocolError();
      if (!line) {
        if (data.length) yield { name, data: data.join("\n") };
        name = "message";
        data = [];
        recordSize = 0;
      } else if (!line.startsWith(":")) {
        const colon = line.indexOf(":");
        const field = colon < 0 ? line : line.slice(0, colon);
        const fieldValue = colon < 0 ? "" : line.slice(colon + 1).replace(/^ /, "");
        if (field === "event") name = fieldValue;
        else if (field === "data") data.push(fieldValue);
      }
    }
    if (buffer.length + recordSize > MAX_RECORD_CHARS) throw protocolError();
    if (done) return;
  }
}

export async function askChurch({
  churchId, question, messages = [], signal, onStage = () => {},
  onSources = () => {}, onDelta = () => {},
}) {
  if (signal?.aborted) throw new DOMException("Request cancelled", "AbortError");
  if (!CHAT_CHURCHES.some((church) => church.id === churchId)) {
    throw new ChatError("unavailable", "Chat isn’t available for this church yet.");
  }
  question = question.trim();
  if (!question || question.length > 4000) {
    throw new ChatError("question", "Enter a question of up to 4,000 characters.");
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener("abort", abort, { once: true });
  let timedOut = false;
  const timeout = setTimeout(() => { timedOut = true; controller.abort(); }, REQUEST_TIMEOUT_MS);
  let response;
  let reader;
  const cancelReader = () => { reader?.cancel().catch(() => {}); };
  const checkAbort = () => {
    if (controller.signal.aborted) throw new DOMException("Request cancelled", "AbortError");
  };
  try {
    response = await fetch(`${CHAT_API_BASE}/api/churches/${encodeURIComponent(churchId)}/chat/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
      body: requestBody(question, messages),
      signal: controller.signal,
      credentials: "omit",
      cache: "no-store",
    });
    checkAbort();
    if (!response.ok) throw httpError(response);
    if (!response.headers.get("Content-Type")?.toLowerCase().startsWith("text/event-stream")
      || !response.body) throw protocolError();
    reader = response.body.getReader();
    controller.signal.addEventListener("abort", cancelReader, { once: true });
    let answerLength = 0;
    for await (const record of readEvents(reader, checkAbort)) {
      if (!["stage", "sources", "delta", "complete", "error"].includes(record.name)) continue;
      let event;
      try { event = JSON.parse(record.data); } catch { throw protocolError(); }
      if (!event || typeof event !== "object") throw protocolError();
      if (record.name === "stage") {
        if (typeof event.message !== "string") throw protocolError();
        onStage(event.message);
      } else if (record.name === "sources") onSources(sourcesFrom(event.sources));
      else if (record.name === "delta") {
        if (typeof event.text !== "string") throw protocolError();
        answerLength += event.text.length;
        if (answerLength > MAX_ANSWER_CHARS) throw protocolError();
        onDelta(event.text);
      } else if (record.name === "complete") return answerFrom(event);
      else if (record.name === "error") {
        if (event.code === "timeout") {
          throw new ChatError("timeout", "The answer took too long. Please try again.");
        }
        throw new ChatError("upstream", "The answer couldn’t be completed. Please try again.");
      }
    }
    throw protocolError();
  } catch (error) {
    if (signal?.aborted) throw new DOMException("Request cancelled", "AbortError");
    if (timedOut) throw new ChatError("timeout", "The answer took too long. Please try again.");
    if (error instanceof ChatError) throw error;
    throw new ChatError("connection", "Couldn’t connect to the chat. Please try again shortly.");
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
    controller.signal.removeEventListener("abort", cancelReader);
    if (reader) {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    } else await response?.body?.cancel().catch(() => {});
  }
}
