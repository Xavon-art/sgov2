import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Settings = {
  verificationStuckDays: number;
  liquidationOverdueDays: number;
  upcomingDeadlineDays: number;
};

type Notification = {
  id: string;
  kind: string;
  title: string;
  body?: string | null;
  link?: string | null;
  readAt?: string | null;
  createdAt: string;
};

type Body = {
  title?: string;
  body?: string;
  kind?: string;
  link?: string;
};

/** List the signed-in account's notifications. */
export async function GET() {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  try {
    const res = await callRpc<RpcResult & { notifications?: Notification[]; unreadCount?: number }>(
      "list_notifications",
      { p_session_token: token, p_limit: 100 },
    );
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      notifications: res.notifications ?? [],
      unreadCount: res.unreadCount ?? 0,
    });
  } catch (error) {
    console.error("[notifications:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

/** Broadcast an announcement to every active account in the organization. USG only. */
export async function POST(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  let body: Body = {};
  try {
    body = (await request.json()) as Body;
  } catch {
    body = {};
  }

  const title = (body.title ?? "").trim();
  if (!title) return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });

  try {
    const res = await callRpc<RpcResult & { notified?: number }>("broadcast_notification", {
      p_session_token: token,
      p_kind: body.kind || "announcement",
      p_title: title,
      p_body: body.body || "",
      p_link: body.link || "/app",
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, notified: res.notified ?? 0 });
  } catch (error) {
    console.error("[notifications:broadcast]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
