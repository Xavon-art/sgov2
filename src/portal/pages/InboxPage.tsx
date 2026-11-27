import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, Send, SmilePlus, Trash2, Users, MessageSquare, Check, CheckCheck } from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";

function formatMessageTime(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });
  } catch {
    return "";
  }
}

function formatThreadTime(iso?: string): string {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString("en-PH", { hour: "numeric", minute: "2-digit" });
    }
    return d.toLocaleDateString("en-PH", { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

function getInitials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase() || "").join("");
}

const INBOX_REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "👏"];

export const InboxPage: React.FC = () => {
  const { pushToast } = useAuth();
  const portal = usePortal();
  const { isUsg, isReadOnlyView, effectiveCouncilId } = useScope();

  const [threads, setThreads] = useState<{ id: string; title: string; subtitle: string; unreadCount: number; kind: "channel" | "dm"; lastMessage?: { senderName: string; text: string; createdAt: string } | null }[]>([]);
  const [activeKey, setActiveKey] = useState<string>("channel:usg-umbrella");
  const [messages, setMessages] = useState<Array<{ id: string; senderId: string; senderName: string; text: string; createdAt: string; readBy: string[]; reactions: Array<{ emoji: string; userId: string }>; unsent: boolean }>>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [draftText, setDraftText] = useState("");
  const [sending, setSending] = useState(false);
  const [unsentConfirmId, setUnsentConfirmId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const loadThreads = useCallback(async () => {
    try {
      setLoadingThreads(true);
      const res = await fetch("/api/inbox/overview", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load threads");
      const data = await res.json();
      setThreads(data.threads || []);
      window.dispatchEvent(new CustomEvent("smartgov:inbox-updated"));
    } catch {
      // handled gracefully
    } finally {
      setLoadingThreads(false);
    }
  }, []);

  const loadMessages = useCallback(async (threadKey: string) => {
    try {
      setLoadingMessages(true);
      const res = await fetch(`/api/inbox/threads/${encodeURIComponent(threadKey)}/messages`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load messages");
      const data = await res.json();
      setMessages(data.messages || []);
    } catch {
      // handled gracefully
    } finally {
      setLoadingMessages(false);
    }
  }, []);

  const sendMessage = async (threadKey: string, text: string) => {
    if (!text.trim()) return;
    setSending(true);
    try {
      const res = await fetch(`/api/inbox/threads/${encodeURIComponent(threadKey)}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (!res.ok) throw new Error("Failed to send");
      setDraftText("");
      await loadMessages(threadKey);
      pushToast("Message sent", "Your message was delivered.", "success");
    } catch {
      pushToast("Send failed", "Unable to send message.", "error");
    } finally {
      setSending(false);
    }
  };

  const handleUnsent = async (messageId: string) => {
    try {
      await fetch(`/api/inbox/messages/${encodeURIComponent(messageId)}/unsent`, { method: "POST" });
      await loadMessages(activeKey);
      pushToast("Message unsent", "Message removed from thread.", "success");
    } catch {
      pushToast("Unsend failed", "Unable to unsend message.", "error");
    } finally {
      setUnsentConfirmId(null);
    }
  };

  useEffect(() => {
    loadThreads();
    const timer = setInterval(loadThreads, 30000);
    return () => clearInterval(timer);
  }, [loadThreads]);

  useEffect(() => {
    if (activeKey) loadMessages(activeKey);
  }, [activeKey, loadMessages]);

  const filteredThreads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return threads;
    return threads.filter((t) => t.title.toLowerCase().includes(q) || t.subtitle.toLowerCase().includes(q));
  }, [threads, searchQuery]);

  const activeThread = threads.find((t) => t.id === activeKey);

  const threadItems = filteredThreads.map((t) => {
    const isActive = t.id === activeKey;
    const unread = t.unreadCount > 0;
    return (
      <button
        key={t.id}
        type="button"
        onClick={() => setActiveKey(t.id)}
        className={`flex items-center gap-2 px-3 py-2 rounded-[8px] transition-colors ${isActive ? "bg-[#E7D3A1]/45 text-[#0D2135]" : unread ? "bg-[#E7D3A1]/15 text-[#0D2135] font-medium" : "text-[#4A6580] hover:bg-[#16324F]/5 hover:text-[#0D2135]"}`}
      >
        <MessageSquare className="w-4 h-4 shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-medium truncate">{t.title}</p>
          <p className="text-[11px] text-[#7D8EA1] truncate">{t.subtitle}</p>
        </div>
        <div className="text-[10px] text-[#7D8EA1] shrink-0">{t.lastMessage ? formatThreadTime(t.lastMessage.createdAt) : ""}</div>
        {t.unreadCount > 0 && (
          <span className="px-1.5 py-0.5 min-w-[18px] text-center rounded-full bg-[#16324F] text-white text-[10px] font-semibold">{t.unreadCount}</span>
        )}
      </button>
    );
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">Inbox Messenger</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">USG–LSG council messenger with reactions and presence.</p>
        </div>
      </div>

      <div className="flex flex-col lg:flex-row gap-6 h-[calc(100vh-200px)]">
        {/* Threads list */}
        <div className="lg:w-1/3 bg-white rounded-[16px] hairline-border overflow-hidden flex flex-col">
          <div className="px-4 py-3 hairline-b flex items-center justify-between">
            <h2 className="text-[14px] font-semibold text-[#0D2135]">Conversations</h2>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search threads..."
              className="w-[140px] px-2 py-1 rounded-[6px] bg-[#FAFAF7] hairline-border text-[11px]"
            />
          </div>
          <div className="overflow-y-auto">
            {loadingThreads ? (
              <div className="p-4 flex flex-col items-center justify-center py-10 text-[#7D8EA1] text-[12px]">Loading threads…</div>
            ) : filteredThreads.length === 0 ? (
              <div className="p-6 text-center text-[#7D8EA1] text-[12px]">No conversations found.</div>
            ) : (
              <div className="divide-y divide-[rgba(22,50,79,0.08)]">{threadItems}</div>
            )}
          </div>
        </div>

        {/* Messages */}
        <div className="lg:w-2/3 flex flex-col bg-white rounded-[16px] hairline-border overflow-hidden">
          <div className="px-4 py-3 hairline-b flex items-center justify-between">
            <div>
              <h2 className="text-[14px] font-semibold text-[#0D2135]">{activeThread?.title || "Select a conversation"}</h2>
              <p className="text-[11px] text-[#7D8EA1]">{activeThread?.subtitle || ""}</p>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {loadingMessages ? (
              <div className="flex flex-col items-center justify-center py-20 text-[#7D8EA1] text-[12px]">Loading messages…</div>
            ) : messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-[#7D8EA1] text-[12px]">No messages yet. Start the conversation.</div>
            ) : (
              <div>
                {messages.map((m) => {
                  const isOwn = m.senderId === (portal.user.id || "");
                  const isUnsent = m.unsent;
                  return (
                    <div
                      key={m.id}
                      className={`flex ${isOwn ? "flex-row-reverse" : ""} mb-3`}
                    >
                      <div className={`max-w-[80%] ${isOwn ? "text-right" : "text-left"}`}>
                        <div className={`inline-block rounded-[10px] p-2.5 ${isOwn ? "bg-[#16324F] text-white" : "bg-[#F4F2EA] text-[#0D2135]"}`}>
                          <p className="text-[12px] leading-relaxed whitespace-pre-wrap">{isUnsent ? "(unsent)" : m.text}</p>
                          <span className="text-[10px] text-[rgba(255,255,255,0.6)] mt-1 block">{isOwn ? "" : m.senderName}</span>
                          <span className="text-[10px] text-[rgba(22,50,79,0.5)] mt-1 block">{formatMessageTime(m.createdAt)}</span>
                        </div>
                        <div className="flex gap-1 mt-1">
                          {INBOX_REACTION_EMOJIS.map((emoji) => {
                            const hasReacted = m.reactions.some((r) => r.emoji === emoji);
                            return (
                              <button
                                key={emoji}
                                type="button"
                                onClick={() => pushToast("Reaction", `Reacted ${emoji}`, "info")}
                                className={`w-6 h-6 rounded-full flex items-center justify-center text-xs transition-colors ${hasReacted ? "bg-[#E7D3A1] text-[#0D2135]" : "bg-[#FAFAF7] text-[#7D8EA1] hover:bg-[#16324F]/5"}`}
                              >
                                {emoji}
                              </button>
                            );
                          })}
                          {!isUnsent && (
                            <button
                              type="button"
                              onClick={() => setUnsentConfirmId(m.id)}
                              className="text-[10px] text-[#A64545] hover:text-[#8E3939] cursor-pointer"
                            >
                              Unsend
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div ref={bottomRef} />
              </div>
            )}
          </div>
          <div className="px-4 py-2 hairline-t bg-[#FAFAF7]">
            <div className="flex gap-2">
              <input
                type="text"
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder="Type a message…"
                className="flex-1 px-3 py-2 rounded-[8px] bg-white hairline-border text-[13px] focus:ring-0"
                onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && sendMessage(activeKey, draftText)}
              />
              <button
                type="button"
                onClick={() => sendMessage(activeKey, draftText)}
                disabled={sending || !draftText.trim()}
                className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135] cursor-pointer disabled:opacity-60"
              >
                {sending ? "Sending…" : "Send"}
              </button>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(unsentConfirmId)}
        title="Unsend message?"
        message="Remove this message from the conversation thread?"
        confirmLabel="Unsend"
        onConfirm={() => unsentConfirmId && handleUnsent(unsentConfirmId)}
        onCancel={() => setUnsentConfirmId(null)}
      />
    </div>
  );
};