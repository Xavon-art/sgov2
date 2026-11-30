import test from "node:test";
import assert from "node:assert/strict";
import { buildSystemPrompt } from "../src/lib/ai/knowledge.ts";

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
