"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { normalizeStatus } from "@/lib/status";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import type { TaskDetail, TaskRequirement } from "@/lib/tasks";
import { MAX_FILE_BYTES } from "@/lib/documents";
import { uploadFile, discardUpload } from "@/lib/upload-client";

export function LsgTaskDetailClient({ taskId, unitId }: { taskId: string; unitId: string | null }) {
  const router = useRouter();
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [selectedFiles, setSelectedFiles] = useState<Record<string, File | null>>({});

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/tasks/${taskId}`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "load");
      setDetail(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load task.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    (async () => {
      if (!active) return;
      await load();
    })();
    return () => {
      active = false;
    };
  }, [taskId]); // eslint-disable-line react-hooks/exhaustive-deps

  const task = detail?.task;
  const assignments = detail?.assignments ?? [];
  const myAssignment = assignments.find((a) => a.mine) ?? assignments[0];
  const status = (myAssignment?.status ?? "pending") as string;
  const openedByUsg = detail?.openedByUsgAt ?? task?.openedByUsgAt ?? myAssignment?.openedByUsgAt;
  const underReview = status === "under_review";
  const returned = status === "returned";
  const closed = Boolean(task?.closed || task?.closedAt);

  function validateFile(file: File, req: TaskRequirement): string | null {
    if (file.size > MAX_FILE_BYTES) return "File is too large (max 10 MB).";
    const accepted = req.acceptedTypes ?? [];
    if (accepted.length > 0) {
      const ext = (file.name.split(".").pop() ?? "").toLowerCase();
      const ok = accepted.map((t) => t.toLowerCase().replace(/^\./, "")).includes(ext);
      if (!ok) return "That file type is not accepted.";
    }
    return null;
  }

  async function saveAnswer(req: TaskRequirement) {
    if (!unitId) return;
    const ans = req.myAnswer;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/tasks/${taskId}/requirements/${req.id}/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          unitId,
          linkUrl: answers[req.id] ?? ans?.linkUrl ?? null,
          storagePath: ans?.storagePath ?? null,
          originalName: ans?.originalName ?? null,
          mimeType: ans?.mimeType ?? null,
          sizeBytes: ans?.sizeBytes ?? null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "save");
      await load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not save answer.");
    } finally {
      setBusy(false);
    }
  }

  async function attachFile(req: TaskRequirement) {
    if (!unitId) return;
    const file = selectedFiles[req.id];
    if (!file) return;
    const vErr = validateFile(file, req);
    if (vErr) {
      setMessage(vErr);
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const up = await uploadFile(file, {
        target: "task_requirement",
        taskId,
        requirementId: req.id,
        nonce: crypto.randomUUID(),
        version: 1,
      });
      if (!up.ok || !up.storagePath) throw new Error(up.reason || "upload_failed");
      const res = await fetch(`/api/tasks/${taskId}/requirements/${req.id}/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          unitId,
          linkUrl: null,
          storagePath: up.storagePath,
          originalName: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "save");
      setSelectedFiles((prev) => ({ ...prev, [req.id]: null }));
      await load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not attach file.");
    } finally {
      setBusy(false);
    }
  }

  async function removeFile(req: TaskRequirement) {
    if (!unitId) return;
    const ans = req.myAnswer;
    const sp = ans?.storagePath;
    setBusy(true);
    setMessage("");
    try {
      if (sp) await discardUpload(sp);
      const res = await fetch(`/api/tasks/${taskId}/requirements/${req.id}/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          unitId,
          linkUrl: answers[req.id] ?? ans?.linkUrl ?? null,
          storagePath: null,
          originalName: null,
          mimeType: null,
          sizeBytes: null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "save");
      await load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not remove file.");
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!unitId) return;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/tasks/${taskId}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unitId }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "submit");
      setSubmitOpen(false);
      await load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not submit.");
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    if (!unitId) return;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/tasks/${taskId}/withdraw`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unitId, reason: "Withdrawn by LSG" }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "withdraw");
      await load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not withdraw.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <main className="p-8 text-muted">Loading…</main>;
  if (error) return <main className="p-8 text-[#a5442c]">{error}</main>;
  if (!task) return <main className="p-8 text-muted">Task not found.</main>;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col gap-6 px-5 py-8 sm:px-8">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-ink-deep">{task.title}</h1>
        <StatusBadge status={normalizeStatus(status)} late={Boolean(myAssignment?.late)} />
      </div>
      <p className="text-sm text-body">{task.details}</p>
      <p className="text-xs text-muted">Due: {task.dueDate ?? "—"}</p>

      {returned ? (
        <div className="rounded-2xl border border-[#a3702a]/35 bg-[#a3702a]/[0.08] p-4 text-sm text-[#8a5f22]">
          Returned: {myAssignment?.note}
        </div>
      ) : null}
      {underReview ? (
        <div className="rounded-2xl border border-brass/40 bg-brass-soft/30 p-4 text-sm">
          Under review by USG. Answers are read-only.
        </div>
      ) : null}

      <div className="flex flex-col gap-4">
        {(detail?.requirements ?? []).map((req) => {
          const ans = req.myAnswer;
          const accepted = req.acceptedTypes ?? [];
          return (
            <div key={req.id} className="rounded-2xl border border-line bg-paper/70 p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="font-semibold text-ink-deep">{req.label}</p>
                {ans?.reviewStatus ? <StatusBadge status={normalizeStatus(ans.reviewStatus)} /> : null}
              </div>
              {req.instructions ? <p className="mt-1 text-sm text-body">{req.instructions}</p> : null}
              {ans?.reviewNote ? <p className="mt-1 text-xs text-muted">Remark: {ans.reviewNote}</p> : null}
              {ans?.storagePath || ans?.originalName ? (
                <div className="mt-2 flex items-center gap-2">
                  <span className="rounded-full border border-line bg-paper px-2 py-0.5 text-xs text-body">
                    {ans.originalName ?? "file"}
                  </span>
                  {!underReview && !closed ? (
                    <button
                      type="button"
                      className="text-xs text-[#a5442c] underline"
                      disabled={busy}
                      onClick={() => void removeFile(req)}
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
              ) : null}
              {!underReview && !closed ? (
                <div className="mt-3 flex flex-col gap-2">
                  <TextField
                    id={`link-${req.id}`}
                    label="Link URL"
                    value={answers[req.id] ?? ans?.linkUrl ?? ""}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [req.id]: e.target.value }))}
                  />
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                      type="file"
                      accept={accepted.map((t) => `.${t.replace(/^\./, "")}`).join(",")}
                      onChange={(e) => setSelectedFiles((prev) => ({ ...prev, [req.id]: e.target.files?.[0] ?? null }))}
                    />
                    <Button
                      variant="primary"
                      size="md"
                      disabled={busy || !selectedFiles[req.id]}
                      onClick={() => void attachFile(req)}
                    >
                      Attach file
                    </Button>
                    <Button variant="primary" size="md" disabled={busy} onClick={() => void saveAnswer(req)}>
                      Save answer
                    </Button>
                  </div>
                  {accepted.length > 0 ? (
                    <p className="text-xs text-muted">Accepted: {accepted.join(", ")} · max 10 MB</p>
                  ) : (
                    <p className="text-xs text-muted">Max 10 MB</p>
                  )}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      {message ? <p className="text-sm text-[#a5442c]">{message}</p> : null}

      <div className="flex flex-wrap gap-2">
        {!underReview && !closed ? (
          <Button variant="primary" size="md" disabled={busy} onClick={() => setSubmitOpen(true)}>
            Submit for review
          </Button>
        ) : null}
        {underReview && !openedByUsg ? (
          <Button variant="outline" size="md" disabled={busy} onClick={() => void withdraw()}>
            Withdraw submission
          </Button>
        ) : null}
        <Button variant="ghost" size="md" onClick={() => router.push("/lsg/tasks")}>
          Back
        </Button>
      </div>

      <ConfirmDialog
        open={submitOpen}
        title="Submit for review?"
        description="Your answers will be sent to USG for review."
        busy={busy}
        onConfirm={() => void submit()}
        onCancel={() => setSubmitOpen(false)}
      />
    </main>
  );
}
