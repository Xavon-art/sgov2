import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { hmacOtp, otpCode } from "@/lib/auth/crypto";
import { currentAccount, readSessionToken } from "@/lib/auth/session";
import { messageFor } from "@/lib/auth/messages";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { sendBranded, siteUrl } from "@/lib/mail/send";
import { passwordChangeEmail } from "@/lib/mail/templates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OTP_MINUTES = 15;
const IP_LIMIT = 6;
const IP_WINDOW_MS = 15 * 60_000;

type ProfileResult = RpcResult & { canChangeCredentials?: boolean; email?: string };

export async function POST(request: Request) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  const limit = rateLimit(`profile:password:ip:${clientIp(request)}`, IP_LIMIT, IP_WINDOW_MS);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: messageFor("rate_limited") },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  try {
    const profile = await callRpc<ProfileResult>("get_my_profile", { p_session_token: token });
    if (!profile.ok || !profile.canChangeCredentials) {
      return NextResponse.json({ ok: false, message: "This account cannot change credentials." }, { status: 403 });
    }

    const account = await currentAccount();
    const email = profile.email ?? account?.email ?? "";
    if (!email) return NextResponse.json({ ok: false, message: "No email is on file." }, { status: 400 });

    const code = otpCode();
    const started = await callRpc<boolean>("begin_password_reset", {
      p_email: email,
      p_otp_hash: hmacOtp(code),
      p_ttl_minutes: OTP_MINUTES,
    });
    if (!started) return NextResponse.json({ ok: true });

    const url = `${siteUrl()}/login?mode=change-password&email=${encodeURIComponent(email)}&code=${code}`;
    try {
      await sendBranded(passwordChangeEmail({ to: email, code, minutes: OTP_MINUTES, url }));
    } catch (mailError) {
      console.error("[profile:password:mail]", mailError instanceof Error ? mailError.message : "mail failed");
      return NextResponse.json({
        ok: true,
        code: "email_failed",
        message: "The email could not be sent. Try again in a moment.",
      });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[profile:password:request]", error);
    return NextResponse.json({ ok: false, message: "We could not start that change right now." }, { status: 500 });
  }
}
