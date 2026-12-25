import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { hmacOtp } from "@/lib/auth/crypto";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

const IP_LIMIT = 20;
const IP_WINDOW_MS = 10 * 60_000;

/** Step 2: exchange the mailed passcode for the actual account change. */
export async function POST(req: Request) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  let body: { challengeId?: string; code?: string };
  try {
    body = ((await req.json()) ?? {}) as { challengeId?: string; code?: string };
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }

  const challengeId = typeof body.challengeId === "string" ? body.challengeId : "";
  const code = typeof body.code === "string" ? body.code.trim() : "";
  if (!challengeId || !/^\d{6}$/.test(code)) {
    return NextResponse.json(
      { ok: false, message: messageFor("invalid_code") },
      { status: 400 },
    );
  }

  const limit = rateLimit(`account-action:confirm:${clientIp(req)}`, IP_LIMIT, IP_WINDOW_MS);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: messageFor("rate_limited") },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  try {
    const result = await callRpc<
      RpcResult & {
        action?: "deactivate" | "delete";
        targetName?: string | null;
        targetEmail?: string;
      }
    >("confirm_managed_account_action", {
      p_session_token: token,
      p_challenge_id: challengeId,
      p_code_hash: hmacOtp(code),
    });

    if (!result.ok) {
      const status =
        result.reason === "unauthenticated"
          ? 401
          : result.reason === "invalid_code" || result.reason === "expired_code"
            ? 400
            : 409;
      return NextResponse.json(
        { ok: false, reason: result.reason, message: messageFor(result.reason) },
        { status },
      );
    }

    return NextResponse.json({
      ok: true,
      action: result.action,
      targetName: result.targetName ?? result.targetEmail ?? "That account",
      message:
        result.action === "delete"
          ? "The account and its seat were deleted."
          : "The account was deactivated. Its records stay with the organization.",
    });
  } catch (error) {
    console.error("[account:action:confirm]", error);
    return NextResponse.json(
      { ok: false, message: "We could not complete that account action." },
      { status: 500 },
    );
  }
}
