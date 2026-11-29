import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { currentAccount, readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PostFile = {
  storagePath: string;
  originalName: string;
  mimeType: string | null;
  sizeBytes: number;
  createdAt: string;
};

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;

  try {
    const res = await callRpc<RpcResult & { files?: PostFile[] }>("list_task_post_files", {
      p_session_token: token,
      p_task_id: id,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, files: res.files ?? [] });
  } catch (error) {
    console.error("[tasks:post-files:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind === "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { id } = await ctx.params;

  let body: {
    storagePath?: string;
    originalName?: string;
    mimeType?: string;
    sizeBytes?: number;
  } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.storagePath || !body.originalName) {
    return NextResponse.json({ ok: false, message: "Invalid file." }, { status: 400 });
  }

  try {
    const res = await callRpc<RpcResult>("attach_task_post_file", {
      p_session_token: token,
      p_task_id: id,
      p_storage_path: body.storagePath,
      p_original_name: body.originalName,
      p_mime_type: body.mimeType ?? "",
      p_size_bytes: typeof body.sizeBytes === "number" ? body.sizeBytes : 0,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:post-files:attach]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind === "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { id } = await ctx.params;

  let body: { storagePath?: string } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.storagePath) {
    return NextResponse.json({ ok: false, message: "Invalid file." }, { status: 400 });
  }

  try {
    const res = await callRpc<RpcResult>("delete_task_post_file", {
      p_session_token: token,
      p_task_id: id,
      p_storage_path: body.storagePath,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:post-files:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
