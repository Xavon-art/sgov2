import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";

/** Lift a plain deactivation. A deleted account cannot be brought back. */
export async function POST(req: Request) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  let body: { targetId?: string };
  try {
    body = ((await req.json()) ?? {}) as { targetId?: string };
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }

  const targetId = typeof body.targetId === "string" ? body.targetId : "";
  if (!targetId) {
    return NextResponse.json(
      { ok: false, message: "Choose an account to reactivate." },
      { status: 400 },
    );
  }

  try {
    const result = await callRpc<RpcResult & { targetName?: string | null }>(
      "reactivate_managed_account",
      { p_session_token: token, p_target_id: targetId },
    );

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, reason: result.reason, message: messageFor(result.reason) },
        { status: result.reason === "unauthenticated" ? 401 : 400 },
      );
    }

    return NextResponse.json({
      ok: true,
      message: "The account is active again.",
      targetName: result.targetName ?? null,
    });
  } catch (error) {
    console.error("[account:action:reactivate]", error);
    return NextResponse.json(
      { ok: false, message: "We could not reactivate that account." },
      { status: 500 },
    );
  }
}
