import test from "node:test";
import assert from "node:assert/strict";
import { AiUnavailableError, generateAnswer } from "../src/lib/ai/gemini.ts";

test("fails closed when no server key is configured", async () => {
  const previous = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    await assert.rejects(
      generateAnswer({ system: "test", question: "How do I request budget?", history: [] }),
      AiUnavailableError,
    );
  } finally {
    if (previous === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = previous;
  }
});
