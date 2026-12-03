import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

type Body = { decision?: string; remark?: string };

/** USG approves, returns or rejects a submitted liquidation. */
export async function POST(request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body: Body = {};
  try {
    body = (await request.json()) as Body;
  } catch {
    body = {};
  }
  const decision = (body.decision ?? "").trim().toLowerCase();
  const remark = (body.remark ?? "").trim();
  if (!["approved", "returned", "rejected"].includes(decision)) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  if (decision !== "approved" && remark.length < 2) {
    return NextResponse.json({ ok: false, message: messageFor("remark_required") }, { status: 400 });
  }
  try {
    const res = await callRpc<RpcResult & { status?: string }>("decide_budget_liquidation", {
      p_session_token: token,
      p_liquidation_id: id,
      p_decision: decision,
      p_remark: remark,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, status: res.status });
  } catch (error) {
    console.error("[budget:liquidations:decide]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
