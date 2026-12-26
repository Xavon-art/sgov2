import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { messageId: string };

export async function POST(request: Request, context: { params: Promise<Params> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  let body: { reaction?: string } = {};
  try {
    body = (await request.json()) as { reaction?: string };
  } catch {
    body = {};
  }
  const reaction = typeof body.reaction === "string" ? body.reaction.trim().toLowerCase() : "";
  if (!reaction) return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });

  try {
    const { messageId } = await context.params;
    const res = await callRpc<RpcResult & { reactions?: unknown[] }>("react_inbox_message", {
      p_session_token: token,
      p_message_id: messageId,
      p_reaction: reaction,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, reactions: res.reactions ?? [] });
  } catch (error) {
    console.error("[inbox:react]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
