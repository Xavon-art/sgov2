import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Publishes or closes a survey: POST { action: "publish" | "close" }. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body: { action?: string } = {};
  try { body = await request.json(); } catch { body = {}; }
  const action = body.action === "close" ? "close" : "publish";
  try {
    const res = await callRpc<RpcResult>(action === "close" ? "close_survey" : "publish_survey", {
      p_session_token: token,
      p_survey_id: id,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, status: action === "close" ? "closed" : "open" });
  } catch (error) {
    console.error("[surveys:status]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
