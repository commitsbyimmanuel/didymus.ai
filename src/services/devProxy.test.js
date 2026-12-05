import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import configuration from "../../vite.config.js";

test("pnpm dev proxies chat to the local API without rewriting the origin to production", () => {
  const config = configuration({ command: "serve" });
  const proxy = config.server.proxy["/api"];
  assert.equal(proxy.target, "http://127.0.0.1:8000");
  assert.equal(proxy.configure, undefined);
});

test("production chat still points to the existing public API", () => {
  const source = readFileSync(new URL("./churchChat.js", import.meta.url), "utf8");
  assert.match(source, /CHAT_API_BASE = import\.meta\.env\?\.DEV \? "" : "https:\/\/api\.didymus\.ai"/);
});
