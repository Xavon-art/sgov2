import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * USG decides an LSG event claim.
 * POST { decision: "honored" | "not_honored", note?: string }
 */
export async function POST(request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;

  let body: { decision?: string; note?: string } = {};
  try {
    body = (await request.json()) as { decision?: string; note?: string };
  } catch {
    body = {};
  }

  const decision =
    body.decision === "honored" || body.decision === "approve"
      ? "honored"
      : body.decision === "not_honored" || body.decision === "deny"
        ? "not_honored"
        : "";

  if (!decision) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  if (decision === "not_honored" && (body.note ?? "").trim().length < 3) {
    return NextResponse.json({ ok: false, message: "Write a reason for denying this event." }, { status: 400 });
  }

  try {
    const res = await callRpc<RpcResult & { honorStatus?: string }>("decide_event", {
      p_session_token: token,
      p_event_id: id,
      p_decision: decision,
      p_note: (body.note ?? "").trim(),
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, honorStatus: res.honorStatus ?? decision });
  } catch (error) {
    console.error("[events:decision]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
