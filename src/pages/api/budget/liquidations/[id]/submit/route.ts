import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

/** Council turns in a liquidation after uploading its supporting files. */
export async function POST(request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let note = "";
  try {
    note = String(((await request.json()) as { note?: string }).note ?? "");
  } catch {
    note = "";
  }
  try {
    const res = await callRpc<RpcResult & { status?: string }>("submit_budget_liquidation", {
      p_session_token: token,
      p_liquidation_id: id,
      p_note: note.trim(),
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, status: res.status });
  } catch (error) {
    console.error("[budget:liquidations:submit]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
