import { CHAT_HAPTICS } from "../data/chatHaptics.js";

const STORAGE_KEY = "didymus.chat.haptics";

export function createChatHaptics({ browser = globalThis, config = CHAT_HAPTICS } = {}) {
  const navigator = browser.navigator;
  const document = browser.document;
  // Detect the API and a touch-oriented device, without assuming a particular browser.
  const supported = typeof navigator?.vibrate === "function"
    && browser.matchMedia?.("(pointer: coarse)").matches === true;
  let preference;
  try { preference = browser.localStorage?.getItem(STORAGE_KEY); } catch { /* Storage can be disabled. */ }
  let enabled = supported && (preference === "on" || (preference !== "off"
    && config.enabledByDefault && !browser.matchMedia?.("(prefers-reduced-motion: reduce)").matches));
  let mode = "idle";
  let timer = null;
  let lastStreamPulse = -Infinity;
  let hasVibrated = false;

  function canVibrate() {
    return supported && enabled && document?.visibilityState === "visible"
      && navigator.userActivation?.hasBeenActive !== false;
  }

  function vibrate(pattern) {
    if (!canVibrate()) return;
    // A device/OS may refuse vibration even when the browser exposes the API.
    try { hasVibrated = navigator.vibrate(pattern) !== false || hasVibrated; } catch { /* Best effort. */ }
  }

  function pause() {
    if (timer !== null) browser.clearInterval(timer);
    timer = null;
    if (hasVibrated) {
      try { navigator.vibrate(0); } catch { /* Never interrupt the chat. */ }
      hasVibrated = false;
    }
  }

  function think() {
    if (!canVibrate()) return;
    vibrate(config.processingPattern);
    timer = browser.setInterval(() => vibrate(config.processingPattern), config.processingIntervalMs);
  }

  function stop() {
    mode = "idle";
    pause();
  }

  function visibilityChanged() {
    pause();
    if (mode === "processing") think();
  }

  return {
    supported,
    get enabled() { return enabled; },
    setEnabled(value) {
      enabled = supported && Boolean(value);
      try { browser.localStorage?.setItem(STORAGE_KEY, enabled ? "on" : "off"); } catch { /* Optional persistence. */ }
      pause();
      if (mode === "processing") think();
      return enabled;
    },
    startProcessing() {
      stop();
      lastStreamPulse = -Infinity;
      mode = "processing";
      think();
    },
    onText() {
      if (mode === "idle") return;
      if (mode !== "streaming") {
        pause();
        mode = "streaming";
      }
      if (!canVibrate()) return;
      const now = browser.performance.now();
      if (now - lastStreamPulse < config.streamIntervalMs) return;
      lastStreamPulse = now;
      vibrate(config.streamPulseMs);
    },
    stop,
    attach() {
      if (supported) {
        document.addEventListener("visibilitychange", visibilityChanged);
        browser.addEventListener("pagehide", stop);
      }
      return () => {
        if (supported) {
          document.removeEventListener("visibilitychange", visibilityChanged);
          browser.removeEventListener("pagehide", stop);
        }
        stop();
      };
    },
  };
}
