import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Removes a liquidation assignment or a council draft. The database refuses
 * reports that were already turned in or decided.
 */
export async function DELETE(request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;

  let body: { reason?: string } = {};
  try {
    body = (await request.json()) as { reason?: string };
  } catch {
    body = {};
  }
  const reason = (body.reason ?? "").trim();
  if (reason.length < 5) {
    return NextResponse.json(
      { ok: false, message: "Write a reason of at least 5 characters before deleting this record." },
      { status: 400 },
    );
  }

  try {
    const res = await callRpc<RpcResult & { id?: string; amount?: number; status?: string }>("delete_budget_liquidation", {
      p_session_token: token,
      p_liquidation_id: id,
      p_reason: reason,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, id: res.id ?? id });
  } catch (error) {
    console.error("[budget:liquidations:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
