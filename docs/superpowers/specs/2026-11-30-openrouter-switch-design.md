# OpenRouter switch — short design

Date: 2026-11-30

## Intent

The Gemini key configured in Vercel Production is rejected by Google with `API_KEY_INVALID`, so Ask SmartGov returns `503` / “AI is temporarily unavailable.” Replace the Gemini adapter with OpenRouter so the assistant works again without user setup, while keeping the existing SmartGov-only knowledge and UI.

## Goals

- Restore Ask SmartGov for USG, LSG, central, and landing visitors.
- Keep answers strictly scoped to SmartGov features and workflows; no live data, no actions, no invented buttons.
- Use OpenRouter’s `openrouter/free` router: zero credits, automatic fallback among free models.
- Keep the existing role/page context, rate limit, in-memory cache, and generic user-facing error.

## Non-goals / anti-goals

- No new AI UI, no user configuration screens.
- No live database/business data in prompts or answers.
- No paid-model fallback; `openrouter/free` stays free-only.
- No API key in source, tests, logs, or chat.

## Approach

Replace `src/lib/ai/gemini.ts` with an OpenRouter adapter (rename to `openrouter.ts`) and update imports in `/api/ai/chat` and tests.

Provider call:

- `POST https://openrouter.ai/api/v1/chat/completions`
- Header: `Authorization: Bearer ${OPENROUTER_API_KEY}`
- Optional headers: `HTTP-Referer` from `NEXT_PUBLIC_SITE_URL`, `X-Title: SmartGov`
- Body: `model: OPENROUTER_MODEL || "openrouter/free"`, `messages: [{role:"system",...}, ...history, {role:"user",...}]`, `temperature: 0.3`, `max_tokens: 512`
- Parse `choices[0].message.content`.

Keep `buildSystemPrompt()` unchanged. Keep `AiUnavailableError` as the adapter’s fail-closed error. Keep sanitized provider error logging.

## Environment

Required in Vercel Production:

- `OPENROUTER_API_KEY` — server-only secret, added directly by the user.

Optional:

- `OPENROUTER_MODEL` — default `openrouter/free`
- `AI_CACHE_TTL_SECONDS` — default `900`

`GEMINI_API_KEY` and `GEMINI_MODEL` become unused and can be removed from Vercel after the switch is verified.

## Tradeoff

`openrouter/free` may answer with different underlying models across requests. Answers can vary slightly, but availability and cost are better than a pinned free model, and the SmartGov-only system prompt still constrains every answer.

## Verification

- Update tests: fail-closed without `OPENROUTER_API_KEY`; mocked request uses free-router model and SmartGov system prompt.
- Run `npm test`, `npm run typecheck`, `npm run build:vercel`.
- Confirm `OPENROUTER_API_KEY` exists as a hidden Production secret.
- Deploy, then ask one live question through Ask SmartGov and confirm a real answer.
