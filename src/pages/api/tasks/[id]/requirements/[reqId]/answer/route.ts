import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { currentAccount, readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";

export async function POST(request: Request, ctx: { params: Promise<{ id: string; reqId: string }> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind !== "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { reqId } = await ctx.params;
  let body: {
    unitId?: string;
    linkUrl?: string | null;
    storagePath?: string | null;
    originalName?: string | null;
    mimeType?: string | null;
    sizeBytes?: number | null;
  } = {};
  try { body = await request.json(); } catch { body = {}; }
  const unitId = body.unitId ?? account.unitId;
  if (!unitId) return NextResponse.json({ ok: false, message: "No unit selected." }, { status: 400 });

  try {
    const res = await callRpc<RpcResult>("submit_requirement_answer", {
      p_session_token: token,
      p_requirement_id: reqId,
      p_unit_id: unitId,
      p_link_url: body.linkUrl ?? null,
      p_storage_path: body.storagePath ?? null,
      p_original_name: body.originalName ?? null,
      p_mime_type: body.mimeType ?? null,
      p_size_bytes: body.sizeBytes ?? null,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:answer]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
