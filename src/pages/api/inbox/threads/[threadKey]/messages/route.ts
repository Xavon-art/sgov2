import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { threadKey: string };

async function resolveConversationId(token: string, threadKey: string): Promise<{ id: string | null; reason?: string }> {
  const key = decodeURIComponent(threadKey || "");
  if (key === "channel:usg-umbrella" || key === "usg-umbrella") {
    const res = await callRpc<RpcResult & { conversationId?: string }>("get_or_create_umbrella_conversation", {
      p_session_token: token,
    });
    if (!res.ok) return { id: null, reason: res.reason };
    return { id: res.conversationId ?? null };
  }
  if (key.startsWith("dm:")) return { id: key.slice(3) || null };
  // Allow raw conversation id for forward-compat.
  if (/^[0-9a-f-]{36}$/i.test(key)) return { id: key };
  return { id: null, reason: "invalid_request" };
}

export async function GET(_request: Request, context: { params: Promise<Params> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  try {
    const { threadKey } = await context.params;
    const conv = await resolveConversationId(token, threadKey);
    if (!conv.id) {
      const status = conv.reason === "unauthenticated" ? 401 : conv.reason === "forbidden" ? 403 : 400;
      return NextResponse.json({ ok: false, message: messageFor(conv.reason || "invalid_request") }, { status });
    }

    const res = await callRpc<RpcResult & { messages?: unknown[] }>("list_inbox_messages", {
      p_session_token: token,
      p_conversation_id: conv.id,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, conversationId: conv.id, messages: res.messages ?? [] });
  } catch (error) {
    console.error("[inbox:messages:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function POST(request: Request, context: { params: Promise<Params> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  let body: { text?: string } = {};
  try {
    body = (await request.json()) as { text?: string };
  } catch {
    body = {};
  }
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });

  try {
    const { threadKey } = await context.params;
    const conv = await resolveConversationId(token, threadKey);
    if (!conv.id) {
      const status = conv.reason === "unauthenticated" ? 401 : conv.reason === "forbidden" ? 403 : 400;
      return NextResponse.json({ ok: false, message: messageFor(conv.reason || "invalid_request") }, { status });
    }

    const res = await callRpc<RpcResult & { messageId?: string }>("send_message", {
      p_session_token: token,
      p_conversation_id: conv.id,
      p_body: text,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, messageId: res.messageId ?? null });
  } catch (error) {
    console.error("[inbox:messages:send]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
