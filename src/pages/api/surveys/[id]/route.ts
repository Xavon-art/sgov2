import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";
import { normalizeAccessMode } from "@/lib/surveys/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const res = await callRpc<RpcResult & Record<string, unknown>>("get_survey", {
      p_session_token: token,
      p_survey_id: id,
      p_access_email: null,
      p_access_proof: null,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    const canDelete = await callRpc<boolean>("can_delete_survey", { p_session_token: token, p_survey_id: id }).catch(() => false);
    return NextResponse.json({ ...res, canDelete: Boolean(canDelete) });
  } catch (error) {
    console.error("[surveys:get]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function PATCH(request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body: {
    title?: string; description?: string; accessMode?: string;
    allowedEmails?: string[]; responseLimit?: number | null; deadline?: string | null;
  } = {};
  try { body = await request.json(); } catch { body = {}; }
  if (!body.title || !body.title.trim()) {
    return NextResponse.json({ ok: false, message: "Give the survey a title." }, { status: 400 });
  }
  try {
    const res = await callRpc<RpcResult>("update_survey", {
      p_session_token: token,
      p_survey_id: id,
      p_title: body.title.trim(),
      p_description: body.description ?? "",
      p_access_mode: normalizeAccessMode(body.accessMode),
      p_allowed_emails: body.allowedEmails ?? [],
      p_response_limit: body.responseLimit ?? null,
      p_deadline: body.deadline ?? null,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[surveys:update]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function DELETE(_request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const res = await callRpc<RpcResult>("delete_survey", { p_session_token: token, p_survey_id: id });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[surveys:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
