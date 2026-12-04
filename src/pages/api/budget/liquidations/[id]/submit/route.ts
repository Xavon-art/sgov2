import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Council turns in a liquidation after listing its expenses and uploading the
 * receipts. `councilNote` is stored apart from USG's instructions.
 */
export async function POST(request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let note = "";
  try {
    const body = (await request.json()) as { councilNote?: string; note?: string };
    note = String(body.councilNote ?? body.note ?? "");
  } catch {
    note = "";
  }
  try {
    const res = await callRpc<RpcResult & { status?: string; autoApproved?: boolean; itemsTotal?: number }>(
      "submit_budget_liquidation",
      {
        p_session_token: token,
        p_liquidation_id: id,
        p_note: note.trim(),
      },
    );
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      status: res.status,
      autoApproved: res.autoApproved === true,
      itemsTotal: res.itemsTotal ?? 0,
    });
  } catch (error) {
    console.error("[budget:liquidations:submit]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
