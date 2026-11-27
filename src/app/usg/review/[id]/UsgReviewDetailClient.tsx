"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/Button";
import { TextField, TextArea } from "@/components/ui/Field";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { normalizeStatus } from "@/lib/status";

import type { TaskDetail, TaskRequirement } from "@/lib/tasks";

export function UsgReviewDetailClient({ taskId, unitId }: { taskId: string; unitId: string | null }) {
  const router = useRouter();
  const [detail, setDetail] = useState<TaskDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [remark, setRemark] = useState("");
  const [remarkFor, setRemarkFor] = useState<string | null>(null);
  const [pendingVerdict, setPendingVerdict] = useState<{ reqId: string; verdict: string } | null>(null);
  const [overallRemark, setOverallRemark] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/tasks/${taskId}`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "load");
      setDetail(data);
      if (unitId) {
        await fetch(`/api/tasks/${taskId}/open`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ unitId }),
        }).catch(() => {});
      }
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

  async function submitVerdict(reqId: string, verdict: string, note: string) {
    if (!unitId) return;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/tasks/${taskId}/requirements/${reqId}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unitId, verdict, note }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "review");
      setPendingVerdict(null);
      setRemarkFor(null);
      setRemark("");
      await load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not review.");
    } finally {
      setBusy(false);
    }
  }

  async function sendDecision() {
    if (!unitId) return;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(`/api/tasks/${taskId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unitId, overallRemark }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "decision");
      router.push("/usg/review");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Could not send decision.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <main className="p-8 text-muted">Loading…</main>;
  if (error) return <main className="p-8 text-[#a5442c]">{error}</main>;
  if (!detail?.task) return <main className="p-8 text-muted">Task not found.</main>;

  const task = detail.task;
  const reqs = detail.requirements ?? [];

  function verdictFor(req: TaskRequirement) {
    return (req.verdicts ?? []).find((v) => v.unitId === unitId);
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col gap-6 px-5 py-8 sm:px-8">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-ink-deep">{task.title}</h1>
        <Button variant="ghost" size="sm" onClick={() => router.push("/usg/review")}>
          Back
        </Button>
      </div>
      <p className="text-sm text-body">{task.details}</p>
      <p className="text-xs text-muted">Unit: {unitId}</p>

      {message ? <p className="text-sm text-[#a5442c]">{message}</p> : null}

      <div className="flex flex-col gap-4">
        {reqs.map((req) => {
          const v = verdictFor(req);
          return (
            <div key={req.id} className="rounded-2xl border border-line bg-paper/70 p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="font-semibold text-ink-deep">{req.label}</p>
                {v?.reviewStatus ? <StatusBadge status={normalizeStatus(v.reviewStatus)} /> : null}
              </div>
              {req.instructions ? <p className="mt-1 text-sm text-body">{req.instructions}</p> : null}
              {v?.reviewNote ? <p className="mt-1 text-xs text-muted">Remark: {v.reviewNote}</p> : null}
              {v?.linkUrl ? (
                <p className="mt-1 text-xs text-muted">
                  Answer: <a className="underline" href={v.linkUrl} target="_blank" rel="noreferrer">{v.linkUrl}</a>
                </p>
              ) : null}
              {v?.storagePath || v?.originalName ? (
                <p className="mt-1 text-xs text-muted">
                  File:{" "}
                  <a
                    className="underline"
                    href={`/api/tasks/${taskId}/requirements/${req.id}/file?unitId=${unitId}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {v?.originalName ?? "download"}
                  </a>
                </p>
              ) : null}

              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="primary" size="sm" disabled={busy} onClick={() => void submitVerdict(req.id, "approved", "")}>
                  Approve
                </Button>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => { setPendingVerdict({ reqId: req.id, verdict: "returned" }); setRemarkFor(req.id); }}>
                  Return
                </Button>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => { setPendingVerdict({ reqId: req.id, verdict: "rejected" }); setRemarkFor(req.id); }}>
                  Reject
                </Button>
              </div>

              {remarkFor === req.id ? (
                <div className="mt-3 flex flex-col gap-2">
                  <TextArea id={`remark-${req.id}`} label="Remark" value={remark} onChange={(e) => setRemark(e.target.value)} />
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      if (pendingVerdict) void submitVerdict(pendingVerdict.reqId, pendingVerdict.verdict, remark);
                    }}
                  >
                    Save remark
                  </Button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="sticky bottom-0 -mx-5 border-t border-line bg-paper/90 px-5 py-4 sm:-mx-8 sm:px-8">
        <div className="flex flex-col gap-2 sm:flex-row">
          <TextField id="overall" label="Overall remark" value={overallRemark} onChange={(e) => setOverallRemark(e.target.value)} />
          <Button variant="primary" size="md" disabled={busy} onClick={() => void sendDecision()}>
            Send decision
          </Button>
        </div>
      </div>
    </main>
  );
}
