import React, { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, Check, RotateCcw } from "lucide-react";
import { useAuth, useScope } from "../PortalContext";
import { uploadDocument } from "../upload";

type Req = {
  id: string;
  label: string;
  acceptedTypes: string[];
  required: boolean;
  myAnswer?: { storagePath?: string; originalName?: string; reviewStatus?: string; reviewNote?: string } | null;
  verdicts?: Array<{ unitId: string; unitName: string; reviewStatus: string; reviewNote: string; originalName?: string }>;
};
type Assign = { unitId: string; unitName: string; status: string; note?: string; mine?: boolean };
type Task = { id: string; title: string; details: string; dueDate: string | null; closed: boolean; overdue: boolean; daysLeft: number | null };

export const RequirementDetailPage = () => {
  const { id = "" } = useParams();
  const { pushToast } = useAuth();
  const { isUsg } = useScope();
  const [task, setTask] = useState<Task | null>(null);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [assignments, setAssignments] = useState<Assign[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(id)}`, { cache: "no-store" });
      const data = await res.json();
      if (data.ok) {
        setTask(data.task ?? null);
        setReqs(Array.isArray(data.requirements) ? data.requirements : []);
        setAssignments(Array.isArray(data.assignments) ? data.assignments : []);
      }
    } catch {
      /* keep */
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async () => {
    setBusy("submit");
    try {
      const res = await fetch(`/api/tasks/${id}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not submit.");
      pushToast("Submitted", "Sent to USG for review.", "success");
      await load();
    } catch (e) {
      pushToast("Failed", e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusy(null);
    }
  };

  const review = async (reqId: string, unitId: string, verdict: "approved" | "returned", note: string) => {
    setBusy(`${reqId}:${unitId}`);
    try {
      const res = await fetch(`/api/tasks/${id}/requirements/${reqId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unitId, verdict, note }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not save the review.");
      await load();
    } catch (e) {
      pushToast("Failed", e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusy(null);
    }
  };

  const decide = async (unitId: string, remark: string) => {
    setBusy(`decide:${unitId}`);
    try {
      const res = await fetch(`/api/tasks/${id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unitId, overallRemark: remark }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not save the decision.");
      pushToast("Decision saved", `Submission ${data.result ?? "updated"}.`, "success");
      await load();
    } catch (e) {
      pushToast("Failed", e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusy(null);
    }
  };

  const answer = async (reqId: string, file: File) => {
    setBusy(reqId);
    try {
      const d = await uploadDocument(file, id, `req_${reqId}`);
      const ans = await fetch(`/api/tasks/${id}/requirements/${reqId}/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ storagePath: d.storagePath, originalName: d.name, mimeType: d.mime, sizeBytes: d.size }),
      });
      const ad = await ans.json();
      if (!ans.ok || !ad.ok) throw new Error(ad.message || "Could not save answer.");
      pushToast("Attached", "Requirement answered.", "success");
      await load();
    } catch (e) {
      pushToast("Failed", e instanceof Error ? e.message : "Failed", "error");
    } finally {
      setBusy(null);
    }
  };


  if (loading) return <div className="p-10 text-center text-[12px] text-[#7D8EA1]">Loading…</div>;
  if (!task) return <div className="p-10 text-center text-[12px] text-[#7D8EA1]">Requirement not found.</div>;

  return (
    <div className="max-w-[760px] mx-auto flex flex-col gap-5 pb-10">
      <Link to="/app/requirements" className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#4A6580]">
        <ArrowLeft className="w-4 h-4" /> Back to Requirements
      </Link>
      <div>
        <h1 className="font-serif-title text-[26px] font-semibold text-[#0D2135]">{task.title}</h1>
        <p className="text-[12px] text-[#7D8EA1] mt-1">
          {task.dueDate ? `Due ${task.dueDate}` : "No deadline"}
          {task.overdue ? " · Overdue" : ""}
        </p>
      </div>
      {task.details && <p className="text-[13px] text-[#4A6580] whitespace-pre-wrap">{task.details}</p>}
      <section className="bg-white rounded-[16px] hairline-border p-5 space-y-3">
        <h2 className="text-[14px] font-semibold text-[#0D2135]">What to submit</h2>
        {reqs.length === 0 ? (
          <p className="text-[12px] text-[#7D8EA1]">No items configured.</p>
        ) : (
          reqs.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border">
              <div className="min-w-0">
                <p className="text-[12px] font-medium text-[#0D2135] truncate">{r.label}</p>
                <p className="text-[11px] text-[#7D8EA1]">
                  {r.myAnswer?.originalName
                    ? `${r.myAnswer.originalName} · ${r.myAnswer.reviewStatus ?? "pending"}`
                    : "Not attached yet"}
                </p>
              </div>
              {!isUsg && (
                <label className="px-3 py-1.5 rounded-[8px] bg-[#16324F] text-white text-[11px] font-semibold cursor-pointer">
                  {busy === r.id ? "Uploading…" : "Attach"}
                  <input type="file" className="hidden" disabled={busy === r.id}
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) void answer(r.id, f); e.target.value = ""; }} />
                </label>
              )}
            </div>
          ))
        )}
      </section>

      <section className="bg-white rounded-[16px] hairline-border p-5 space-y-2">
        <h2 className="text-[14px] font-semibold text-[#0D2135]">Councils</h2>
        {assignments.map((a) => (
          <div key={a.unitId} className="flex items-center justify-between px-3 py-2 rounded-[8px] bg-[#FAFAF7] text-[12px]">
            <span className="text-[#0D2135]">{a.unitName}</span>
            <span className="text-[11px] font-semibold text-[#4A6580] capitalize">{a.status.replace(/_/g, " ")}</span>
          </div>
        ))}
      </section>

      {!isUsg && (
        <button type="button" onClick={submit} disabled={busy === "submit"}
          className="self-end px-5 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold disabled:opacity-60">
          {busy === "submit" ? "Submitting…" : "Submit to USG"}
        </button>
      )}
    </div>
  );
};
