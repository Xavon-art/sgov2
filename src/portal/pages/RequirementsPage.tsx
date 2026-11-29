import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ClipboardList, Plus } from "lucide-react";
import { useAuth, useScope } from "../PortalContext";
import { SubmissionTrackerCompact } from "../components/SubmissionTracker";
import { useRealtimeSignals } from "@/lib/realtime";

type Row = Record<string, any>;

function statusLabel(status: unknown): string {
  const key = String(status ?? "pending").toLowerCase();
  if (key === "submitted") return "turned in";
  return key.replace(/_/g, " ");
}

function postedLabel(value: unknown): string {
  if (!value) return "—";
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-PH", { month: "short", day: "numeric" });
}

export const RequirementsPage = () => {
  const { isUsg } = useScope();
  const { user } = useAuth();
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/tasks", { cache: "no-store" });
      const data = await res.json();
      setRows(Array.isArray(data.tasks) ? data.tasks : []);
    } catch {
      /* keep current */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);
  useRealtimeSignals(user?.id ?? null, ["task"], () => { void load(); });
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">Requirements</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">
            {isUsg ? "Monitor approval decisions and review durations." : "Track the status of your submissions."}
          </p>
        </div>
        {isUsg && (
          <Link to="/app/requirements/new" className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#E7D3A1] text-[#0D2135] text-[13px] font-semibold self-start sm:self-auto">
            <Plus className="w-4 h-4" /> New requirement
          </Link>
        )}
      </div>
      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-[12px] text-[#7D8EA1]">Loading…</div>
        ) : rows.length === 0 ? (
          <div className="p-10 flex flex-col items-center gap-2 text-center">
            <ClipboardList className="w-7 h-7 text-[#7D8EA1]" />
            <p className="text-[13px] text-[#7D8EA1]">No requirements yet.</p>
          </div>
        ) : (
          <div className="divide-y divide-[rgba(22,50,79,0.08)]">
            {rows.map((row) => {
              const id = String(row.id ?? row.task_id ?? "");
              const assignments = Array.isArray(row.assignments) ? row.assignments : [];
              return (
                <Link key={id} to={isUsg ? `/app/submissions?post=${encodeURIComponent(id)}` : `/app/submissions/${id}`} className="block px-5 py-3.5 hover:bg-[#FAFAF7]">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-[13px] font-medium text-[#0D2135]">{String(row.title ?? "Requirement")}</p>
                    <span className="px-2 py-0.5 rounded-full bg-[#F4F2EA] text-[11px] font-semibold text-[#16324F]">
                      {assignments.length > 0
                        ? `${Number(row.doneUnits ?? 0)}/${Number(row.totalUnits ?? assignments.length)} submitted`
                        : statusLabel(row.status ?? row.mineStatus)}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1.5 text-[11px] text-[#7D8EA1]">
                    <span>Due {String(row.dueDate ?? row.due_date ?? "No deadline")}</span>
                    <span>Posted {postedLabel(row.createdAt ?? row.created_at)}</span>
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {(assignments.length > 0
                      ? assignments
                      : [{
                          unitId: "mine",
                          unitName: "",
                          status: row.status ?? row.mineStatus,
                          submittedAt: row.submitted_at,
                          reviewStartedAt: row.review_started_at,
                          decisionStartedAt: row.decision_started_at,
                          decisionAt: row.decision_at,
                        }]
                    ).map((a: any) => (
                      <div key={a.unitId} className="flex flex-wrap items-center gap-2">
                        {a.unitName && (
                          <span className="text-[11px] font-medium text-[#4A6580]">{a.unitName}</span>
                        )}
                        <SubmissionTrackerCompact
                          perspective={isUsg ? "usg" : "lsg"}
                          data={{
                            status: a.status,
                            postedAt: row.createdAt ?? row.created_at ?? null,
                            submittedAt: a.submittedAt ?? null,
                            reviewStartedAt: a.reviewStartedAt ?? null,
                            decisionStartedAt: a.decisionStartedAt ?? null,
                            decisionAt: a.decisionAt ?? null,
                            closed: Boolean(row.closed),
                            closedAt: row.closedAt ?? null,
                            note: a.decisionNote || a.note || null,
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
