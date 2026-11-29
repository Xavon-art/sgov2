import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

type OrgAccount = { id: string; email: string; accountKind: string; displayName?: string };

export async function GET(_request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  await ctx.params;
  try {
    const res = await callRpc<RpcResult & { accounts?: OrgAccount[] }>("list_org_accounts", { p_session_token: token });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    const accounts = (res.accounts ?? []).filter((a) => a.accountKind !== "owner");
    return NextResponse.json({ ok: true, accounts });
  } catch (error) {
    console.error("[surveys:viewers:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function POST(request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body: { viewerIds?: string[] } = {};
  try { body = await request.json(); } catch { body = {}; }
  try {
    const res = await callRpc<RpcResult>("update_survey_viewers", {
      p_session_token: token,
      p_survey_id: id,
      p_viewer_ids: body.viewerIds ?? [],
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[surveys:viewers:set]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
