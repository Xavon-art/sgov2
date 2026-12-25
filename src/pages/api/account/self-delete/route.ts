import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";

type Confirmation = {
  understandIrreversible?: boolean;
  understandEveryone?: boolean;
  understandData?: boolean;
  confirmPhrase?: string;
};

/**
 * Stage the deletion of the caller's own account, which takes the whole
 * organization with it. The database refuses the request unless every
 * acknowledgement and the typed phrase are present; the countdown is three
 * days and the UI locks every dashboard while it runs.
 */
export async function POST(req: Request) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  let body: { confirmation?: Confirmation };
  try {
    body = ((await req.json()) ?? {}) as { confirmation?: Confirmation };
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }

  const confirmation = body.confirmation ?? {};

  try {
    const result = await callRpc<
      RpcResult & {
        scheduledFor?: string;
        requestedAt?: string;
        organizationName?: string;
        alreadyScheduled?: boolean;
      }
    >("request_self_deletion", {
      p_session_token: token,
      p_confirmation: {
        understandIrreversible: Boolean(confirmation.understandIrreversible),
        understandEveryone: Boolean(confirmation.understandEveryone),
        understandData: Boolean(confirmation.understandData),
        confirmPhrase: typeof confirmation.confirmPhrase === "string" ? confirmation.confirmPhrase : "",
      },
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, reason: result.reason, message: messageFor(result.reason) },
        { status: result.reason === "unauthenticated" ? 401 : 400 },
      );
    }

    return NextResponse.json({
      ok: true,
      alreadyScheduled: Boolean(result.alreadyScheduled),
      scheduledFor: result.scheduledFor,
      requestedAt: result.requestedAt,
      organizationName: result.organizationName,
      message: result.alreadyScheduled
        ? "The deletion is already scheduled."
        : "The deletion is scheduled. Every dashboard is locked until you reactivate or the countdown ends.",
    });
  } catch (error) {
    console.error("[account:self-delete]", error);
    return NextResponse.json(
      { ok: false, message: "We could not schedule the deletion." },
      { status: 500 },
    );
  }
}
