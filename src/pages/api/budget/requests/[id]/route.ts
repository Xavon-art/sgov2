import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Removes a budget request the council has not been granted yet. USG can clean
 * up any undecided request; an approved request stays on the record.
 */
export async function DELETE(_request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const res = await callRpc<RpcResult & { id?: string }>("delete_budget_request", {
      p_session_token: token,
      p_budget_id: id,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, id: res.id ?? id });
  } catch (error) {
    console.error("[budget:requests:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
