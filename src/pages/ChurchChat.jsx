import { useEffect, useRef, useState } from "react";
import { RAK_CHAT_PROMPTS } from "../data/chatPrompts";
import { CHAT_PROCESSING_ANIMATIONS, CHAT_PROCESSING_TEXT } from "../data/chatCopy";
import { askChurch, ChatError, processingStage, processingText } from "../services/churchChat";
import { createChatHaptics } from "../services/chatHaptics";
import ChatAnswer from "../ui/ChatAnswer";
import "./church-chat.css";

const STATUS_IMAGES = import.meta.env.CHAT_STATUS_IMAGES;

function SendIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 19V5m-6 6 6-6 6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function HapticsIcon({ enabled }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="8" y="4" width="8" height="16" rx="2" />
      {enabled
        ? <path d="m4 7-2 3 2 4-2 3m18-10 2 3-2 4 2 3" />
        : <path d="m3 3 18 18" />}
    </svg>
  );
}

export default function ChurchChat({ church }) {
  const [messages, setMessages] = useState([]);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [stage, setStage] = useState("");
  const [stageKind, setStageKind] = useState("search");
  const activeAnimation = CHAT_PROCESSING_ANIMATIONS[stageKind] || "search";
  const [haptics] = useState(() => createChatHaptics());
  const [hapticsEnabled, setHapticsEnabled] = useState(() => haptics.enabled);
  const requestRef = useRef(null);
  const inputRef = useRef(null);
  const endRef = useRef(null);
  const followRef = useRef(true);
  const messageSequenceRef = useRef(0);

  useEffect(() => () => requestRef.current?.abort(), []);
  useEffect(() => haptics.attach(), [haptics]);

  useEffect(() => {
    if ((messages.length || pending) && followRef.current) {
      endRef.current?.scrollIntoView({ block: "end", behavior: "instant" });
    }
  }, [messages, pending]);

  useEffect(() => {
    const input = inputRef.current;
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 160)}px`;
  }, [draft]);

  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${church.name} · Chat · didymus.ai`;
    return () => { document.title = previousTitle; };
  }, [church.name]);

  const startNewChat = () => {
    haptics.stop();
    followRef.current = true;
    requestRef.current?.abort();
    requestRef.current = null;
    setMessages([]);
    setDraft("");
    setPending(false);
    setError("");
    setStage("");
    setStageKind("search");
    inputRef.current?.focus();
  };

  const send = async (value) => {
    const question = value.trim();
    if (!question || question.length > 4000 || requestRef.current) return;
    const controller = new AbortController();
    requestRef.current = controller;
    followRef.current = true;
    // These IDs only identify rows in this mounted chat; no secure-context API is needed.
    const turn = ++messageSequenceRef.current;
    const userMessage = { id: `user-${turn}`, role: "user", content: question };
    const assistantId = `assistant-${turn}`;
    let responseSources = [];
    const isCurrent = () => requestRef.current === controller && !controller.signal.aborted;
    const previous = messages;
    setMessages((current) => [...current, userMessage]);
    setDraft("");
    setError("");
    setPending(true);
    setStage(CHAT_PROCESSING_TEXT.search);
    setStageKind("search");

    try {
      haptics.startProcessing();
      const result = await askChurch({
        churchId: church.id, question, messages: previous, signal: controller.signal,
        onStage: (message) => {
          if (!isCurrent()) return;
          setStage(processingText(message));
          setStageKind(processingStage(message));
        },
        onSources: (sources) => {
          if (!isCurrent()) return;
          responseSources = sources;
          setMessages((current) => current.map((message) => message.id === assistantId
            ? { ...message, sources } : message));
        },
        onDelta: (text) => {
          if (!isCurrent() || !text) return;
          haptics.onText();
          setMessages((current) => {
            const existing = current.find((message) => message.id === assistantId);
            if (existing) return current.map((message) => message.id === assistantId
              ? { ...message, content: message.content + text } : message);
            return [...current, {
              id: assistantId, role: "assistant", content: text,
              sources: responseSources, streaming: true,
            }];
          });
        },
      });
      if (!isCurrent()) return;
      const answer = { id: assistantId, role: "assistant", content: result.answer, sources: result.sources };
      setMessages((current) => current.some((message) => message.id === assistantId)
        ? current.map((message) => message.id === assistantId ? answer : message)
        : [...current, answer]);
    } catch (failure) {
      if (failure.name === "AbortError" || !isCurrent()) return;
      setMessages((current) => current.filter((message) => message.id !== userMessage.id && message.id !== assistantId));
      setDraft((current) => current || question);
      setError(failure instanceof ChatError ? failure.message : "The answer couldn’t be completed. Please try again.");
    } finally {
      // A cancelled answer must not update a new conversation's loading state.
      if (requestRef.current === controller) {
        haptics.stop();
        requestRef.current = null;
        setPending(false);
        inputRef.current?.focus();
      }
    }
  };

  return (
    <main className="chat-page">
      <header className="site-header chat-header">
        <a className="brand" href="/" aria-label="didymus.ai home">didymus<span>.</span>ai</a>
        <nav className="chat-nav" aria-label="Chat navigation">
          <a href="/">Back to map</a>
          <button type="button" className="new-chat" onClick={startNewChat}>New chat <span aria-hidden="true">+</span></button>
        </nav>
      </header>

      <div className="chat-scroll" onScroll={(event) => {
        const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
        followRef.current = scrollHeight - scrollTop - clientHeight < 80;
      }}>
        <div className="chat-content">
          <section className="chat-intro" aria-labelledby="chat-title">
            <h1 id="chat-title">You’re exploring <span>{church.name}</span>.</h1>
            <p>{church.city}, {church.country}</p>
          </section>

          {messages.length === 0 && (
            <section className="chat-welcome" aria-label="Suggested questions">
              <p>What would you like to know about the preaching at this church?</p>
              <div className="chat-suggestions">
                {RAK_CHAT_PROMPTS.map((question) => (
                  <button type="button" key={question} onClick={() => send(question)}>
                    <span>{question}</span><span aria-hidden="true">↗</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="chat-messages" aria-label="Conversation" role="log" aria-live="polite" aria-relevant="additions text" aria-busy={pending}>
            {messages.map((message) => (
              <article key={message.id} className={`chat-message chat-message-${message.role}`} aria-label={message.role === "user" ? "You" : "didymus.ai"}>
                <div className={`chat-avatar chat-avatar-${message.role}`} aria-hidden="true">{message.role === "user" ? "Y" : "d"}</div>
                <div className="chat-message-body">
                  <span className="chat-author">{message.role === "user" ? "You" : "didymus.ai"}</span>
                  {message.role === "assistant" ? <ChatAnswer answer={message.content} sources={message.sources} /> : <p>{message.content}</p>}
                </div>
              </article>
            ))}
          </section>
          {/* Keep both image elements mounted so requests reuse them across replies. */}
          <p className="chat-pending" role="status" hidden={!pending || messages.some((message) => message.streaming)}>
            <img className="chat-pending-icon" src={STATUS_IMAGES.search}
              width="36" height="36" alt="" aria-hidden="true" draggable="false"
              loading="eager" decoding="async" fetchPriority="low" hidden={activeAnimation !== "search"} />
            <img className="chat-pending-icon" src={STATUS_IMAGES.answer}
              width="36" height="36" alt="" aria-hidden="true" draggable="false"
              loading="eager" decoding="async" fetchPriority="low" hidden={activeAnimation !== "answer"} />
            <span>{stage}</span>
          </p>
          <div ref={endRef} />
        </div>
      </div>

      <footer className="chat-footer">
        <div className="chat-composer-wrap">
          {error && <p className="chat-error" role="alert">{error}</p>}
          <form className="chat-composer" onSubmit={(event) => { event.preventDefault(); send(draft); }}>
            <label className="sr-only" htmlFor="chat-question">Ask about this church</label>
            {haptics.supported && (
              <button className="chat-haptics" type="button" aria-label="Haptics" aria-pressed={hapticsEnabled}
                title={hapticsEnabled ? "Turn haptics off" : "Turn haptics on"}
                onClick={() => setHapticsEnabled(haptics.setEnabled(!hapticsEnabled))}>
                <HapticsIcon enabled={hapticsEnabled} />
              </button>
            )}
            <textarea
              ref={inputRef}
              id="chat-question"
              name="question"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  send(draft);
                }
              }}
              placeholder="Ask about this church…"
              rows={1}
              maxLength={4000}
              aria-describedby="chat-note"
            />
            <button className="chat-send" type="submit" aria-label="Send question" disabled={!draft.trim() || pending}><SendIcon /></button>
          </form>
          <p className="chat-note" id="chat-note">Answers are based on sermon excerpts. Check the sources for context.</p>
        </div>
      </footer>
    </main>
  );
}
