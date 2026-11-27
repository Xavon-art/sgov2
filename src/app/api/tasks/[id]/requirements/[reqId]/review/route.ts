import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { currentAccount, readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";

export async function POST(request: Request, ctx: { params: Promise<{ id: string; reqId: string }> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind === "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { reqId } = await ctx.params;
  let body: { unitId?: string; verdict?: string; note?: string } = {};
  try { body = await request.json(); } catch { body = {}; }
  if (!body.unitId) return NextResponse.json({ ok: false, message: "No unit selected." }, { status: 400 });
  if (!body.verdict) return NextResponse.json({ ok: false, message: "Verdict required." }, { status: 400 });

  try {
    const res = await callRpc<RpcResult & { verdict?: string }>("review_requirement_answer", {
      p_session_token: token,
      p_requirement_id: reqId,
      p_unit_id: body.unitId,
      p_verdict: body.verdict,
      p_note: body.note ?? "",
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, verdict: res.verdict });
  } catch (error) {
    console.error("[tasks:review]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
