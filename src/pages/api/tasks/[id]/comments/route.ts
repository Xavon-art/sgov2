import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { currentAccount, readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Comment = {
  id: string;
  authorName: string;
  authorSide: string;
  body: string;
  unitName: string | null;
  createdAt: string;
  mine: boolean;
  private?: boolean;
};

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;

  try {
    const res = await callRpc<RpcResult & { messages?: Comment[] }>("list_task_thread", {
      p_session_token: token,
      p_task_id: id,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    const comments = Array.isArray(res.messages) ? [...res.messages] : [];

    // The thread RPC hides private notes from every LSG reader. The author is
    // the exception: their own private note must still be visible, labelled.
    const account = await currentAccount();
    if (account?.accountKind === "lsg") {
      try {
        const own = await callRpc<RpcResult & { comments?: Comment[] }>(
          "list_my_private_task_comments",
          { p_session_token: token, p_task_id: id },
        );
        if (own.ok && Array.isArray(own.comments)) comments.push(...own.comments);
      } catch {
        // private-note enrichment is best effort; the thread still loads
      }
    }
    comments.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    return NextResponse.json({ ok: true, comments });
  } catch (error) {
    console.error("[tasks:comments:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function DELETE(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  await ctx.params;
  let body: { messageId?: string } = {};
  try { body = await request.json(); } catch { body = {}; }
  if (!body.messageId) return NextResponse.json({ ok: false, message: "Invalid comment." }, { status: 400 });
  try {
    const res = await callRpc<RpcResult>("delete_task_comment", {
      p_session_token: token,
      p_message_id: body.messageId,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:comments:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  await ctx.params;
  let body: { messageId?: string; body?: string } = {};
  try { body = await request.json(); } catch { body = {}; }
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!body.messageId || !text) {
    return NextResponse.json({ ok: false, message: "Invalid comment." }, { status: 400 });
  }
  try {
    const res = await callRpc<RpcResult>("edit_task_comment", {
      p_session_token: token,
      p_message_id: body.messageId,
      p_body: text,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:comments:edit]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;

  let body: { body?: string; private?: boolean } = {};
  try { body = await request.json(); } catch { body = {}; }
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!text) return NextResponse.json({ ok: false, message: "Write a comment first." }, { status: 400 });

  try {
    const res = await callRpc<RpcResult>("post_task_comment", {
      p_session_token: token,
      p_task_id: id,
      p_body: text,
      p_private: body.private === true,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:comments:post]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
