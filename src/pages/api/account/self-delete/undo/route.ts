import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { maskEmail, messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { sendBranded, siteUrl } from "@/lib/mail/send";
import { accountDeletionUndoEmail } from "@/lib/mail/templates";

export const runtime = "nodejs";

const IP_LIMIT = 6;
const IP_WINDOW_MS = 15 * 60_000;

function formatDeadline(iso: string): string {
  try {
    return new Date(iso).toLocaleString("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

/**
 * The "Undo decision" button on the lock screen. This only mints and mails the
 * reactivation letter; the deletion is cancelled when the owner opens that
 * link, so a stray click cannot quietly reverse the decision.
 */
export async function POST(req: Request) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  const limit = rateLimit(`account:undo:${clientIp(req)}`, IP_LIMIT, IP_WINDOW_MS);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: messageFor("rate_limited") },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } },
    );
  }

  try {
    const result = await callRpc<
      RpcResult & {
        token?: string;
        organizationName?: string;
        ownerEmail?: string;
        ownerName?: string | null;
        undoDeadline?: string;
      }
    >("request_deletion_undo", { p_session_token: token });

    if (!result.ok || !result.token) {
      return NextResponse.json(
        { ok: false, reason: result.reason, message: messageFor(result.reason) },
        { status: result.reason === "unauthenticated" ? 401 : 400 },
      );
    }

    const url = `${siteUrl()}/account/reactivate?token=${encodeURIComponent(result.token)}`;

    let delivered = false;
    try {
      await sendBranded(
        accountDeletionUndoEmail({
          to: result.ownerEmail ?? "",
          ownerName: result.ownerName ?? null,
          organizationName: result.organizationName ?? "your organization",
          url,
          undoDeadline: formatDeadline(result.undoDeadline ?? ""),
        }),
      );
      delivered = true;
    } catch (mailError) {
      console.error("[account:undo] mail failed", mailError);
    }

    return NextResponse.json({
      ok: true,
      delivered,
      undoDeadline: result.undoDeadline,
      message: delivered
        ? `We emailed a reactivation link to ${maskEmail(result.ownerEmail ?? "")}. Open it before the undo window closes.`
        : "We could not send the reactivation email. Check the mail settings and try again.",
    });
  } catch (error) {
    console.error("[account:undo]", error);
    return NextResponse.json(
      { ok: false, message: "We could not start the reactivation email." },
      { status: 500 },
    );
  }
}
