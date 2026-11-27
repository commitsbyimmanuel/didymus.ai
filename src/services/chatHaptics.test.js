import assert from "node:assert/strict";
import { test } from "node:test";
import { CHAT_HAPTICS } from "../data/chatHaptics.js";
import { createChatHaptics } from "./chatHaptics.js";

function phone(context, { coarse = true, reducedMotion = false } = {}) {
  context.mock.timers.enable({ apis: ["setInterval", "Date"], now: 0 });
  const storage = new Map();
  const browser = Object.assign(new EventTarget(), {
    navigator: { vibrate: context.mock.fn(() => true), userActivation: { hasBeenActive: true } },
    document: Object.assign(new EventTarget(), { visibilityState: "visible" }),
    matchMedia: (query) => ({ matches: query === "(pointer: coarse)" ? coarse : reducedMotion }),
    localStorage: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
    performance: { now: () => Date.now() },
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
  });
  const patterns = () => browser.navigator.vibrate.mock.calls.map((call) => call.arguments[0]);
  const visibility = (value) => {
    browser.document.visibilityState = value;
    browser.document.dispatchEvent(new Event("visibilitychange"));
  };
  return { browser, patterns, visibility, haptics: createChatHaptics({ browser }) };
}

test("opening the chat does not vibrate; processing repeats a short double pulse", (context) => {
  const { haptics, patterns } = phone(context);
  const detach = haptics.attach();
  context.mock.timers.tick(10_000);
  assert.deepEqual(patterns(), []);
  haptics.startProcessing();
  assert.deepEqual(patterns(), [CHAT_HAPTICS.processingPattern]);
  context.mock.timers.tick(CHAT_HAPTICS.processingIntervalMs - 1);
  assert.equal(patterns().length, 1);
  context.mock.timers.tick(1);
  assert.deepEqual(patterns(), [CHAT_HAPTICS.processingPattern, CHAT_HAPTICS.processingPattern]);
  detach();
});

test("first text cancels thinking pulses and fast text chunks produce bounded taps without a backlog", (context) => {
  const { haptics, patterns } = phone(context);
  haptics.startProcessing();
  haptics.onText();
  assert.deepEqual(patterns(), [CHAT_HAPTICS.processingPattern, 0, CHAT_HAPTICS.streamPulseMs]);
  for (let chunk = 0; chunk < 100; chunk++) haptics.onText();
  context.mock.timers.tick(CHAT_HAPTICS.streamIntervalMs - 1);
  haptics.onText();
  assert.equal(patterns().length, 3);
  context.mock.timers.tick(1);
  haptics.onText();
  assert.equal(patterns().length, 4);
  context.mock.timers.tick(10_000);
  assert.equal(patterns().length, 4, "no taps while text is stalled");
  haptics.stop();
});

test("stopping cancels the current pattern, future thinking pulses and late text callbacks", (context) => {
  const { haptics, patterns } = phone(context);
  haptics.startProcessing();
  haptics.stop();
  const stopped = [...patterns()];
  assert.equal(stopped.at(-1), 0);
  context.mock.timers.tick(10_000);
  haptics.onText();
  haptics.stop();
  assert.deepEqual(patterns(), stopped);
});

test("hiding pauses immediately; returning resumes only pending processing, not a stream backlog", (context) => {
  const { haptics, patterns, visibility } = phone(context);
  const detach = haptics.attach();
  haptics.startProcessing();
  visibility("hidden");
  assert.equal(patterns().at(-1), 0);
  const hiddenCount = patterns().length;
  context.mock.timers.tick(10_000);
  assert.equal(patterns().length, hiddenCount);
  visibility("visible");
  assert.deepEqual(patterns().at(-1), CHAT_HAPTICS.processingPattern);
  haptics.onText();
  visibility("hidden");
  context.mock.timers.tick(10_000);
  haptics.onText();
  const streamingCount = patterns().length;
  visibility("visible");
  assert.equal(patterns().length, streamingCount);
  haptics.onText();
  assert.equal(patterns().at(-1), CHAT_HAPTICS.streamPulseMs);
  detach();
});

test("page exit and unmount cleanup stop all haptics and remove visibility listeners", (context) => {
  const { browser, haptics, patterns, visibility } = phone(context);
  const detach = haptics.attach();
  haptics.startProcessing();
  browser.dispatchEvent(new Event("pagehide"));
  const exited = [...patterns()];
  context.mock.timers.tick(10_000);
  visibility("hidden");
  visibility("visible");
  haptics.onText();
  assert.deepEqual(patterns(), exited);
  haptics.startProcessing();
  detach();
  const detached = [...patterns()];
  visibility("hidden");
  visibility("visible");
  context.mock.timers.tick(10_000);
  assert.deepEqual(patterns(), detached);
});

test("turning haptics off stops an active reply and persists the preference", (context) => {
  const { browser, haptics, patterns } = phone(context);
  haptics.startProcessing();
  assert.equal(haptics.setEnabled(false), false);
  const disabled = [...patterns()];
  context.mock.timers.tick(10_000);
  haptics.onText();
  assert.deepEqual(patterns(), disabled);
  assert.equal(createChatHaptics({ browser }).enabled, false);
  assert.equal(haptics.setEnabled(true), true);
  haptics.onText();
  assert.equal(patterns().at(-1), CHAT_HAPTICS.streamPulseMs);
  assert.equal(createChatHaptics({ browser }).enabled, true);
  haptics.stop();
});

test("reduced motion defaults to no haptics, but an explicit choice is remembered", (context) => {
  const { browser, haptics, patterns } = phone(context, { reducedMotion: true });
  assert.equal(haptics.enabled, false);
  haptics.startProcessing();
  assert.deepEqual(patterns(), []);
  haptics.setEnabled(true);
  assert.deepEqual(patterns(), [CHAT_HAPTICS.processingPattern]);
  assert.equal(createChatHaptics({ browser }).enabled, true);
  haptics.stop();
});

test("missing APIs, desktop pointers and absent user activation stay silent", (context) => {
  const { browser, patterns } = phone(context, { coarse: false });
  const desktop = createChatHaptics({ browser });
  assert.equal(desktop.supported, false);
  desktop.startProcessing();
  desktop.onText();
  desktop.stop();
  assert.deepEqual(patterns(), []);
  browser.matchMedia = () => ({ matches: true });
  browser.navigator.vibrate = undefined;
  const unsupported = createChatHaptics({ browser });
  assert.equal(unsupported.supported, false);
  assert.doesNotThrow(() => { unsupported.startProcessing(); unsupported.onText(); unsupported.stop(); });
  const vibrate = context.mock.fn();
  browser.navigator.vibrate = vibrate;
  browser.navigator.userActivation.hasBeenActive = false;
  const inactive = createChatHaptics({ browser });
  inactive.setEnabled(true);
  inactive.startProcessing();
  context.mock.timers.tick(10_000);
  inactive.onText();
  inactive.stop();
  assert.equal(vibrate.mock.callCount(), 0);
});

test("OS refusal, API exceptions and unavailable storage never break a reply", (context) => {
  const { browser } = phone(context);
  browser.localStorage = {
    getItem() { throw new Error("Storage blocked"); },
    setItem() { throw new Error("Storage blocked"); },
  };
  browser.navigator.vibrate = () => false;
  const haptics = createChatHaptics({ browser });
  assert.equal(haptics.enabled, true);
  assert.doesNotThrow(() => { haptics.startProcessing(); haptics.onText(); haptics.stop(); });
  browser.navigator.vibrate = () => { throw new Error("Vibration blocked"); };
  assert.doesNotThrow(() => {
    haptics.setEnabled(false);
    haptics.setEnabled(true);
    haptics.startProcessing();
    haptics.onText();
    haptics.stop();
  });
});
