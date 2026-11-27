import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkSermonCitations from "./sermonMarkdown.js";

function render(answer, sourceIds = ["S1"]) {
  return renderToStaticMarkup(createElement(Markdown, {
    skipHtml: true,
    remarkPlugins: [remarkGfm, [remarkSermonCitations, { sourceIds }]],
    components: {
      "sermon-citation": ({ node }) => createElement("button", { "data-source-id": node.properties["data-source-id"] }, "Jul 2025"),
    },
  }, answer));
}

test("renders Markdown and replaces current-turn citations with bound source components", () => {
  const html = render("**A claim.** [S1]\n\n- First\n- Second\n\n> A quotation.");
  assert.match(html, /<strong>A claim\.<\/strong>/);
  assert.match(html, /<button data-source-id="S1">Jul 2025<\/button>/);
  assert.match(html, /<ul>/);
  assert.match(html, /<blockquote>/);
});

test("unknown citations never get a source card", () => {
  assert.doesNotMatch(render("Claim [S99]"), /<button/);
  assert.match(render("Claim [S99]"), /\[source unavailable\]/);
});

test("citation-like text in code or links is not rewritten", () => {
  const html = render("`[S1]`\n\n```text\n[S1]\n```\n\n[link [S1]](https://example.com)");
  assert.doesNotMatch(html, /<button/);
  assert.match(html, /<code>\[S1\]<\/code>/);
});

test("raw HTML and unsafe link protocols cannot execute", () => {
  const html = render('<script>alert(1)</script>\n\n<img src=x onerror="alert(2)">\n\n[bad](javascript:alert%281%29)\n\nSafe [S1]');
  assert.doesNotMatch(html, /<script|<img|onerror=|href="javascript:/);
  assert.match(html, /data-source-id="S1"/);
});

test("supports GFM tables while keeping citations inline", () => {
  const html = render("| Topic | Teaching |\n| --- | --- |\n| Suffering | A claim. [S1] |");
  assert.match(html, /<table>/);
  assert.match(html, /<td>A claim\. <button data-source-id="S1">/);
});
