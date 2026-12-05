import test from "node:test";
import assert from "node:assert/strict";
import { buildSystemPrompt, tidyAnswer } from "../src/lib/ai/knowledge.ts";

test("prompt is scoped to SmartGov, the caller role, and the page", () => {
  const prompt = buildSystemPrompt("lsg", "budget");
  assert.ok(prompt.includes("SmartGov"));
  assert.ok(prompt.includes("LSG"));
  assert.ok(prompt.includes("budget"));
});

test("prompt refuses unrelated topics and live data claims", () => {
  const prompt = buildSystemPrompt("usg", "overview");
  assert.match(prompt, /refuse/i);
  assert.match(prompt, /unrelated/i);
  assert.match(prompt, /never.*live|no live/i);
});

test("central prompt uses the one-tier council model", () => {
  const prompt = buildSystemPrompt("central", "overview");
  assert.ok(prompt.includes("central"));
  assert.ok(!prompt.includes("LSG approval"));
});

test("prompt asks for short plain answers", () => {
  const prompt = buildSystemPrompt("usg", "overview");
  assert.match(prompt, /at most 3 short sentences/i);
  assert.match(prompt, /no markdown/i);
});

test("public prompt treats a landing-page visitor as anonymous", () => {
  const prompt = buildSystemPrompt("public", "/");
  assert.match(prompt, /not signed in/i);
  assert.match(prompt, /sign in/i);
  assert.doesNotMatch(prompt, /is a USG officer|is an LSG officer|is a central officer/i);
});

test("tidyAnswer removes markdown and page paths", () => {
  const answer = tidyAnswer("On the `/app/overview` page, look for **Notifications**.\n- Open an alert.");
  assert.equal(answer, "On the Overview page, look for Notifications. Open an alert.");
});
