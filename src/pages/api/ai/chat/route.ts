import { NextResponse } from "next/server";
import { z } from "zod";
import { currentAccount, readSessionToken } from "@/lib/auth/session";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { buildSystemPrompt, tidyAnswer } from "@/lib/ai/knowledge";
import { generateAnswer } from "@/lib/ai/openrouter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  question: z.string().trim().min(3).max(1000),
  page: z.string().trim().max(80).optional(),
  history: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(1000) }))
    .max(6)
    .optional(),
});

type CacheEntry = { answer: string; expiresAt: number };
const cache = new Map<string, CacheEntry>();

function roleFor(account: { governanceModel?: string | null; accountKind?: string | null; isUnitAccount?: boolean }) {
  if (account.governanceModel === "unitary" || account.accountKind === "central") return "central";
  return account.isUnitAccount ? "lsg" : "usg";
}

export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: "Ask a question between 3 and 1000 characters." }, { status: 400 });
  }

  // The landing page mounts the same assistant, so a visitor without a session
  // still gets an answer about SmartGov. It is a public read: no account data is
  // loaded and the prompt tells the model not to describe the visitor as an
  // officer.
  const token = await readSessionToken();
  const account = token ? await currentAccount() : null;

  // Signed-in officers get a roomier budget keyed by account, so a shared campus
  // IP does not spend one person's allowance. Anonymous visitors are keyed by IP
  // on a much smaller budget to keep the public endpoint from being farmed.
  const limit = account
    ? rateLimit(`ai:chat:${account.id}`, 20, 10 * 60_000)
    : rateLimit(`ai:chat:anon:${clientIp(request)}`, 8, 10 * 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: "Too many questions. Try again in a few minutes." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const role = account ? roleFor(account) : "public";
  const page = parsed.data.page ?? "dashboard";
  const normalized = parsed.data.question.toLowerCase().replace(/\s+/g, " ").trim();
  const key = `${role}:${page}:${normalized}`;
  const hit = cache.get(key);
  if (hit && hit.expiresAt > Date.now()) {
    return NextResponse.json({ ok: true, answer: hit.answer, cached: true });
  }

  try {
    const answer = tidyAnswer(
      await generateAnswer({
        system: buildSystemPrompt(role, page),
        question: parsed.data.question,
        history: parsed.data.history ?? [],
      }),
    );
    if (!answer) throw new Error("AI returned an empty answer.");
    const ttl = Number(process.env.AI_CACHE_TTL_SECONDS ?? 900) || 900;
    cache.set(key, { answer, expiresAt: Date.now() + ttl * 1000 });
    return NextResponse.json({ ok: true, answer });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("[ai:chat] generation failed", detail);
    const message = /not configured|OPENROUTER_API_KEY/i.test(detail)
      ? "AI is not configured yet. Add an OpenRouter API key."
      : "AI is temporarily unavailable.";
    return NextResponse.json({ ok: false, message }, { status: 503 });
  }
}
