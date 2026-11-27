"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { normalizeStatus } from "@/lib/status";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/Field";
import type { TaskListItem } from "@/lib/tasks";
import { taskIdOf } from "@/lib/tasks";

export function LsgTaskListClient() {
  const [tasks, setTasks] = useState<TaskListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [dueFrom, setDueFrom] = useState("");
  const [dueTo, setDueTo] = useState("");
  const [overdue, setOverdue] = useState(false);
  const [search, setSearch] = useState("");

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (dueFrom) params.set("dueFrom", dueFrom);
      if (dueTo) params.set("dueTo", dueTo);
      if (overdue) params.set("overdue", "true");
      if (search) params.set("search", search);
      const res = await fetch(`/api/tasks?${params.toString()}`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.message || "load");
      setTasks(data.tasks ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load tasks.");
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
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-ink-deep">My tasks</h1>
        <Button variant="ghost" size="sm" onClick={() => void load()}>
          Refresh
        </Button>
      </div>

      <div className="grid gap-3 rounded-2xl border border-line bg-paper/70 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="h-11 rounded-xl border border-line bg-paper/70 px-3 text-sm"
        >
          <option value="">All statuses</option>
          <option value="pending">Pending</option>
          <option value="draft">Draft</option>
          <option value="under_review">Under review</option>
          <option value="returned">Returned</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="overdue">Overdue</option>
        </select>
        <input
          type="date"
          value={dueFrom}
          onChange={(e) => setDueFrom(e.target.value)}
          className="h-11 rounded-xl border border-line bg-paper/70 px-3 text-sm"
          placeholder="Due from"
        />
        <input
          type="date"
          value={dueTo}
          onChange={(e) => setDueTo(e.target.value)}
          className="h-11 rounded-xl border border-line bg-paper/70 px-3 text-sm"
          placeholder="Due to"
        />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={overdue} onChange={(e) => setOverdue(e.target.checked)} />
          Overdue only
        </label>
        <div className="sm:col-span-2 lg:col-span-4">
          <TextField id="search" label="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="sm:col-span-2 lg:col-span-4">
          <Button variant="primary" size="md" onClick={() => void load()}>
            Apply filters
          </Button>
        </div>
      </div>

      {error ? <p className="text-sm text-[#a5442c]">{error}</p> : null}
      {loading ? <p className="text-sm text-muted">Loading…</p> : null}

      <ul className="flex flex-col gap-2">
        {tasks.map((t) => {
          const id = taskIdOf(t);
          return (
            <li key={id} className="rounded-2xl border border-line bg-paper/70 p-4">
              <div className="flex items-center justify-between gap-3">
                <Link href={`/lsg/tasks/${id}`} className="font-semibold text-ink-deep hover:underline">
                  {t.title}
                </Link>
                <StatusBadge status={normalizeStatus(t.status)} late={Boolean(t.late)} />
              </div>
              <p className="mt-1 text-sm text-body">{t.details}</p>
              <p className="mt-1 text-xs text-muted">
                Due: {t.dueDate ?? "—"} · {t.answeredCount ?? 0}/{t.requirementCount ?? 0} answered
              </p>
            </li>
          );
        })}
        {!loading && tasks.length === 0 ? (
          <li className="rounded-2xl border border-line bg-paper/60 p-8 text-center text-sm text-muted">
            No tasks found.
          </li>
        ) : null}
      </ul>
    </main>
  );
}
