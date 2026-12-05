import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Check, Lock, X } from "lucide-react";
import { useAuth } from "../PortalContext";
import { useRealtimeSignals } from "@/lib/realtime";
import { DocumentPreviewModal } from "../components/ui/DocumentPreviewModal";
import { SubmissionTracker } from "../components/SubmissionTracker";
import { TaskComments } from "../components/TaskComments";

type Assignment = {
  unitId: string;
  unitName: string;
  status: string;
  note?: string;
  decisionNote?: string;
  submittedAt?: string;
  reviewStartedAt?: string;
  decisionStartedAt?: string;
  decisionAt?: string;
};
type FileRow = {
  unitId: string; unitName: string; campusName?: string; submitterEmail?: string;
  storagePath: string; originalName: string; caption?: string; editedAt?: string; sizeBytes: number;
};

const SUBMITTED = ["submitted", "under_review", "under_decision", "approved", "rejected", "denied"];

function statusLabel(status: string): string {
  const key = status.toLowerCase();
  if (key === "submitted") return "Turned in";
  if (key === "denied") return "Rejected";
  if (key === "under_review") return "Under review";
  if (key === "under_decision") return "Decision making";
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

export const TaskReviewPage: React.FC = () => {
  const { id = "" } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { user, pushToast } = useAuth();
  const [task, setTask] = useState<any>(null);
  const [assignments, setAssignments] = useState<Assignment[]>([]);
  const [files, setFiles] = useState<FileRow[]>([]);
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);

  const autoStarted = useRef<string>("");
  const submitted = assignments.filter((a) => SUBMITTED.includes(String(a.status).toLowerCase()));
  const ordered = [
    ...submitted,
    ...assignments.filter((a) => !SUBMITTED.includes(String(a.status).toLowerCase())),
  ];
  const selected = searchParams.get("unit") ?? ordered[0]?.unitId ?? null;
  const setSelected = (unitId: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (unitId) next.set("unit", unitId);
    else next.delete("unit");
    setSearchParams(next, { replace: true });
  };
  const current = assignments.find((a) => a.unitId === selected) ?? ordered[0] ?? null;
  const currentStatus = String(current?.status ?? "").toLowerCase();

  const load = useCallback(async () => {
    const [d, f] = await Promise.all([
      fetch(`/api/tasks/${encodeURIComponent(id)}`, { cache: "no-store" }).then((r) => r.json()).catch(() => ({ ok: false })),
      fetch(`/api/tasks/${encodeURIComponent(id)}/files`, { cache: "no-store" }).then((r) => r.json()).catch(() => ({ ok: false })),
    ]);
    if (d.ok) {
      setTask(d.task ?? null);
      setAssignments(Array.isArray(d.assignments) ? d.assignments : []);
    }
    if (f.ok) setFiles(Array.isArray(f.files) ? f.files : []);
  }, [id]);

  useEffect(() => { void load(); }, [load]);
  useRealtimeSignals(user?.id ?? null, ["task"], () => { void load(); });

  const act = async (url: string, body: Record<string, unknown>, label: string) => {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || `Could not ${label}.`);
      pushToast(label, `${label} saved.`, "success");
      setNote("");
      await load();
    } catch (e) {
      pushToast("Failed", e instanceof Error ? e.message : `Could not ${label}.`, "error");
    } finally {
      setBusy(false);
    }
  };

  const decide = (unitId: string, verdict: string) => {
    if (verdict === "denied" && note.trim().length < 2) {
      pushToast("Reason needed", "Write why the submission is denied so the council can fix it.", "error");
      return;
    }
    void act(
      `/api/tasks/${encodeURIComponent(id)}/decide`,
      { unitId, verdict, note },
      verdict === "approved" ? "Approve" : "Deny",
    );
  };


  // Auto-advance: opening a turned-in submission marks it as "Under review"
  // so the tracker moves forward on page open (fetched/recorded server-side).
  useEffect(() => {
    if (!current) return;
    const st = currentStatus;
    const key = `${id}:${current.unitId}`;
    if (st === "submitted" && autoStarted.current !== key) {
      autoStarted.current = key;
      void (async () => {
        try {
          const res = await fetch(`/api/tasks/${encodeURIComponent(id)}/stage`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ unitId: current.unitId, stage: "under_review" }),
          });
          const data = await res.json().catch(() => ({}));
          if (res.ok && data.ok) await load();
        } catch {
          // Non-fatal: the reviewer can still click "Start review".
        }
      })();
    }
  }, [currentStatus, current?.unitId, id, load]);

  if (!task) return <div className="p-10 text-center text-[12px] text-[#7D8EA1]">Loading submissions...</div>;

  const closed = Boolean(task.closed);

  return (
    <div className="max-w-[860px] mx-auto flex flex-col gap-5 pb-12">
      <Link to="/app/submissions" className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#4A6580]">
        <ArrowLeft className="w-4 h-4" /> Back to Submissions
      </Link>
      <section className="bg-white rounded-[16px] hairline-border p-6 space-y-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#A8822F]">Submissions</p>
        <h1 className="font-serif-title text-[24px] font-semibold text-[#0D2135]">{task.title}</h1>
        <p className="text-[13px] text-[#4A6580] whitespace-pre-wrap">{task.details || "No further instructions."}</p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {closed ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[8px] bg-[#F4F2EA] text-[11px] font-semibold text-[#4A6580]">
              <Lock className="w-3.5 h-3.5" /> Closed {when(task.closedAt)}
            </span>
          ) : confirmClose ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-[#A64545]">
                Close this post? It will take no more files or turn-ins.
              </span>
              <button
                type="button"
                disabled={busy}
                onClick={() => { setConfirmClose(false); void act(`/api/tasks/${encodeURIComponent(id)}/close`, {}, "Close post"); }}
                className="px-3 py-1.5 rounded-[8px] bg-[#A64545] text-[11px] font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                Yes, close
              </button>
              <button
                type="button"
                onClick={() => setConfirmClose(false)}
                className="px-3 py-1.5 rounded-[8px] bg-white hairline-border text-[11px] font-semibold text-[#4A6580] cursor-pointer"
              >
                Cancel
              </button>
            </span>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmClose(true)}
              className="px-3 py-1.5 rounded-[8px] bg-[#FBEAEA] text-[11px] font-semibold text-[#A64545] cursor-pointer disabled:opacity-60"
            >
              Close post
            </button>
          )}
          <span className="text-[11px] text-[#7D8EA1]">
            {closed ? "No longer accepting submissions." : "Closing stops new files and turn-ins."}
          </span>
        </div>
      </section>

      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <h2 className="px-5 py-3 text-[13px] font-semibold text-[#0D2135]">LSG councils</h2>
        <div className="divide-y divide-[rgba(22,50,79,0.08)]">
          {assignments.map((a) => {
            const submitted = SUBMITTED.includes(a.status.toLowerCase());
            return (
              <button
                key={a.unitId}
                type="button"
                onClick={() => {
                  setSelected(selected === a.unitId ? null : a.unitId);
                  setNote("");
                }}
                className="w-full flex items-center justify-between gap-3 px-5 py-3 text-left hover:bg-[#FAFAF7] cursor-pointer"
              >
                <span className="text-[12px] font-medium text-[#0D2135]">{a.unitName}</span>
                <span className={`text-[11px] font-semibold ${submitted ? "text-[#4F7A5A]" : "text-[#A64545]"}`}>
                  {submitted ? statusLabel(a.status) : "Not submitted"}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {current && (
        <section className="bg-white rounded-[16px] hairline-border p-5 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[13px] font-semibold text-[#0D2135]">{current.unitName} submission</h2>
            <span className="text-[11px] font-semibold text-[#4A6580]">{statusLabel(current.status)}</span>
          </div>
          {current.submittedAt && (
            <p className="text-[11px] text-[#7D8EA1]">Turned in {when(current.submittedAt)}</p>
          )}

          <div className="rounded-[12px] bg-[#FAFAF7] hairline-border p-4">
            <SubmissionTracker
              perspective="usg"
              data={{
                status: current.status,
                postedAt: task.createdAt ?? null,
                submittedAt: current.submittedAt ?? null,
                reviewStartedAt: current.reviewStartedAt ?? null,
                decisionStartedAt: current.decisionStartedAt ?? null,
                decisionAt: current.decisionAt ?? null,
                closed,
                closedAt: task.closedAt ?? null,
                note: current.decisionNote || current.note || null,
              }}
            />
          </div>

          {files.filter((f) => f.unitId === current.unitId).length === 0 ? (
            <p className="text-[12px] text-[#7D8EA1]">No files submitted yet.</p>
          ) : files.filter((f) => f.unitId === current.unitId).map((f) => (
            <div key={f.storagePath} className="rounded-[10px] bg-[#FAFAF7] hairline-border px-3 py-2">
              <div className="flex items-center justify-between gap-3">
                <button type="button" onClick={() => setPreview({ id: f.storagePath, name: f.originalName })} className="text-[12px] font-medium text-[#0D2135] hover:underline cursor-pointer">
                  {f.originalName}
                </button>
                {f.editedAt && <span className="text-[10px] font-semibold text-[#A8822F]">Edited</span>}
              </div>
              {f.caption && <p className="text-[11px] text-[#A8822F] mt-1">Private: {f.caption}</p>}
              <p className="text-[10px] text-[#7D8EA1] mt-1">{f.submitterEmail} Â· {f.campusName}</p>
            </div>
          ))}

          {currentStatus === "submitted" && (
            <div className="pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => act(`/api/tasks/${encodeURIComponent(id)}/stage`, { unitId: current.unitId, stage: "under_review" }, "Review")}
                className="px-3 py-1.5 rounded-[8px] bg-[#16324F] text-[11px] font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                Start review
              </button>
              <p className="text-[11px] text-[#7D8EA1] mt-1.5">
                Moves this council to <strong>Under review</strong> for both sides.
              </p>
            </div>
          )}

          {currentStatus === "under_review" && (
            <div className="pt-1">
              <button
                type="button"
                disabled={busy}
                onClick={() => act(`/api/tasks/${encodeURIComponent(id)}/stage`, { unitId: current.unitId, stage: "under_decision" }, "Decision step")}
                className="px-3 py-1.5 rounded-[8px] bg-[#16324F] text-[11px] font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                Decision making
              </button>
              <p className="text-[11px] text-[#7D8EA1] mt-1.5">
                Moves this council to <strong>Under decision</strong> for both sides.
              </p>
            </div>
          )}

          {currentStatus === "under_decision" && (
            <div className="space-y-2 pt-1">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Reason (required for deny)"
                className="w-full px-3 py-1.5 rounded-[8px] bg-[#FAFAF7] hairline-border text-[11px]"
              />
              <div className="flex items-center gap-2">
                <button type="button" disabled={busy} onClick={() => decide(current.unitId, "approved")} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[8px] bg-[#EAF2EC] text-[11px] font-semibold text-[#4F7A5A] cursor-pointer disabled:opacity-60"><Check className="w-3 h-3" /> Approve</button>
                <button type="button" disabled={busy} onClick={() => decide(current.unitId, "denied")} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[8px] bg-[#FBEAEA] text-[11px] font-semibold text-[#A64545] cursor-pointer disabled:opacity-60"><X className="w-3 h-3" /> Deny</button>
              </div>
            </div>
          )}

          {(currentStatus === "approved" || currentStatus === "denied" || currentStatus === "rejected") && (
            <div className={`rounded-[10px] hairline-border px-3 py-2.5 ${currentStatus === "approved" ? "bg-[#EAF2EC]" : "bg-[#FBEAEA]"}`}>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#4A6580]">
                {currentStatus === "approved" ? "Approved" : "Rejected"} {when(current.decisionAt)}
              </p>
              {(current.decisionNote || current.note) && (
                <p className="text-[12px] text-[#0D2135] whitespace-pre-wrap mt-0.5">
                  {current.decisionNote || current.note}
                </p>
              )}
            </div>
          )}

          {(currentStatus === "draft" || currentStatus === "pending" || currentStatus === "returned") && (
            <p className="text-[12px] text-[#7D8EA1]">This council has not turned in anything yet.</p>
          )}
        </section>
      )}
      <TaskComments taskId={id} />
      <DocumentPreviewModal doc={preview} onClose={() => setPreview(null)} />
    </div>
  );
};
