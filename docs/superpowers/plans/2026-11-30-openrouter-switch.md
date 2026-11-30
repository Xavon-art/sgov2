# OpenRouter Switch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the invalid Gemini provider with OpenRouter’s free router so Ask SmartGov answers again without changing the SmartGov-only scope or UI.

**Architecture:** Swap only the server-side provider adapter. `/api/ai/chat` keeps auth, rate limit, role/page detection, cache, and generic user errors. `buildSystemPrompt()` stays unchanged. The new adapter posts OpenAI-style chat messages to OpenRouter and parses the first choice.

**Tech Stack:** TypeScript, Node `fetch`, `node:test`, Vercel env vars.

**Spec:** `docs/superpowers/specs/2026-11-30-openrouter-switch-design.md`

## Global Constraints

- `OPENROUTER_MODEL` defaults to `openrouter/free`.
- `OPENROUTER_API_KEY` is required and server-only; never log, commit, or paste it.
- Keep the user-facing error `AI is temporarily unavailable.`
- Keep `buildSystemPrompt()` and all role/page context unchanged.
- Keep `AI_CACHE_TTL_SECONDS` behavior unchanged.

## Review Focus

- Missing key → fail closed with `AiUnavailableError`. Pinned in Task 1.
- Invalid key → generic user error, sanitized provider log only. Pinned in Task 1.
- Empty/malformed choice → fail closed and do not cache. Pinned in Task 1.
- Free-router response shape → parse `choices[0].message.content`. Pinned in Task 1.
- Role mapping → assistant history stays `assistant`. Pinned in Task 1.

---

### Task 1: Replace Gemini adapter with OpenRouter

**Files:**
- Create: `src/lib/ai/openrouter.ts`
- Delete: `src/lib/ai/gemini.ts`
- Modify: `src/pages/api/ai/chat/route.ts`, `.env.local.example`
- Rename: `tests/ai-gemini.test.ts` → `tests/ai-openrouter.test.ts`

**Interfaces:**
- Consumes: `buildSystemPrompt(role, page)` from `src/lib/ai/knowledge.ts`.
- Produces: `AiUnavailableError` and `generateAnswer({ system, question, history }) -> Promise<string>`.

- [ ] **Step 1: Write the failing tests**

In `tests/ai-openrouter.test.ts`, assert:

```ts
await assert.rejects(
  generateAnswer({ system: "test", question: "How do I request budget?", history: [] }),
  AiUnavailableError, // with OPENROUTER_API_KEY deleted
);
```

Also stub `globalThis.fetch` with a `choices[0].message.content` response and assert: URL ends `/chat/completions`; `Authorization` is `Bearer test-key`; `body.model` is `openrouter/free`; first message role is `system`; history assistant role stays `assistant`; final message is the question; returned answer is the stubbed content.

Add two more stubs: a non-ok response and an empty `choices` response. For each, assert `AiUnavailableError` and that any `console.error` output does not contain `test-key`.

- [ ] **Step 2: Run test to verify it fails**

Run: `npm test -- tests/ai-openrouter.test.ts`
Expected: FAIL because `src/lib/ai/openrouter.ts` does not exist.

- [ ] **Step 3: Implement the adapter**

Create `openrouter.ts` exporting `AiUnavailableError` and `generateAnswer`. Read `OPENROUTER_API_KEY`; throw if absent. Read `OPENROUTER_MODEL || "openrouter/free"`. Post to `https://openrouter.ai/api/v1/chat/completions` with `Authorization`, `HTTP-Referer`, `X-Title: SmartGov`, `temperature: 0.3`, `max_tokens: 512`, and messages `[system, ...history, user]`. Parse `choices[0].message.content`; on fetch/non-ok/empty/malformed response, log sanitized details and throw `AiUnavailableError`.

- [ ] **Step 4: Wire the route and docs**

Update `/api/ai/chat` import to `@/lib/ai/openrouter`. Replace Gemini entries in `.env.local.example` with `OPENROUTER_API_KEY=`, `OPENROUTER_MODEL=openrouter/free`, and keep `AI_CACHE_TTL_SECONDS=900`.

- [ ] **Step 5: Run tests and commit**

Run: `npm test && npm run typecheck && npm run build:vercel`
Commit: `git commit -m "feat(ai): switch SmartGov assistant to OpenRouter free router"`

---

### Task 2: Configure, deploy, and verify

**Files:** no source files; Vercel environment only.

**Interfaces:**
- Depends on Task 1 adapter and `OPENROUTER_API_KEY`.

- [ ] **Step 1: Add the key in Vercel**

User adds `OPENROUTER_API_KEY` as a hidden Production secret at https://vercel.com/julius-projects-3033e8f7/sgov/settings/environment-variables. Do not paste the key in chat or repo.

- [ ] **Step 2: Confirm env and deploy**

Run `npx vercel env ls production` and confirm `OPENROUTER_API_KEY` is listed as Hidden. Run `npx vercel deploy --prod --yes`.

- [ ] **Step 3: Live verification**

Open Ask SmartGov and ask: `What does the unitary dashboard show?` Expected: a real SmartGov-only answer, not `AI is temporarily unavailable.`

- [ ] **Step 4: Final checks**

Run `npm run check:navigation && npm run check:reveal`, confirm `git status --short` clean, verify remote branch equals local HEAD, and report commit hash, deployment ID, and answer status.
