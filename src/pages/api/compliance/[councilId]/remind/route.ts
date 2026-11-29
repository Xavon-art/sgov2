import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ councilId: string }> };

/** USG sends a compliance reminder to one council, or to every council. */
export async function POST(request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { councilId } = await ctx.params;

  let body: { message?: string } = {};
  try {
    body = (await request.json()) as { message?: string };
  } catch {
    body = {};
  }
  const message = (body.message ?? "").trim() || "Please review your outstanding compliance items.";

  try {
    const res = await callRpc<RpcResult & { notified?: number }>("remind_council", {
      p_session_token: token,
      p_unit_id: councilId === "all" ? null : councilId,
      p_message: message,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, notified: res.notified ?? 0 });
  } catch (error) {
    console.error("[compliance:remind]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
