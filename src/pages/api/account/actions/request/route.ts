import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { hmacOtp, otpCode } from "@/lib/auth/crypto";
import { maskEmail, messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { sendBranded } from "@/lib/mail/send";
import { accountActionOtpEmail } from "@/lib/mail/templates";

export const runtime = "nodejs";

const OTP_MINUTES = 15;
const IP_LIMIT = 10;
const IP_WINDOW_MS = 10 * 60_000;

type BeginResult = RpcResult & {
  challengeId?: string;
  action?: "deactivate" | "delete";
  actorEmail?: string;
  actorName?: string | null;
  targetEmail?: string;
  targetName?: string | null;
  organizationName?: string;
};

/**
 * Step 1 of retiring an account under the USG: mint a passcode and mail it to
 * the owner's own address. Nothing is changed until step 2 verifies the code.
 */
export async function POST(req: Request) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  let body: { targetId?: string; action?: string };
  try {
    body = ((await req.json()) ?? {}) as { targetId?: string; action?: string };
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }

  const targetId = typeof body.targetId === "string" ? body.targetId : "";
  const action = body.action === "delete" ? "delete" : body.action === "deactivate" ? "deactivate" : "";
  if (!targetId || !action) {
    return NextResponse.json(
      { ok: false, message: messageFor("invalid_action") },
      { status: 400 },
    );
  }

  const limit = rateLimit(`account-action:${clientIp(req)}`, IP_LIMIT, IP_WINDOW_MS);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: messageFor("rate_limited") },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  const code = otpCode();
  const expiresAt = new Date(Date.now() + OTP_MINUTES * 60_000).toISOString();

  try {
    const began = await callRpc<BeginResult>("begin_managed_account_action", {
      p_session_token: token,
      p_target_id: targetId,
      p_action: action,
      p_code_hash: hmacOtp(code),
      p_expires_at: expiresAt,
    });

    if (!began.ok || !began.challengeId) {
      return NextResponse.json(
        { ok: false, reason: began.reason, message: messageFor(began.reason) },
        { status: began.reason === "unauthenticated" ? 401 : 400 },
      );
    }

    let delivered = false;
    try {
      await sendBranded(
        accountActionOtpEmail({
          to: began.actorEmail ?? "",
          code,
          actorName: began.actorName ?? null,
          action,
          targetName: began.targetName ?? null,
          targetEmail: began.targetEmail ?? "",
          organizationName: began.organizationName ?? "your organization",
          minutes: OTP_MINUTES,
        }),
      );
      delivered = true;
    } catch (mailError) {
      console.error("[account:action:request] mail failed", mailError);
    }

    return NextResponse.json({
      ok: true,
      challengeId: began.challengeId,
      action,
      targetName: began.targetName ?? began.targetEmail ?? "that account",
      delivered,
      message: delivered
        ? `We emailed a confirmation code to ${maskEmail(began.actorEmail ?? "")}.`
        : "We could not send the confirmation email. Check the mail settings and try again.",
    });
  } catch (error) {
    console.error("[account:action:request]", error);
    return NextResponse.json(
      { ok: false, message: "We could not start that account action." },
      { status: 500 },
    );
  }
}
