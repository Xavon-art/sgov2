"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { normalizeStatus } from "@/lib/status";
import type { ReviewQueueItem } from "@/lib/tasks";
import { reviewTaskId, reviewUnitId } from "@/lib/tasks";

export function UsgReviewQueueClient() {
  const [items, setItems] = useState<ReviewQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [unitId, setUnitId] = useState("");
  const [overdue, setOverdue] = useState(false);
  const [late, setLate] = useState(false);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (unitId) params.set("unitId", unitId);
      if (overdue) params.set("overdue", "true");
      if (late) params.set("late", "true");
      const res = await fetch(`/api/usg/review-queue?${params.toString()}`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "load");
      setItems(data.items ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load review queue.");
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
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col gap-6 px-5 py-8 sm:px-8">
      <h1 className="text-xl font-semibold text-ink-deep">Review queue</h1>

      <div className="grid gap-3 rounded-2xl border border-line bg-paper/70 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="h-11 rounded-xl border border-line bg-paper/70 px-3 text-sm">
          <option value="">All statuses</option>
          <option value="under_review">Under review</option>
          <option value="returned">Returned</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
        </select>
        <TextField id="unitId" label="Unit ID" value={unitId} onChange={(e) => setUnitId(e.target.value)} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} /> Overdue
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={late} onChange={(e) => setLate(e.target.checked)} /> Late
        </label>
        <div className="sm:col-span-2 lg:col-span-4">
          <Button variant="primary" size="md" onClick={() => void load()}>
            Apply filters
          </Button>
        </div>
      </div>

      {error ? <p className="text-sm text-[#a5442c]">{error}</p> : null}
      {loading ? <p className="text-sm text-muted">Loading…</p> : null}

      <ul className="flex flex-col gap-2">
        {items.map((r) => {
          const taskId = reviewTaskId(r);
          const unitId = reviewUnitId(r);
          return (
            <li key={`${taskId}-${unitId}`} className="rounded-2xl border border-line bg-paper/70 p-4">
              <div className="flex items-center justify-between gap-3">
                <Link href={`/usg/review/${taskId}?unit=${unitId}`} className="font-semibold text-ink-deep hover:underline">
                  {r.title}
                </Link>
                <StatusBadge status={normalizeStatus(r.status)} late={Boolean(r.late)} />
              </div>
              <p className="mt-1 text-xs text-muted">
                Unit: {r.unitName ?? r.unit_name ?? unitId} · submitted {r.submittedAt ?? r.submitted_at ?? "—"}
              </p>
            </li>
          );
        })}
        {!loading && items.length === 0 ? (
          <li className="rounded-2xl border border-line bg-paper/60 p-8 text-center text-sm text-muted">
            No submissions in queue.
          </li>
        ) : null}
      </ul>
    </main>
  );
}
