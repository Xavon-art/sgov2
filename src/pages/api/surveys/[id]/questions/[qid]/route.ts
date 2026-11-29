import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string; qid: string }> };

export async function PATCH(request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { qid } = await ctx.params;
  let body: {
    qtype?: string; title?: string; description?: string; required?: boolean;
    options?: string[]; scaleMin?: number | null; scaleMax?: number | null;
    scaleLabelLow?: string | null; scaleLabelHigh?: string | null; orderIndex?: number;
    showIf?: Record<string, unknown> | null;
  } = {};
  try { body = await request.json(); } catch { body = {}; }
  if (!body.title || !body.title.trim()) {
    return NextResponse.json({ ok: false, message: "Give the question a title." }, { status: 400 });
  }
  try {
    const res = await callRpc<RpcResult>("update_survey_question", {
      p_session_token: token,
      p_question_id: qid,
      p_qtype: body.qtype ?? "short_text",
      p_title: body.title.trim(),
      p_description: body.description ?? "",
      p_required: body.required ?? false,
      p_options: body.options ?? [],
      p_scale_min: body.scaleMin ?? null,
      p_scale_max: body.scaleMax ?? null,
      p_scale_label_low: body.scaleLabelLow ?? null,
      p_scale_label_high: body.scaleLabelHigh ?? null,
      p_order_index: body.orderIndex ?? 0,
      p_show_if: body.showIf ?? null,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[surveys:question:update]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { qid } = await ctx.params;
  try {
    const res = await callRpc<RpcResult>("delete_survey_question", { p_session_token: token, p_question_id: qid });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[surveys:question:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
