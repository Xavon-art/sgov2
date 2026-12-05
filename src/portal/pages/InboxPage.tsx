import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, Send, SmilePlus, Trash2, Users, MessageSquare, Check, CheckCheck, ThumbsUp, Heart, Laugh, Star, Frown, Sparkles } from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { useRealtimeSignals } from "@/lib/realtime";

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

const INBOX_REACTIONS = [
  { key: "like", label: "Like", Icon: ThumbsUp },
  { key: "love", label: "Love", Icon: Heart },
  { key: "laugh", label: "Laugh", Icon: Laugh },
  { key: "wow", label: "Wow", Icon: Star },
  { key: "sad", label: "Sad", Icon: Frown },
  { key: "clap", label: "Appreciate", Icon: Sparkles },
];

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
  const [reactionPicker, setReactionPicker] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const hasLoadedRef = useRef(false);
  const loadingThreadsRef = useRef(false);
  const loadedThreadRef = useRef<string | null>(null);
  const loadingMessagesRef = useRef(false);
  const messageRequestRef = useRef(0);

  const loadThreads = useCallback(async () => {
    if (loadingThreadsRef.current) return;
    loadingThreadsRef.current = true;
    try {
      if (!hasLoadedRef.current) setLoadingThreads(true);
      const res = await fetch("/api/inbox/overview", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load threads");
      const data = await res.json();
      if (Array.isArray(data.threads)) {
        setThreads(data.threads);
        hasLoadedRef.current = true;
      }
      window.dispatchEvent(new CustomEvent("smartgov:inbox-updated"));
    } catch {
      // Keep the list that is already on screen.
    } finally {
      loadingThreadsRef.current = false;
      setLoadingThreads(false);
    }
  }, []);

  const loadMessages = useCallback(async (threadKey: string, opts?: { silent?: boolean }) => {
    if (loadingMessagesRef.current && loadedThreadRef.current === threadKey) return;
    loadingMessagesRef.current = true;
    const firstLoad = loadedThreadRef.current !== threadKey;
    const requestId = ++messageRequestRef.current;
    try {
      // Only the first open of a thread shows the placeholder. Realtime pushes
      // update the pane in place so it never blinks back to "Loading…".
      if (firstLoad && !opts?.silent) setLoadingMessages(true);
      const res = await fetch(`/api/inbox/threads/${encodeURIComponent(threadKey)}/messages`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to load messages");
      const data = await res.json();
      // A slower response for a thread the user already left must not win.
      if (requestId !== messageRequestRef.current) return;
      if (Array.isArray(data.messages)) {
        setMessages(data.messages);
        loadedThreadRef.current = threadKey;
      }
    } catch {
      // Keep whatever is already on screen.
    } finally {
      if (requestId === messageRequestRef.current) {
        loadingMessagesRef.current = false;
        setLoadingMessages(false);
      }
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
      await loadThreads();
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

  const reactToMessage = async (messageId: string, reaction: string) => {
    setReactionPicker(null);
    try {
      const res = await fetch(`/api/inbox/messages/${encodeURIComponent(messageId)}/reactions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reaction }),
      });
      const data = await res.json();
      if (data.ok && Array.isArray(data.reactions)) {
        setMessages((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, reactions: data.reactions } : m)),
        );
      }
    } catch {
      pushToast("Reaction failed", "Unable to save reaction.", "error");
    }
  };

  useEffect(() => {
    loadThreads();
  }, [loadThreads]);

  useEffect(() => {
    if (activeKey) loadMessages(activeKey);
  }, [activeKey, loadMessages]);

  useRealtimeSignals(portal.user.id || null, ["message"], () => {
    void loadThreads();
    if (activeKey) void loadMessages(activeKey, { silent: true });
  });

  // Keep the newest message in view as realtime pushes arrive.
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "nearest" });
  }, [messages.length, activeKey]);

  // The reaction picker closes as soon as the user picks one, clicks elsewhere,
  // or presses Escape.
  useEffect(() => {
    if (!reactionPicker) return;
    const close = () => setReactionPicker(null);
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-reaction-picker]")) return;
      close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [reactionPicker]);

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
              <div className="p-4 flex flex-col items-center justify-center py-10 text-[#7D8EA1] text-[12px]">Loading threads...</div>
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
                  const counts = m.reactions.reduce<Record<string, number>>((acc, r) => {
                    acc[r.emoji] = (acc[r.emoji] ?? 0) + 1;
                    return acc;
                  }, {});
                  const pickerOpen = reactionPicker === m.id;
                  const myReaction = m.reactions.find((r) => r.userId === (portal.user.id || ""))?.emoji;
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
                          {Object.entries(counts).map(([key, count]) => {
                            const meta = INBOX_REACTIONS.find((r) => r.key === key);
                            const Icon = meta?.Icon ?? Star;
                            return (
                              <button key={key} type="button" title={meta?.label ?? key} onClick={() => reactToMessage(m.id, key)}
                                className={`h-6 px-1.5 rounded-full flex items-center gap-1 text-[10px] ${key === myReaction ? "bg-[#E7D3A1]/60 text-[#0D2135] font-semibold" : "bg-[#FAFAF7] text-[#4A6580]"}`}>
                                <Icon className="w-3.5 h-3.5" />
                                <span>{count}</span>
                              </button>
                            );
                          })}
                          {!isUnsent && (
                            <button type="button" title="React" data-reaction-picker onClick={() => setReactionPicker(pickerOpen ? null : m.id)}
                              className="w-6 h-6 rounded-full flex items-center justify-center bg-[#FAFAF7] text-[#7D8EA1]">
                              <SmilePlus className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {pickerOpen && (
                            <div data-reaction-picker className="flex items-center gap-1 px-1.5 py-1 rounded-full bg-white hairline-border">
                              {INBOX_REACTIONS.map(({ key, label, Icon }) => (
                                <button key={key} type="button" title={label} onClick={() => reactToMessage(m.id, key)}
                                  className={`w-6 h-6 rounded-full flex items-center justify-center ${key === myReaction ? "bg-[#E7D3A1]/60 text-[#0D2135]" : "text-[#4A6580] hover:bg-[#F4F2EA]"}`}>
                                  <Icon className="w-3.5 h-3.5" />
                                </button>
                              ))}
                            </div>
                          )}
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