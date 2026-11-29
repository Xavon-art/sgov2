import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export type QuestionInput = {
  qtype?: string;
  title?: string;
  description?: string;
  required?: boolean;
  options?: string[];
  scaleMin?: number | null;
  scaleMax?: number | null;
  scaleLabelLow?: string | null;
  scaleLabelHigh?: string | null;
  orderIndex?: number;
  showIf?: Record<string, unknown> | null;
  section?: "question" | "identity";
};

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body: QuestionInput = {};
  try { body = await request.json(); } catch { body = {}; }
  if (!body.title || !body.title.trim()) {
    return NextResponse.json({ ok: false, message: "Give the question a title." }, { status: 400 });
  }
  try {
    if (body.section === "identity") {
      const res = await callRpc<RpcResult & { questionId?: string }>("add_survey_field", {
        p_session_token: token,
        p_survey_id: id,
        p_title: body.title.trim(),
        p_field_type: body.qtype ?? "short_text",
        p_required: body.required ?? false,
        p_order_index: body.orderIndex ?? 0,
      });
      if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
      return NextResponse.json({ ok: true, questionId: res.questionId });
    }

    const res = await callRpc<RpcResult & { questionId?: string }>("add_survey_question", {
      p_session_token: token,
      p_survey_id: id,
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
    return NextResponse.json({ ok: true, questionId: res.questionId });
  } catch (error) {
    console.error("[surveys:question:add]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
