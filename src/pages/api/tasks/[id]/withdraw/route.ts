import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { currentAccount, readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind !== "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { id } = await ctx.params;
  let body: { unitId?: string; reason?: string } = {};
  try { body = await request.json(); } catch { body = {}; }
  const unitId = body.unitId ?? account.unitId;
  if (!unitId) return NextResponse.json({ ok: false, message: "No unit selected." }, { status: 400 });

  try {
    const res = await callRpc<RpcResult>("withdraw_submission", {
      p_session_token: token,
      p_task_id: id,
      p_unit_id: unitId,
      p_reason: body.reason ?? "",
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:withdraw]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
