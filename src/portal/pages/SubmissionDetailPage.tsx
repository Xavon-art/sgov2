import React, { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Check, Lock, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { useAuth } from "../PortalContext";
import { useRealtimeSignals } from "@/lib/realtime";
import { FileUploader } from "../components/ui/FileUploader";
import { DocumentPreviewModal } from "../components/ui/DocumentPreviewModal";
import { SubmissionTracker } from "../components/SubmissionTracker";
import { TaskComments } from "../components/TaskComments";
import { uploadDocument } from "../upload";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";

type FileRow = {
  unitId: string;
  unitName: string;
  campusName?: string;
  submitterEmail?: string;
  storagePath: string;
  originalName: string;
  mimeType: string | null;
  sizeBytes: number;
  caption?: string;
  editedAt?: string;
  createdAt: string;
  mine: boolean;
};

type PostFile = {
  storagePath: string;
  originalName: string;
  mimeType?: string | null;
  sizeBytes?: number;
};

const isImageFile = (f: PostFile) =>
  /^image\//i.test(String(f.mimeType ?? "")) || /\.(png|jpe?g|gif|webp|bmp)$/i.test(f.originalName);

function statusLabel(status: string): string {
  const key = status.toLowerCase();
  if (key === "submitted") return "Turned in";
  const words = key.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function when(value?: string): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-PH", {
    month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
  });
}

export const SubmissionDetailPage: React.FC = () => {
  const { id = "" } = useParams();
  const { user, pushToast } = useAuth();
  const [task, setTask] = useState<any>(null);
  const [files, setFiles] = useState<FileRow[]>([]);
  const [postFiles, setPostFiles] = useState<PostFile[]>([]);
  const [assignment, setAssignment] = useState<any>(null);
  const [caption, setCaption] = useState("");
  const [status, setStatus] = useState("pending");
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [editCaption, setEditCaption] = useState("");
  const [preview, setPreview] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingDeleteFile, setPendingDeleteFile] = useState<FileRow | null>(null);

  const load = useCallback(async () => {
    const [d, f] = await Promise.all([
      fetch(`/api/tasks/${encodeURIComponent(id)}`, { cache: "no-store" }).then((r) => r.json()).catch(() => ({ ok: false })),
      fetch(`/api/tasks/${encodeURIComponent(id)}/files`, { cache: "no-store" }).then((r) => r.json()).catch(() => ({ ok: false })),
    ]);
    if (d.ok) {
      setTask(d.task ?? null);
      setPostFiles(Array.isArray(d.postFiles) ? d.postFiles : []);
      const mine = Array.isArray(d.assignments) ? d.assignments.find((a: any) => a.mine === true) : null;
      setAssignment(mine ?? null);
      setStatus(String(mine?.status ?? "pending"));
    }
    if (f.ok) setFiles(Array.isArray(f.files) ? f.files : []);
  }, [id]);

  useEffect(() => { void load(); }, [load]);
  useRealtimeSignals(user?.id ?? null, ["task"], () => { void load(); });

  // Realtime can be dropped on a flaky mobile connection, so each open
  // submission also refetches its current stage on a short timer and whenever
  // the tab becomes visible again.
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === "visible") void load();
    };
    const timer = window.setInterval(tick, 15_000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [load]);

  const attach = async (doc: { id: string; name: string; size: number; mime: string }) => {
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(id)}/files`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storagePath: doc.id,
          originalName: doc.name,
          mimeType: doc.mime,
          sizeBytes: doc.size,
          caption,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not attach the file.");
      setCaption("");
      await load();
    } catch (e) {
      pushToast("Failed", e instanceof Error ? e.message : "Could not attach the file.", "error");
    }
  };

  const saveCaption = async (path: string) => {
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(id)}/files`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storagePath: path, caption: editCaption }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not update the caption.");
      setEditingPath(null);
      await load();
    } catch (e) {
      pushToast("Failed", e instanceof Error ? e.message : "Could not update the caption.", "error");
    }
  };

  const removeFile = async (path: string) => {
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(id)}/files`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storagePath: path }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not delete the file.");
      await load();
    } catch (e) {
      pushToast("Failed", e instanceof Error ? e.message : "Could not delete the file.", "error");
    }
  };

  const replaceFile = async (oldPath: string, caption: string, file: File) => {
    if (file.size > 25 * 1024 * 1024) {
      pushToast("Too large", `${file.name} exceeds the 25 MB limit.`, "error");
      return;
    }
    setBusy(true);
    try {
      const doc = await uploadDocument(file, id, "task_response");
      const newPath = String(doc.storagePath ?? doc.id);

      const at = await fetch(`/api/tasks/${encodeURIComponent(id)}/files`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storagePath: newPath,
          originalName: doc.name,
          mimeType: doc.mime,
          sizeBytes: doc.size,
          caption,
        }),
      });
      const ad = await at.json();
      if (!at.ok || !ad.ok) throw new Error(ad.message || "Could not attach the replacement.");

      if (newPath !== oldPath) {
        await fetch(`/api/tasks/${encodeURIComponent(id)}/files`, {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ storagePath: oldPath }),
        });
      }

      // Marking the caption stamps `edited_at`, which is what the Edited badge reads.
      await fetch(`/api/tasks/${encodeURIComponent(id)}/files`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storagePath: newPath, caption }),
      });

      pushToast("File replaced", doc.name, "success");
      await load();
    } catch (e) {
      pushToast("Failed", e instanceof Error ? e.message : "Could not replace the file.", "error");
    } finally {
      setBusy(false);
    }
  };

  const turnIn = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(id)}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not turn in.");
      pushToast("Turned in", "Your submission was sent to USG.", "success");
      await load();
    } catch (e) {
      pushToast("Failed", e instanceof Error ? e.message : "Could not turn in.", "error");
    } finally {
      setBusy(false);
    }
  };

  const closed = Boolean(task?.closed);
  const canTurnIn = !closed && ["draft", "pending", "returned", "rejected", "denied"].includes(status.toLowerCase());
  const mine = files.filter((f) => f.mine);

  if (!task) {
    return <div className="p-10 text-center text-[12px] text-[#7D8EA1]">Loading assignment…</div>;
  }

  return (
    <div className="max-w-[800px] mx-auto flex flex-col gap-5 pb-12">
      <Link to="/app/submissions" className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#4A6580]">
        <ArrowLeft className="w-4 h-4" /> Back to Submissions
      </Link>

      <section className="bg-white rounded-[16px] hairline-border p-6 space-y-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-full bg-[#16324F] text-white flex items-center justify-center text-[12px] font-bold">USG</div>
          <div>
            <p className="text-[13px] font-semibold text-[#0D2135]">University Student Government</p>
            <p className="text-[11px] text-[#7D8EA1]">Assignment</p>
          </div>
        </div>
        <h1 className="font-serif-title text-[26px] font-semibold text-[#0D2135]">{task.title}</h1>
        <p className="text-[13px] text-[#4A6580] whitespace-pre-wrap">{task.details || "No further instructions."}</p>
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="px-2.5 py-1 rounded-[8px] bg-[#F4F2EA] font-semibold text-[#16324F]">
            Due {task.dueDate ? String(task.dueDate) : "No deadline"}
          </span>
          <span className="px-2.5 py-1 rounded-[8px] bg-[#F4F2EA] font-semibold text-[#16324F]">
            {statusLabel(status)}
          </span>
          {task.closed && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] bg-[#F4F2EA] font-semibold text-[#4A6580]">
              <Lock className="w-3 h-3" /> Closed {when(task.closedAt)}
            </span>
          )}
          {assignment?.submittedAt && (
            <span className="text-[11px] font-semibold text-[#4F7A5A]">
              Turned in {when(assignment.submittedAt)}
            </span>
          )}
        </div>

        {assignment && (assignment.decisionNote || assignment.note) && (
          <div className={`rounded-[10px] hairline-border px-3 py-2.5 ${["denied", "rejected"].includes(status.toLowerCase()) ? "bg-[#FBEAEA]" : "bg-[#EAF2EC]"}`}>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6580]">
              USG note {assignment.decisionAt ? `· ${when(assignment.decisionAt)}` : ""}
            </p>
            <p className="text-[12px] text-[#0D2135] whitespace-pre-wrap mt-0.5">
              {assignment.decisionNote || assignment.note}
            </p>
            {["denied", "rejected"].includes(status.toLowerCase()) && (
              <p className="text-[11px] text-[#4A6580] mt-1">
                Fix the files below, then turn in again.
              </p>
            )}
          </div>
        )}
      </section>

      {assignment && (
        <section className="bg-white rounded-[16px] hairline-border p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[13px] font-semibold text-[#0D2135]">Submission tracker</h2>
            <span className="text-[11px] font-semibold text-[#4A6580]">{statusLabel(status)}</span>
          </div>
          <SubmissionTracker
            data={{
              status,
              postedAt: task.createdAt ?? null,
              submittedAt: assignment.submittedAt ?? null,
              reviewStartedAt: assignment.reviewStartedAt ?? null,
              decisionStartedAt: assignment.decisionStartedAt ?? null,
              decisionAt: assignment.decisionAt ?? null,
              closed: Boolean(task.closed),
              closedAt: task.closedAt ?? null,
              note: assignment.decisionNote || assignment.note || null,
            }}
          />
        </section>
      )}

      {postFiles.length > 0 && (
        <section className="bg-white rounded-[16px] hairline-border p-5 space-y-3">
          <h2 className="text-[13px] font-semibold text-[#0D2135]">Reference files from USG</h2>
          {postFiles.filter(isImageFile).length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {postFiles.filter(isImageFile).map((f) => (
                <button
                  key={f.storagePath}
                  type="button"
                  onClick={() => setPreview({ id: f.storagePath, name: f.originalName })}
                  className="rounded-[10px] overflow-hidden hairline-border bg-[#FAFAF7] cursor-pointer"
                  title={f.originalName}
                >
                  <img
                    src={`/api/documents/preview?id=${encodeURIComponent(f.storagePath)}`}
                    alt={f.originalName}
                    className="w-full h-32 object-cover"
                  />
                </button>
              ))}
            </div>
          )}
          {postFiles.filter((f) => !isImageFile(f)).length > 0 && (
            <ul className="space-y-1.5">
              {postFiles.filter((f) => !isImageFile(f)).map((f) => (
                <li key={f.storagePath}>
                  <button
                    type="button"
                    onClick={() => setPreview({ id: f.storagePath, name: f.originalName })}
                    className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-left cursor-pointer"
                  >
                    <span className="text-[12px] font-medium text-[#0D2135] truncate">{f.originalName}</span>
                    <span className="shrink-0 text-[11px] font-semibold text-[#A8822F]">Preview</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="bg-white rounded-[16px] hairline-border p-6 space-y-4">
        <div>
          <h2 className="text-[15px] font-semibold text-[#0D2135]">Your submission</h2>
          {!task.closed && (
            <p className="text-[11px] text-[#7D8EA1]">Any file format · 25 MB max per file · add as many files as you need.</p>
          )}
        </div>
        {task.closed ? (
          <p className="text-[12px] text-[#4A6580]">
            This post is closed. It no longer accepts new files or turn-ins.
          </p>
        ) : (
          <>
            <div>
              <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">Caption (private — USG only)</label>
              <input
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Add a note for USG about this file…"
                className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[12px]"
              />
            </div>
            <FileUploader
              submissionId={id}
              slotKey="task_response"
              acceptExts={[]}
              multiple
              documents={[]}
              onUploaded={attach}
              onPreview={() => undefined}
            />
          </>
        )}
        <div className="space-y-2">
          {mine.length === 0 ? (
            <p className="text-[12px] text-[#7D8EA1]">No files attached yet.</p>
          ) : mine.map((f) => (
            <div key={f.storagePath} className="rounded-[10px] bg-[#FAFAF7] hairline-border px-3 py-2 space-y-1.5">
              <div className="flex items-center justify-between gap-3">
                <button type="button" onClick={() => setPreview({ id: f.storagePath, name: f.originalName })} className="text-[12px] font-medium text-[#0D2135] truncate hover:underline cursor-pointer">
                  {f.originalName}
                </button>
                <div className="shrink-0 flex items-center gap-2">
                  {f.editedAt && <span className="text-[10px] font-semibold text-[#A8822F]">Edited</span>}
                  <button type="button" onClick={() => { setEditingPath(f.storagePath); setEditCaption(f.caption ?? ""); }} className="text-[11px] font-semibold text-[#4A6580] hover:underline cursor-pointer"><Pencil className="w-3 h-3 inline" /> Edit</button>
                  {!task.closed && (
                    <label className="text-[11px] font-semibold text-[#4A6580] hover:underline cursor-pointer">
                      <RefreshCw className="w-3 h-3 inline" /> Replace
                      <input
                        type="file"
                        className="hidden"
                        onChange={(e) => {
                          const next = e.target.files?.[0];
                          if (next) void replaceFile(f.storagePath, f.caption ?? "", next);
                          e.target.value = "";
                        }}
                      />
                    </label>
                  )}
                  <button type="button" onClick={() => setPendingDeleteFile(f)} className="text-[11px] font-semibold text-[#A64545] hover:underline cursor-pointer"><Trash2 className="w-3 h-3 inline" /> Delete</button>
                </div>
              </div>
              {editingPath === f.storagePath ? (
                <div className="flex items-center gap-2">
                  <input value={editCaption} onChange={(e) => setEditCaption(e.target.value)} className="flex-1 px-2 py-1 rounded-[6px] bg-white hairline-border text-[11px]" />
                  <button type="button" onClick={() => saveCaption(f.storagePath)} className="text-[11px] font-semibold text-[#16324F] cursor-pointer">Save</button>
                  <button type="button" onClick={() => setEditingPath(null)} className="text-[11px] text-[#7D8EA1] cursor-pointer">Cancel</button>
                </div>
              ) : f.caption ? (
                <p className="text-[11px] text-[#A8822F]">Private: {f.caption}</p>
              ) : null}
            </div>
          ))}
        </div>
      </section>
      <div className="flex justify-end">
        <button
          type="button"
          onClick={turnIn}
          disabled={busy || !canTurnIn}
          className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-[8px] text-[12px] font-semibold ${
            canTurnIn ? "bg-[#16324F] text-white hover:bg-[#0D2135] cursor-pointer" : "bg-[#EAF2EC] text-[#4F7A5A] cursor-default"
          } disabled:opacity-70`}
        >
          {closed ? (
            <><Lock className="w-4 h-4" /> Closed</>
          ) : canTurnIn ? (
            busy ? "Turning in…" : ["denied", "rejected"].includes(status.toLowerCase()) ? "Resubmit" : "Turn in"
          ) : (
            <><Check className="w-4 h-4" /> Turned in</>
          )}
        </button>
      </div>
      <TaskComments taskId={id} />
      <ConfirmDialog
        open={Boolean(pendingDeleteFile)}
        title="Delete this file?"
        message={pendingDeleteFile ? `“${pendingDeleteFile.originalName}” will be permanently removed from this assignment.` : ""}
        confirmLabel="Delete file"
        destructive
        onCancel={() => setPendingDeleteFile(null)}
        onConfirm={async () => {
          if (!pendingDeleteFile) return;
          const target = pendingDeleteFile;
          setPendingDeleteFile(null);
          await removeFile(target.storagePath);
        }}
      />
      <DocumentPreviewModal doc={preview} onClose={() => setPreview(null)} />
    </div>
  );
};
