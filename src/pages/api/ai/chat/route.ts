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
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: "Ask a question between 3 and 1000 characters." }, { status: 400 });
  }

  const limit = rateLimit(`ai:chat:${clientIp(request)}`, 20, 10 * 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: "Too many questions. Try again in a few minutes." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const account = await currentAccount();
  if (!account) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  const role = roleFor(account);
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
