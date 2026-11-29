import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";
import { normalizeAccessMode } from "@/lib/surveys/access";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  try {
    const res = await callRpc<RpcResult & { surveys?: unknown[] }>("list_surveys", { p_session_token: token });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, surveys: res.surveys ?? [] });
  } catch (error) {
    console.error("[surveys:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

type CreateBody = {
  title?: string;
  description?: string;
  accessMode?: string;
  allowedEmails?: string[];
  responseLimit?: number | null;
  deadline?: string | null;
};

export async function POST(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  let body: CreateBody = {};
  try { body = await request.json(); } catch { body = {}; }
  if (!body.title || !body.title.trim()) {
    return NextResponse.json({ ok: false, message: "Give the survey a title." }, { status: 400 });
  }
  try {
    const res = await callRpc<RpcResult & { surveyId?: string }>("create_survey", {
      p_session_token: token,
      p_title: body.title.trim(),
      p_description: body.description ?? "",
      p_access_mode: normalizeAccessMode(body.accessMode),
      p_allowed_emails: body.allowedEmails ?? [],
      p_response_limit: body.responseLimit ?? null,
      p_deadline: body.deadline ?? null,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, surveyId: res.surveyId });
  } catch (error) {
    console.error("[surveys:create]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
