import React, { useCallback, useEffect, useState } from "react";
import { MessageCircle, Send } from "lucide-react";
import { useAuth } from "../PortalContext";
import { useRealtimeSignals } from "@/lib/realtime";
import { ConfirmDialog } from "./ui/ConfirmDialog";

type CommentRow = {
  id: string;
  authorName: string;
  authorSide: string;
  body: string;
  unitName: string | null;
  createdAt: string;
  mine: boolean;
  private?: boolean;
};

/**
 * Public task thread. Comments are visible to USG and to every council assigned
 * to the post; the "Private — USG only" checkbox writes a note only USG (and the
 * author) can read.
 */
export const TaskComments: React.FC<{ taskId: string; className?: string }> = ({ taskId, className }) => {
  const { pushToast, user } = useAuth();
  const [comments, setComments] = useState<CommentRow[]>([]);
  const [editingComment, setEditingComment] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [draft, setDraft] = useState("");
  const [privateNote, setPrivateNote] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<CommentRow | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/comments`, { cache: "no-store" })
      .then((r) => r.json())
      .catch(() => ({ ok: false }));
    if (res.ok) setComments(Array.isArray(res.comments) ? res.comments : []);
  }, [taskId]);

  useEffect(() => { void load(); }, [load]);
  useRealtimeSignals(user?.id ?? null, ["task"], () => { void load(); });

  const postComment = async () => {
    if (!draft.trim()) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: draft.trim(), private: privateNote }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not post the comment.");
      setDraft("");
      setPrivateNote(false);
      await load();
    } catch (e) {
      pushToast("Failed", e instanceof Error ? e.message : "Could not post the comment.", "error");
    } finally {
      setBusy(false);
    }
  };

  const saveCommentEdit = async (messageId: string) => {
    if (!editText.trim()) return;
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/comments`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId, body: editText.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not edit the comment.");
      setEditingComment(null);
      setEditText("");
      await load();
    } catch (e) {
      pushToast("Failed", e instanceof Error ? e.message : "Could not edit the comment.", "error");
    }
  };

  const deleteComment = async (messageId: string) => {
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/comments`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messageId }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not delete the comment.");
      await load();
    } catch (e) {
      pushToast("Failed", e instanceof Error ? e.message : "Could not delete the comment.", "error");
    }
  };

  return (
    <section className={`bg-white rounded-[16px] hairline-border p-5 space-y-3 ${className ?? ""}`}>
      <div className="flex items-center gap-2">
        <MessageCircle className="w-4 h-4 text-[#A8822F]" />
        <h2 className="text-[13px] font-semibold text-[#0D2135]">Comments</h2>
        <span className="text-[11px] text-[#7D8EA1]">{comments.length}</span>
        <span className="ml-auto text-[11px] text-[#7D8EA1]">Visible to USG and your council</span>
      </div>

      {comments.length === 0 ? (
        <p className="text-[12px] text-[#7D8EA1]">No comments yet.</p>
      ) : (
        <ul className="space-y-2">
          {comments.map((c) => (
            <li key={c.id} className="rounded-[10px] bg-[#FAFAF7] hairline-border px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold text-[#16324F]">
                  {c.authorName}
                  <span className="ml-1 font-normal text-[#7D8EA1]">
                    {c.authorSide === "usg" ? "USG" : c.unitName ?? "LSG"}
                  </span>
                  {c.private && (
                    <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-[#F4F2EA] text-[10px] font-semibold text-[#A8822F]">
                      Private comment
                    </span>
                  )}
                </p>
                <span className="text-[10px] text-[#7D8EA1]">
                  {new Date(c.createdAt).toLocaleString("en-PH", {
                    month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
                  })}
                </span>
              </div>
              {editingComment === c.id ? (
                <div className="mt-1 space-y-2">
                  <textarea
                    rows={2}
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    className="w-full px-2 py-1.5 rounded-[6px] bg-white hairline-border text-[12px] text-[#0D2135]"
                  />
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => setEditingComment(null)} className="text-[11px] font-semibold text-[#7D8EA1] cursor-pointer">Cancel</button>
                    <button type="button" onClick={() => saveCommentEdit(c.id)} className="text-[11px] font-semibold text-[#16324F] cursor-pointer">Save</button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[12px] text-[#4A6580] whitespace-pre-wrap mt-1">{c.body}</p>
                  {c.mine && (
                    <span className="shrink-0 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => { setEditingComment(c.id); setEditText(c.body); }}
                        className="text-[11px] font-semibold text-[#A8822F] hover:underline cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete(c)}
                        className="text-[11px] font-semibold text-[#A64545] hover:underline cursor-pointer"
                      >
                        Delete
                      </button>
                    </span>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="rounded-[10px] hairline-border p-2.5 flex flex-col gap-2">
        <textarea
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Write a comment…"
          className="w-full text-[12px] bg-transparent outline-none text-[#0D2135] placeholder:text-[#9AA9B8] resize-none"
        />
        <div className="flex items-center justify-between gap-2">
          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#4A6580] cursor-pointer">
            <input
              type="checkbox"
              checked={privateNote}
              onChange={(e) => setPrivateNote(e.target.checked)}
            />
            Private — USG only
          </label>
          <button
            type="button"
            onClick={postComment}
            disabled={busy || !draft.trim()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#16324F] text-white text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            Post
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete this comment?"
        message="The comment will be removed from this thread for everyone."
        confirmLabel="Delete"
        destructive
        onCancel={() => setPendingDelete(null)}
        onConfirm={async () => {
          if (!pendingDelete) return;
          const target = pendingDelete;
          setPendingDelete(null);
          await deleteComment(target.id);
        }}
      />
    </section>
  );
};
