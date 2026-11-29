import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type FileRow = {
  unitId: string;
  unitName: string;
  storagePath: string;
  originalName: string;
  mimeType: string | null;
  sizeBytes: number;
  createdAt: string;
  mine: boolean;
};

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;

  try {
    const res = await callRpc<RpcResult & { files?: FileRow[] }>("list_task_response_files", {
      p_session_token: token,
      p_task_id: id,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, files: res.files ?? [] });
  } catch (error) {
    console.error("[tasks:files:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body: { storagePath?: string; caption?: string } = {};
  try { body = await request.json(); } catch { body = {}; }
  if (!body.storagePath) return NextResponse.json({ ok: false, message: "Invalid file." }, { status: 400 });
  try {
    const res = await callRpc<RpcResult>("update_task_response_file", {
      p_session_token: token,
      p_task_id: id,
      p_storage_path: body.storagePath,
      p_caption: body.caption ?? "",
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:files:edit]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body: { storagePath?: string } = {};
  try { body = await request.json(); } catch { body = {}; }
  if (!body.storagePath) return NextResponse.json({ ok: false, message: "Invalid file." }, { status: 400 });

  try {
    const res = await callRpc<RpcResult>("delete_task_response_file", {
      p_session_token: token,
      p_task_id: id,
      p_storage_path: body.storagePath,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:files:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;

  let body: { storagePath?: string; originalName?: string; mimeType?: string; sizeBytes?: number; caption?: string } = {};
  try { body = await request.json(); } catch { body = {}; }
  if (!body.storagePath || !body.originalName || typeof body.sizeBytes !== "number") {
    return NextResponse.json({ ok: false, message: "Invalid file." }, { status: 400 });
  }

  try {
    const res = await callRpc<RpcResult>("attach_task_response_file", {
      p_session_token: token,
      p_task_id: id,
      p_storage_path: body.storagePath,
      p_original_name: body.originalName,
      p_mime_type: body.mimeType ?? "",
      p_size_bytes: body.sizeBytes,
      p_caption: body.caption ?? null,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:files:attach]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
