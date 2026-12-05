import test from "node:test";
import assert from "node:assert/strict";
import { AiUnavailableError, generateAnswer } from "../src/lib/ai/openrouter.ts";

const INPUT = {
  system: "SmartGov only",
  question: "Where do I request budget?",
  history: [{ role: "assistant" as const, content: "Ask in Budget." }],
};

test("fails closed when no server key is configured", async () => {
  const previous = process.env.OPENROUTER_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  try {
    await assert.rejects(
      generateAnswer({ system: "test", question: "How do I request budget?", history: [] }),
      AiUnavailableError,
    );
  } finally {
    if (previous === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = previous;
  }
});

function stubFetch(payload: unknown, status = 200) {
  const original = globalThis.fetch;
  let sent: { url: string; init: RequestInit; body: any };
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const headers = init?.headers as Record<string, string>;
    sent = {
      url: String(input),
      init: init ?? {},
      body: JSON.parse(String(init?.body ?? "{}")),
    };
    assert.equal(headers.Authorization, "Bearer test-key");
    return new Response(JSON.stringify(payload), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return {
    sent: () => sent,
    restore: () => { globalThis.fetch = original; },
  };
}

test("uses the free router and SmartGov-only message shape", async () => {
  const previous = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "test-key";
  const stub = stubFetch({ choices: [{ message: { content: "Use Budget." } }] });
  try {
    const answer = await generateAnswer(INPUT);
    const sent = stub.sent();
    assert.equal(answer, "Use Budget.");
    assert.match(sent.url, /\/chat\/completions$/);
    assert.equal(sent.body.model, "openrouter/free");
    assert.equal(sent.body.messages[0].role, "system");
    assert.match(sent.body.messages[0].content, /SmartGov/);
    assert.equal(sent.body.messages[1].role, "assistant");
    assert.equal(sent.body.messages[2].role, "user");
    assert.equal(sent.body.messages[2].content, INPUT.question);
    assert.ok(sent.body.max_tokens >= 1024);
    assert.equal(sent.body.reasoning.effort, "low");
  } finally {
    stub.restore();
    if (previous === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = previous;
  }
});

test("fails closed without logging the key on provider error", async () => {
  const previousKey = process.env.OPENROUTER_API_KEY;
  const previousError = console.error;
  const logs: string[] = [];
  process.env.OPENROUTER_API_KEY = "test-key";
  console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
  const stub = stubFetch({ error: "invalid key" }, 401);
  try {
    await assert.rejects(generateAnswer(INPUT), AiUnavailableError);
    assert.ok(logs.join(" ").includes("[ai:openrouter]"));
    assert.ok(!logs.join(" ").includes("test-key"));
  } finally {
    stub.restore();
    console.error = previousError;
    if (previousKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = previousKey;
  }
});

test("accepts text blocks from a free router model", async () => {
  const previous = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "test-key";
  const stub = stubFetch({
    choices: [{ finish_reason: "stop", message: { content: [{ type: "text", text: "Use Budget." }] } }],
  });
  try {
    assert.equal(await generateAnswer(INPUT), "Use Budget.");
  } finally {
    stub.restore();
    if (previous === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = previous;
  }
});

test("retries the free router when a model returns no text", async () => {
  const previous = process.env.OPENROUTER_API_KEY;
  const previousError = console.error;
  process.env.OPENROUTER_API_KEY = "test-key";
  console.error = () => {};
  const original = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = (async () => {
    calls += 1;
    const payload =
      calls === 1
        ? { choices: [{ finish_reason: "length", message: { content: "" } }] }
        : { choices: [{ finish_reason: "stop", message: { content: "Use Budget." } }] };
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  try {
    assert.equal(await generateAnswer(INPUT), "Use Budget.");
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = original;
    console.error = previousError;
    if (previous === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = previous;
  }
});

test("fails closed on an empty choice", async () => {
  const previousKey = process.env.OPENROUTER_API_KEY;
  const previousError = console.error;
  const logs: string[] = [];
  process.env.OPENROUTER_API_KEY = "test-key";
  console.error = (...args: unknown[]) => { logs.push(args.map(String).join(" ")); };
  const stub = stubFetch({ choices: [] });
  try {
    await assert.rejects(generateAnswer(INPUT), AiUnavailableError);
    assert.ok(!logs.join(" ").includes("test-key"));
  } finally {
    stub.restore();
    console.error = previousError;
    if (previousKey === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = previousKey;
  }
});
