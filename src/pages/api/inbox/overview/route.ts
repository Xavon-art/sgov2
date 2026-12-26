import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Conversation = {
  id: string;
  subject?: string | null;
  createdAt?: string;
  updatedAt?: string;
  withName?: string | null;
  withEmail?: string | null;
  withCampus?: string | null;
  withKind?: string | null;
  lastMessage?: { body?: string | null; createdAt?: string; senderName?: string; unsent?: boolean } | null;
  unreadCount?: number;
};

function mapThread(c: Conversation) {
  const isUmbrella = c.subject === "usg-umbrella";
  const last = c.lastMessage;
  const lastText = last
    ? last.unsent
      ? "(unsent)"
      : String(last.body ?? "")
    : "";
  return {
    id: isUmbrella ? "channel:usg-umbrella" : `dm:${c.id}`,
    conversationId: c.id,
    title: isUmbrella ? "USG Umbrella" : (c.withName || c.withEmail || "Conversation"),
    subtitle: isUmbrella ? "All USG and LSG officers" : (c.withCampus || c.withEmail || ""),
    unreadCount: Number(c.unreadCount ?? 0),
    kind: isUmbrella ? "channel" : "dm",
    lastMessage: last
      ? {
          senderName: last.senderName || "",
          text: lastText,
          createdAt: last.createdAt || c.updatedAt || c.createdAt || new Date().toISOString(),
        }
      : null,
  };
}

export async function GET() {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  try {
    // Ensure the org-wide umbrella channel exists and the caller is in it.
    const umbrella = await callRpc<RpcResult & { conversationId?: string }>(
      "get_or_create_umbrella_conversation",
      { p_session_token: token },
    );
    // Non-fatal: if it fails (e.g. no org) we still try to list conversations.
    const umbrellaId = umbrella.ok ? umbrella.conversationId : null;

    const res = await callRpc<RpcResult & { conversations?: Conversation[] }>("list_conversations", {
      p_session_token: token,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });

    const conversations = res.conversations ?? [];
    let threads = conversations.map(mapThread);

    // If umbrella wasn't returned (new org / edge case), surface it.
    if (umbrellaId && !threads.some((t) => t.conversationId === umbrellaId)) {
      threads = [
        {
          id: "channel:usg-umbrella",
          conversationId: umbrellaId,
          title: "USG Umbrella",
          subtitle: "All USG and LSG officers",
          unreadCount: 0,
          kind: "channel" as const,
          lastMessage: null,
        },
        ...threads,
      ];
    }

    // Channel first, then DMs by recent activity.
    threads.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "channel" ? -1 : 1;
      const at = a.lastMessage?.createdAt ? Date.parse(a.lastMessage.createdAt) : 0;
      const bt = b.lastMessage?.createdAt ? Date.parse(b.lastMessage.createdAt) : 0;
      return bt - at;
    });

    return NextResponse.json({ ok: true, threads });
  } catch (error) {
    console.error("[inbox:overview]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
