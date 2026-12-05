import React, { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarDays, ListChecks, Lock, Paperclip, Pencil, X } from "lucide-react";
import { useAuth } from "../PortalContext";
import { useRealtimeSignals } from "@/lib/realtime";
import { DocumentPreviewModal } from "./ui/DocumentPreviewModal";
import { SubmissionTrackerCompact } from "./SubmissionTracker";
import { DateSelects } from "./ui/DateSelects";

type PostFile = {
  storagePath: string;
  originalName: string;
  mimeType?: string | null;
  sizeBytes?: number;
  createdAt?: string;
};

const isImageFile = (f: PostFile) =>
  /^image\//i.test(String(f.mimeType ?? "")) || /\.(png|jpe?g|gif|webp|bmp)$/i.test(f.originalName);

function fileSize(bytes: unknown): string {
  const n = Number(bytes ?? 0);
  if (!Number.isFinite(n) || n <= 0) return "";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

type TaskRow = Record<string, any>;
const taskId = (t: TaskRow) => String(t.id ?? t.task_id ?? "");
const taskDue = (t: TaskRow) => String(t.dueDate ?? t.due_date ?? "");
const taskStatus = (t: TaskRow) => String(t.status ?? t.mineStatus ?? "pending");

function postedDate(value: string): string {
  if (!value) return "No deadline";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString("en-PH", {
    month: "short", day: "numeric", year: "numeric",
  });
}

function timeAgo(value: unknown): string {
  if (!value) return "";
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return "";
  const minutes = Math.max(0, Math.floor((Date.now() - d.getTime()) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return d.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
}

function turnedInAt(value: unknown): string {
  if (!value) return "";
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-PH", {
    month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit",
  });
}

function statusLabel(status: string): string {
  const key = status.toLowerCase();
  if (key === "submitted") return "Turned in";
  const words = key.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const PostEditor: React.FC<{
  id: string;
  title: string;
  details: string;
  due: string;
  onDone: () => void;
  onCancel: () => void;
}> = ({ id, title, details, due, onDone, onCancel }) => {
  const { pushToast } = useAuth();
  const [nextTitle, setNextTitle] = useState(title);
  const [nextDetails, setNextDetails] = useState(details);
  const [nextDue, setNextDue] = useState(due);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!nextTitle.trim()) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: nextTitle.trim(),
          details: nextDetails,
          dueDate: nextDue || null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not save the post.");
      pushToast("Post updated", "The assignment was updated for every council.", "success");
      onDone();
    } catch (e) {
      pushToast("Failed", e instanceof Error ? e.message : "Could not save the post.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border-t border-[rgba(22,50,79,0.08)] px-5 py-5 space-y-3 bg-[#FAFAF7]">
      <div className="flex items-center justify-between">
        <p className="text-[13px] font-semibold text-[#0D2135]">Edit assignment post</p>
        <button type="button" onClick={onCancel} className="text-[#7D8EA1] hover:text-[#16324F] cursor-pointer">
          <X className="w-4 h-4" />
        </button>
      </div>
      <input
        value={nextTitle}
        onChange={(e) => setNextTitle(e.target.value)}
        placeholder="Assignment title"
        className="w-full px-3 py-2 rounded-[8px] bg-white hairline-border text-[13px] text-[#0D2135]"
      />
      <textarea
        rows={3}
        value={nextDetails}
        onChange={(e) => setNextDetails(e.target.value)}
        placeholder="Announcement / instructions"
        className="w-full px-3 py-2 rounded-[8px] bg-white hairline-border text-[13px] text-[#0D2135]"
      />
      <div className="flex flex-col gap-1.5">
        <p className="text-[11px] font-semibold text-[#4A6580]">Deadline</p>
        <DateSelects label="Assignment deadline" value={nextDue} onChange={setNextDue} />
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="px-3 py-1.5 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] cursor-pointer">
          Cancel
        </button>
        <button type="button" onClick={save} disabled={saving} className="px-4 py-1.5 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold disabled:opacity-60 cursor-pointer">
          {saving ? "Saving…" : "Save changes"}
        </button>
      </div>
    </div>
  );
};



const PostAttachments: React.FC<{
  files: PostFile[];
  onPreview: (doc: { id: string; name: string }) => void;
}> = ({ files, onPreview }) => {
  if (files.length === 0) return null;
  const images = files.filter(isImageFile);
  const others = files.filter((f) => !isImageFile(f));
  return (
    <div className="space-y-2">
      {images.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {images.map((f) => (
            <button
              key={f.storagePath}
              type="button"
              onClick={() => onPreview({ id: f.storagePath, name: f.originalName })}
              className="relative rounded-[10px] overflow-hidden hairline-border bg-[#FAFAF7] cursor-pointer"
              title={f.originalName}
            >
              <img
                src={`/api/documents/preview?id=${encodeURIComponent(f.storagePath)}`}
                alt={f.originalName}
                className="w-full h-32 object-cover"
              />
              <span className="absolute bottom-0 left-0 right-0 px-2 py-1 text-[10px] font-semibold text-white bg-black/45 truncate text-left">
                {f.originalName}
              </span>
            </button>
          ))}
        </div>
      )}
      {others.length > 0 && (
        <ul className="space-y-1.5">
          {others.map((f) => (
            <li key={f.storagePath}>
              <button
                type="button"
                onClick={() => onPreview({ id: f.storagePath, name: f.originalName })}
                className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-left cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  <Paperclip className="w-3.5 h-3.5 text-[#A8822F] shrink-0" />
                  <span className="text-[12px] font-medium text-[#0D2135] truncate">{f.originalName}</span>
                </span>
                <span className="shrink-0 text-[10px] text-[#7D8EA1]">{fileSize(f.sizeBytes)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export const AssignmentFeed: React.FC<{ isUsg: boolean }> = ({ isUsg }) => {
  const { user } = useAuth();
  const [tasks, setTasks] = useState<TaskRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; name: string } | null>(null);
  const [params] = useSearchParams();
  const focusId = params.get("post");
  const [flash, setFlash] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/tasks", { cache: "no-store" });
      const data = await res.json();
      if (data.ok) setTasks(Array.isArray(data.tasks) ? data.tasks : []);
    } catch {
      /* keep current rows */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useRealtimeSignals(user?.id ?? null, ["task"], () => { void load(); });

  // Arriving from the Requirements tab with ?post=<id>: scroll to that card and flash it.
  useEffect(() => {
    if (!focusId || loading) return;
    const el = document.getElementById(`post-${focusId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setFlash(focusId);
    const timer = window.setTimeout(() => setFlash(null), 2600);
    return () => window.clearTimeout(timer);
  }, [focusId, loading, tasks]);

  const deletePost = async (postId: string) => {
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(postId)}`, { method: "DELETE" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not delete the post.");
      setConfirmDelete(null);
      await load();
    } catch (e) {
      setConfirmDelete(null);
    }
  };

  if (loading) {
    return <div className="bg-white rounded-[16px] hairline-border p-10 text-center text-[12px] text-[#7D8EA1]">Loading assignments…</div>;
  }

  if (tasks.length === 0) {
    return (
      <div className="bg-white rounded-[16px] hairline-border p-10 text-center">
        <p className="text-[13px] text-[#7D8EA1]">
          {isUsg ? "No posts yet. Create a requirement to assign one." : "No assignments posted to your council yet."}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {tasks.map((t) => {
        const id = taskId(t);
        const status = taskStatus(t);
        const due = taskDue(t);
        const submittedAt = String(
          t.submitted_at ?? t.submittedAt ??
          (Array.isArray(t.assignments)
            ? (t.assignments.find((a: any) => a?.submittedAt)?.submittedAt ?? "")
            : ""),
        );
        const postFiles: PostFile[] = Array.isArray(t.postFiles) ? t.postFiles : [];
        const closed = Boolean(t.closed);
        return (
          <article
            key={id}
            id={`post-${id}`}
            className={`bg-white rounded-[16px] hairline-border overflow-hidden transition-shadow ${
              flash === id ? "ring-2 ring-[#A8822F] shadow-[0_0_0_4px_rgba(231,211,161,0.35)]" : ""
            }`}
          >
            <div className="px-5 py-4 flex flex-col gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 shrink-0 rounded-full bg-[#16324F] text-white flex items-center justify-center text-[12px] font-bold">
                  USG
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-semibold text-[#0D2135]">
                    University Student Government
                  </p>
                  <p className="text-[11px] text-[#7D8EA1]">
                    Assignment · {timeAgo(t.createdAt ?? t.created_at)} · {isUsg ? "You posted this" : "Posted to your council"}
                  </p>
                </div>
                <span className="shrink-0 px-2.5 py-0.5 rounded-full bg-[#F4F2EA] text-[11px] font-semibold text-[#16324F] capitalize">
                  {isUsg
                    ? `${Number(t.doneUnits ?? 0)}/${Number(t.totalUnits ?? 0)} submitted`
                    : statusLabel(status)}
                </span>
              </div>
              <h2 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">
                {String(t.title ?? "Untitled assignment")}
              </h2>
              {t.details && (
                <p className="text-[13px] leading-relaxed text-[#4A6580] whitespace-pre-wrap">
                  {String(t.details)}
                </p>
              )}
              <PostAttachments files={postFiles} onPreview={setPreview} />
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] bg-[#F4F2EA] text-[11px] font-semibold text-[#16324F]">
                  <CalendarDays className="w-3.5 h-3.5" />
                  Due {postedDate(due)}
                </span>
                {Boolean(t.overdue) && (
                  <span className="text-[11px] font-semibold text-[#A64545]">Overdue</span>
                )}
                {closed && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#4A6580]">
                    <Lock className="w-3 h-3" /> Closed
                  </span>
                )}
                {submittedAt && (
                  <span className="text-[11px] font-semibold text-[#4F7A5A]">
                    Turned in {turnedInAt(submittedAt)}
                  </span>
                )}
                <span className="text-[11px] text-[#7D8EA1]">
                  {postFiles.length > 0
                    ? `${postFiles.length} attachment${postFiles.length === 1 ? "" : "s"}`
                    : ""}
                </span>
              </div>
              {!isUsg && (
                <div className="pt-1">
                  {(() => {
                    const mine = Array.isArray(t.assignments)
                      ? (t.assignments.find((a: any) => a?.mine) ?? t.assignments[0] ?? null)
                      : null;
                    return (
                      <SubmissionTrackerCompact
                        data={{
                          status: mine?.status ?? status,
                          postedAt: t.createdAt ?? t.created_at ?? null,
                          submittedAt: mine?.submittedAt ?? (submittedAt || null),
                          reviewStartedAt: mine?.reviewStartedAt ?? t.reviewStartedAt ?? t.review_opened_at ?? null,
                          decisionStartedAt: mine?.decisionStartedAt ?? t.decisionStartedAt ?? t.decision_started_at ?? null,
                          decisionAt: mine?.decisionAt ?? null,
                          closed,
                          closedAt: t.closedAt ?? null,
                          note: mine?.decisionNote || mine?.note || null,
                        }}
                      />
                    );
                  })()}
                </div>
              )}
              {isUsg && Array.isArray(t.assignments) && t.assignments.length > 0 && (
                <div className="pt-1 space-y-1.5">
                  {t.assignments.map((a: any) => (
                    <div key={a.unitId ?? a.unitName} className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-medium text-[#4A6580] min-w-[88px]">
                        {a.unitName ?? "Council"}
                      </span>
                      <SubmissionTrackerCompact
                        perspective="usg"
                        data={{
                          status: a.status,
                          postedAt: t.createdAt ?? t.created_at ?? null,
                          submittedAt: a.submittedAt ?? null,
                          reviewStartedAt: a.reviewStartedAt ?? null,
                          decisionStartedAt: a.decisionStartedAt ?? null,
                          decisionAt: a.decisionAt ?? null,
                          closed,
                          closedAt: t.closedAt ?? null,
                          note: a.decisionNote || a.note || null,
                        }}
                      />
                    </div>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-[rgba(22,50,79,0.08)]">
                {isUsg ? (
                  <Link
                    to={`/app/submissions/${id}/review`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#16324F] text-white text-[11px] font-semibold hover:bg-[#0D2135]"
                  >
                    <ListChecks className="w-3.5 h-3.5" /> Submissions
                  </Link>
                ) : (
                  <Link
                    to={`/app/submissions/${id}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#16324F] text-white text-[11px] font-semibold hover:bg-[#0D2135]"
                  >
                    <ListChecks className="w-3.5 h-3.5" /> Submit requirements
                  </Link>
                )}
                {isUsg && (
                  <button
                    type="button"
                    onClick={() => setEditing(editing === id ? null : id)}
                    className="inline-flex items-center gap-1.5 py-2 text-[12px] font-semibold text-[#4A6580] hover:underline cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit post
                  </button>
                )}
                {isUsg && (
                  confirmDelete === id ? (
                    <span className="inline-flex items-center gap-2 py-2 text-[12px]">
                      <span className="text-[#A64545] font-semibold">Delete this post?</span>
                      <button type="button" onClick={() => deletePost(id)} className="text-[#A64545] font-semibold hover:underline cursor-pointer">Yes</button>
                      <button type="button" onClick={() => setConfirmDelete(null)} className="text-[#7D8EA1] font-semibold hover:underline cursor-pointer">Cancel</button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(id)}
                      className="inline-flex items-center gap-1.5 py-2 text-[12px] font-semibold text-[#A64545] hover:underline cursor-pointer"
                    >
                      Delete post
                    </button>
                  )
                )}
              </div>
            </div>
            {editing === id && (
              <PostEditor
                id={id}
                title={String(t.title ?? "")}
                details={String(t.details ?? "")}
                due={due}
                onDone={() => { setEditing(null); void load(); }}
                onCancel={() => setEditing(null)}
              />
            )}
          </article>
        );
      })}
      <DocumentPreviewModal doc={preview} onClose={() => setPreview(null)} />
    </div>
  );
};
