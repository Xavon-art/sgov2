import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  try {
    const res = await callRpc<RpcResult & { requests?: unknown[]; isOwner?: boolean }>("list_survey_requests", {
      p_session_token: token,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, requests: res.requests ?? [], isOwner: Boolean(res.isOwner) });
  } catch (error) {
    console.error("[survey-requests:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  let body: { title?: string; reason?: string; scope?: string } = {};
  try { body = await request.json(); } catch { body = {}; }
  try {
    const res = await callRpc<RpcResult & { requestId?: string }>("create_survey_request", {
      p_session_token: token,
      p_title: body.title ?? "",
      p_reason: body.reason ?? "",
      p_scope: body.scope ?? "",
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, requestId: res.requestId });
  } catch (error) {
    console.error("[survey-requests:create]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
