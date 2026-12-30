import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { askChurch, CHAT_API_BASE, ChatError, processingText } from "./churchChat.js";
import { CHAT_PROCESSING_TEXT } from "../data/chatCopy.js";
import { CHAT_CHURCHES, CHURCHES } from "../data/churches.js";

const source = { id: "S1", title: "A sermon", preacher: "A preacher", date: "2025-07-20T00:00:00Z", text: "A complete sermon excerpt." };
const final = { answer: "Believers may suffer. [S1]", sources: [source] };
const request = { churchId: "rak-evangelical", question: "Will believers suffer?" };
const frame = (name, data, newline = "\n") => `event: ${name}${newline}data: ${JSON.stringify(data)}${newline}${newline}`;

function response(text, chunkSize = 23) {
  const bytes = new TextEncoder().encode(text);
  let position = 0;
  return new Response(new ReadableStream({
    pull(controller) {
      if (position === bytes.length) return controller.close();
      controller.enqueue(bytes.slice(position, position + chunkSize));
      position = Math.min(position + chunkSize, bytes.length);
    },
  }), { headers: { "Content-Type": "text/event-stream; charset=utf-8" } });
}

function mockFetch(context, text = frame("complete", final), chunkSize) {
  return context.mock.method(globalThis, "fetch", async () => response(text, chunkSize));
}

test("posts to the live API and forwards stage, source and incremental text events", async (context) => {
  const events = [];
  const wire = frame("stage", { message: "Looking through the sermons…" })
    + frame("sources", { sources: [source] })
    + frame("delta", { text: "Believers " }) + frame("delta", { text: "may suffer. [S1]" })
    + frame("complete", final);
  const fetch = mockFetch(context, wire);
  const answer = await askChurch({ ...request,
    onStage: (message) => events.push(["stage", message]),
    onSources: (sources) => events.push(["sources", sources]),
    onDelta: (text) => events.push(["delta", text]),
  });
  assert.deepEqual(answer, final);
  assert.deepEqual(events.map(([type]) => type), ["stage", "sources", "delta", "delta"]);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, `${CHAT_API_BASE}/api/churches/rak-evangelical/chat/stream`);
  assert.equal(options.method, "POST");
  assert.equal(options.credentials, "omit");
  assert.equal(options.headers.Accept, "text/event-stream");
  assert.deepEqual(JSON.parse(options.body), { question: request.question, messages: [] });
});

test("RAK and ECCD lead the map and are the only churches with chat", async (context) => {
  const fetch = mockFetch(context);
  assert.deepEqual(CHURCHES.slice(0, 2).map((church) => church.id), ["rak-evangelical", "eccd-dubai"]);
  assert.deepEqual(CHAT_CHURCHES, CHURCHES.slice(0, 2));
  assert.deepEqual(await askChurch({ ...request, churchId: "eccd-dubai" }), final);
  assert.equal(fetch.mock.calls[0].arguments[0], `${CHAT_API_BASE}/api/churches/eccd-dubai/chat/stream`);
  for (const church of CHURCHES.slice(2)) {
    await assert.rejects(askChurch({ ...request, churchId: church.id }), { code: "unavailable" });
  }
  assert.equal(fetch.mock.callCount(), 1);
});

test("decodes multibyte UTF-8 and CRLF even when every byte is a separate chunk", async (context) => {
  const answer = { answer: "God’s care — سلام 🙏 [S1]", sources: [source] };
  mockFetch(context, "\uFEFF: keep-alive\r\n\r\n" + frame("complete", answer, "\r\n"), 1);
  assert.deepEqual(await askChurch(request), answer);
});

test("original API stages resolve to the user's editable processing copy", async (context) => {
  mockFetch(context,
    frame("stage", { message: "Understanding your follow-up…" })
    + frame("stage", { message: "Looking through the sermons…" })
    + frame("stage", { message: "Writing the answer…" })
    + frame("complete", final),
  );
  const displayed = [];
  await askChurch({ ...request, onStage: (message) => displayed.push(processingText(message)) });
  assert.deepEqual(displayed, [
    CHAT_PROCESSING_TEXT.followup, CHAT_PROCESSING_TEXT.search, CHAT_PROCESSING_TEXT.answer,
  ]);
  assert.equal(processingText("A future server stage"), "A future server stage");
});

test("supports multiline data, CR separators, comments and future event types", async (context) => {
  const wire = ": keep-alive\r\revent: future\rdata: not JSON\r\r"
    + 'event: complete\rdata: {"answer":"No sources",\rdata: "sources":[]}\r\r';
  mockFetch(context, wire, 1);
  assert.deepEqual(await askChurch(request), { answer: "No sources", sources: [] });
});

test("the complete event is authoritative and does not append duplicate answer text", async (context) => {
  mockFetch(context, frame("delta", { text: "Draft wording" }) + frame("complete", final));
  let draft = "";
  const answer = await askChurch({ ...request, onDelta: (text) => { draft += text; } });
  assert.equal(draft, "Draft wording");
  assert.equal(answer.answer, final.answer);
});

test("a completed answer with no retrieved sources requires no deltas", async (context) => {
  const answer = { answer: "I couldn’t find supporting sermon excerpts.", sources: [] };
  mockFetch(context, frame("sources", { sources: [] }) + frame("complete", answer));
  assert.deepEqual(await askChurch(request), answer);
});

test("sends only six recent complete Q&A pairs without UI metadata or old citations", async (context) => {
  const fetch = mockFetch(context);
  const messages = Array.from({ length: 9 }, (_, index) => [
    { id: `u${index}`, role: "user", content: `Question ${index}` },
    { id: `a${index}`, role: "assistant", content: `Answer ${index} [S1]`, sources: [{ text: "OLD_CHUNK_SECRET" }] },
  ]).flat();
  messages.push({ role: "user", content: "Unanswered" }, { role: "assistant", content: "Partial", streaming: true });
  await askChurch({ ...request, messages });
  const body = fetch.mock.calls[0].arguments[1].body;
  const history = JSON.parse(body).messages;
  assert.equal(history.length, 12);
  assert.equal(history[0].content, "Question 3");
  assert.equal(history.at(-1).content, "Answer 8");
  assert.ok(history.every((message) => Object.keys(message).sort().join() === "content,role"));
  assert.doesNotMatch(body, /OLD_CHUNK_SECRET|\[S1\]|Unanswered|Partial/);
});

test("drops old complete pairs to fit the UTF-8 request-size limit", async (context) => {
  const fetch = mockFetch(context);
  const messages = Array.from({ length: 6 }, () => [
    { role: "user", content: "🙏".repeat(7000) },
    { role: "assistant", content: "🙏".repeat(7000) },
  ]).flat();
  await askChurch({ ...request, question: "س".repeat(4000), messages });
  const body = fetch.mock.calls[0].arguments[1].body;
  assert.ok(new TextEncoder().encode(body).byteLength <= 128 * 1024);
  assert.equal(JSON.parse(body).messages.length, 4);
});

test("a truncated stream or unterminated completion cannot commit a partial answer", async (context) => {
  for (const wire of [frame("delta", { text: "Partial text" }), frame("complete", final).trimEnd()]) {
    const fetch = mockFetch(context, wire);
    await assert.rejects(askChurch(request), { name: "ChatError", code: "response" });
    assert.equal(fetch.mock.callCount(), 1);
    fetch.mock.restore();
  }
});

test("error events reject partial answers and do not expose provider details", async (context) => {
  mockFetch(context, frame("delta", { text: "Partial" })
    + frame("error", { code: "upstream_error", message: "PRIVATE_PROVIDER_DETAILS" }));
  await assert.rejects(askChurch(request), (error) => error.code === "upstream" && !error.message.includes("PRIVATE"));
});

test("server timeout events produce a retryable timeout message", async (context) => {
  mockFetch(context, frame("error", { code: "timeout" }));
  await assert.rejects(askChurch(request), { code: "timeout" });
});

test("malformed JSON, invalid source metadata and empty answers fail safely", async (context) => {
  for (const wire of [
    "event: complete\ndata: {broken}\n\n",
    frame("sources", { sources: [source, source] }),
    frame("sources", { sources: [{ id: "S1" }] }),
    frame("complete", { answer: "", sources: [] }),
    frame("complete", { answer: "Answer", sources: [{ ...source, id: "unknown" }] }),
  ]) {
    const fetch = mockFetch(context, wire);
    await assert.rejects(askChurch(request), { code: "response" });
    fetch.mock.restore();
  }
});

test("HTML returned by a proxy is never treated as an answer", async (context) => {
  context.mock.method(globalThis, "fetch", async () => new Response("<html>Login</html>", {
    headers: { "Content-Type": "text/html" },
  }));
  await assert.rejects(askChurch(request), { code: "response" });
});

test("rate limiting respects Retry-After and never automatically repeats a billed request", async (context) => {
  const fetch = context.mock.method(globalThis, "fetch", async () => new Response("PRIVATE", {
    status: 429, headers: { "Retry-After": "17" },
  }));
  await assert.rejects(askChurch(request), (error) => error.code === "busy" && error.message.includes("17 seconds"));
  assert.equal(fetch.mock.callCount(), 1);
});

test("other HTTP failures show public errors without raw response bodies", async (context) => {
  for (const [status, code] of [[403, "unavailable"], [404, "unavailable"], [502, "unavailable"], [504, "timeout"]]) {
    const fetch = context.mock.method(globalThis, "fetch", async () => new Response("PRIVATE", { status }));
    await assert.rejects(askChurch(request), (error) => error instanceof ChatError && error.code === code && !error.message.includes("PRIVATE"));
    fetch.mock.restore();
  }
});

test("DNS/network failures produce an error without a saved-answer fallback", async (context) => {
  const fetch = context.mock.method(globalThis, "fetch", async () => { throw new TypeError("Failed to fetch"); });
  await assert.rejects(askChurch(request), { code: "connection" });
  assert.equal(fetch.mock.callCount(), 1);
});

test("an already cancelled request never fetches", async (context) => {
  const fetch = mockFetch(context);
  await assert.rejects(askChurch({ ...request, signal: AbortSignal.abort() }), { name: "AbortError" });
  assert.equal(fetch.mock.callCount(), 0);
});

test("cancellation reaches fetch while it waits for response headers", async (context) => {
  let aborted = false;
  context.mock.method(globalThis, "fetch", (_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => {
      aborted = true;
      reject(new DOMException("Cancelled", "AbortError"));
    }, { once: true });
  }));
  const controller = new AbortController();
  const promise = askChurch({ ...request, signal: controller.signal });
  controller.abort();
  await assert.rejects(promise, { name: "AbortError" });
  assert.ok(aborted);
});

test("starting a new chat can cancel an open stream and release its reader", async (context) => {
  let cancelled = false;
  const controller = new AbortController();
  const bytes = new TextEncoder().encode(frame("delta", { text: "Partial" }));
  context.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({
    start(stream) { stream.enqueue(bytes); },
    cancel() { cancelled = true; },
  }), { headers: { "Content-Type": "text/event-stream" } }));
  await assert.rejects(askChurch({ ...request, signal: controller.signal,
    onDelta: () => controller.abort(),
  }), { name: "AbortError" });
  assert.ok(cancelled);
});

test("completion cancels remaining transport data rather than waiting for EOF", async (context) => {
  let cancelled = false;
  context.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({
    start(stream) { stream.enqueue(new TextEncoder().encode(frame("complete", final))); },
    cancel() { cancelled = true; },
  }), { headers: { "Content-Type": "text/event-stream" } }));
  assert.deepEqual(await askChurch(request), final);
  assert.ok(cancelled);
});

test("invalid questions and unsupported churches never reach the API", async (context) => {
  const fetch = mockFetch(context);
  for (const override of [{ question: " " }, { question: "x".repeat(4001) }, { churchId: "other" }]) {
    await assert.rejects(askChurch({ ...request, ...override }), ChatError);
  }
  assert.equal(fetch.mock.callCount(), 0);
});

test("the client deadline aborts a stalled request", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  context.mock.method(globalThis, "fetch", (_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")), { once: true });
  }));
  const rejection = assert.rejects(askChurch(request), { code: "timeout" });
  context.mock.timers.tick(190_000);
  await rejection;
});

test("consumes actual chunked HTTP responses using the backend SSE contract", async (context) => {
  const nativeFetch = globalThis.fetch;
  let received;
  const server = createServer(async (incoming, outgoing) => {
    incoming.setEncoding("utf8");
    let body = "";
    for await (const chunk of incoming) body += chunk;
    received = JSON.parse(body);
    outgoing.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    outgoing.write(": keep-alive\n\n" + frame("sources", { sources: [source] }));
    await delay(2);
    outgoing.write(frame("delta", { text: "Believers may suffer. [S1]" }));
    await delay(2);
    outgoing.end(frame("complete", final));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.mock.method(globalThis, "fetch", (_, options) => nativeFetch(`http://127.0.0.1:${server.address().port}/chat`, options));
  try {
    assert.deepEqual(await askChurch(request), final);
    assert.equal(received.question, request.question);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
