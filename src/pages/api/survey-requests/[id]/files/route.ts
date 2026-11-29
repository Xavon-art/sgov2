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
  let body: { storagePath?: string; originalName?: string; mimeType?: string; sizeBytes?: number } = {};
  try { body = await request.json(); } catch { body = {}; }
  if (!body.storagePath || !body.originalName || typeof body.sizeBytes !== "number") {
    return NextResponse.json({ ok: false, message: "Invalid file." }, { status: 400 });
  }
  try {
    const res = await callRpc<RpcResult>("attach_survey_request_file", {
      p_session_token: token,
      p_request_id: id,
      p_storage_path: body.storagePath,
      p_original_name: body.originalName,
      p_mime_type: body.mimeType ?? "",
      p_size_bytes: body.sizeBytes,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[survey-requests:files:attach]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function DELETE(request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body: { storagePath?: string } = {};
  try { body = await request.json(); } catch { body = {}; }
  if (!body.storagePath) return NextResponse.json({ ok: false, message: "Invalid file." }, { status: 400 });
  try {
    const res = await callRpc<RpcResult>("delete_survey_request_file", {
      p_session_token: token,
      p_request_id: id,
      p_storage_path: body.storagePath,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[survey-requests:files:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
