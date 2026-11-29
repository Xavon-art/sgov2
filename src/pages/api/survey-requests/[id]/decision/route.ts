import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body: { approve?: boolean; note?: string } = {};
  try { body = await request.json(); } catch { body = {}; }
  try {
    const res = await callRpc<RpcResult>("decide_survey_request", {
      p_session_token: token,
      p_request_id: id,
      p_approve: Boolean(body.approve),
      p_note: body.note ?? "",
    });
    if (!res.ok) {
      const message = res.reason === "note_required" ? "Add a reason before denying." : messageFor(res.reason);
      return NextResponse.json({ ok: false, message }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[survey-requests:decision]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
