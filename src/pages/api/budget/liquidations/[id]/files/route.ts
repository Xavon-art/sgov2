import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

type Body = {
  storagePath?: string;
  originalName?: string;
  mimeType?: string;
  sizeBytes?: number;
};

const MAX_BYTES = 26214400;

/** Attaches an already-uploaded document to a liquidation. */
export async function POST(request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body: Body = {};
  try {
    body = (await request.json()) as Body;
  } catch {
    body = {};
  }
  const size = Number(body.sizeBytes ?? 0);
  if (!body.storagePath || !body.originalName || !Number.isFinite(size) || size < 1 || size > MAX_BYTES) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  try {
    const res = await callRpc<RpcResult & { id?: string }>("add_budget_liquidation_file", {
      p_session_token: token,
      p_liquidation_id: id,
      p_storage_path: body.storagePath,
      p_original_name: body.originalName,
      p_mime_type: body.mimeType || "application/octet-stream",
      p_size_bytes: size,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, id: res.id });
  } catch (error) {
    console.error("[budget:liquidations:file:add]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

/** Removes an attached file while the liquidation is still editable. */
export async function DELETE(request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  await ctx.params;
  const fileId = new URL(request.url).searchParams.get("fileId");
  if (!fileId) return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  try {
    const res = await callRpc<RpcResult>("delete_budget_liquidation_file", {
      p_session_token: token,
      p_file_id: fileId,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[budget:liquidations:file:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
