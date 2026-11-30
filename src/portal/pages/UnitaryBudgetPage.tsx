import React, { useEffect, useEffectEvent, useState } from "react";
import { RefreshCw } from "lucide-react";
import { useAuth } from "../PortalContext";
import { SummaryStrip } from "../components/ui/SummaryStrip";
import { StatusPill, type PillVariant } from "../components/ui/StatusPill";

type Period = {
  id: string;
  label: string;
  startsOn: string;
  endsOn: string;
  status: string;
  totalAmount?: number;
  allocatedTotal?: number;
  spentTotal?: number;
};

type UnitRow = {
  unitId?: string;
  unitName?: string;
  allocated?: number;
  requested?: number;
  approved?: number;
  spent?: number;
  committed?: number;
  remainingAllocation?: number;
};

type BudgetRow = {
  id: string;
  title: string;
  status: string;
  requestedTotal: number;
  approvedTotal?: number | null;
  unitName?: string;
  periodLabel?: string;
  decisionRemark?: string | null;
  createdAt?: string;
};

type Summary = {
  totalAmount: number;
  allocatedTotal: number;
  committedTotal: number;
  spentTotal: number;
  remaining: number;
  requestCount: number;
  pendingCount: number;
  approvedCount: number;
};

type BudgetOverview = {
  ok: boolean;
  periods: Period[];
  period: Period | null;
  units: UnitRow[];
  budgets: BudgetRow[];
  summary: Summary;
};

type DecisionDraft = { amount: string; remark: string };

function php(value: number | null | undefined): string {
  return `₱${Number(value ?? 0).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;
}

function pill(status: string): PillVariant {
  if (status === "approved") return "Approved";
  if (status === "rejected" || status === "declined") return "Rejected";
  if (status === "returned") return "Revision Requested";
  if (status === "draft") return "Draft";
  if (status === "submitted" || status === "under_review") return "In Review";
  return "Received";
}

function isPending(status: string): boolean {
  return status === "submitted" || status === "under_review";
}

export const UnitaryBudgetPage: React.FC = () => {
  const { pushToast, triggerRefresh } = useAuth();
  const [data, setData] = useState<BudgetOverview | null>(null);
  const [periodId, setPeriodId] = useState("");
  const [drafts, setDrafts] = useState<Record<string, DecisionDraft>>({});
  const [busyId, setBusyId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useEffectEvent(async (nextPeriodId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const query = nextPeriodId ? `?periodId=${encodeURIComponent(nextPeriodId)}` : "";
      const res = await fetch(`/api/budget/overview${query}`, { cache: "no-store" });
      const payload = (await res.json().catch(() => ({}))) as BudgetOverview & { message?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Unable to load the shared budget.");
      setData(payload);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the shared budget.");
    } finally {
      setLoading(false);
    }
  });

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(id: string, decision: "approved" | "returned") {
    const draft = drafts[id] ?? { amount: "", remark: "" };
    if (decision === "returned" && draft.remark.trim().length < 2) {
      pushToast("Remark required", "Add a short reason before returning the request.", "warning");
      return;
    }
    setBusyId(id);
    try {
      const res = await fetch(`/api/budget/requests/${encodeURIComponent(id)}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          approvedTotal: decision === "approved" ? Number(draft.amount) : undefined,
          remark: draft.remark.trim(),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Unable to save the decision.");
      pushToast(
        decision === "approved" ? "Request approved" : "Request returned",
        "The council ledger has been updated.",
        "success",
      );
      triggerRefresh();
      void load(periodId || undefined);
    } catch (cause) {
      pushToast("Could not save decision", cause instanceof Error ? cause.message : "Please try again.", "error");
    } finally {
      setBusyId("");
    }
  }

  if (loading && !data) {
    return (
      <div className="grid gap-4">
        <div className="h-28 animate-pulse rounded-[16px] bg-[var(--color-canvas-sunk)]" />
        <div className="h-64 animate-pulse rounded-[16px] bg-[var(--color-canvas-sunk)]" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-[16px] bg-white hairline-border p-6 text-center">
        <p className="text-[13px] text-[#A64545]">{error}</p>
        <button
          type="button"
          onClick={() => void load(periodId || undefined)}
          className="mt-3 rounded-[8px] bg-[var(--color-ink)] px-4 py-2 text-[12px] font-semibold text-white cursor-pointer"
        >
          Try again
        </button>
      </div>
    );
  }

  const summary = data?.summary;
  const unit = data?.units[0];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Unitary dashboard</p>
          <h1 className="font-serif-title mt-1 text-[28px] leading-[36px] font-semibold text-[var(--color-ink-deep)]">
            Shared budget
          </h1>
          <p className="mt-1 text-[13px] text-[var(--color-ink-soft)]">
            One pool and one council allocation — no local council list.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            triggerRefresh();
            void load(periodId || undefined);
            pushToast("Budget refreshed", "Shared figures are current.", "success");
          }}
          className="inline-flex h-11 items-center gap-2 self-start rounded-[8px] bg-white hairline-border px-3 text-[12px] font-semibold text-[var(--color-ink)] hover:bg-[var(--color-canvas-sunk)] cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </div>

      {data && data.periods.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {data.periods.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setPeriodId(item.id);
                void load(item.id);
              }}
              aria-pressed={data.period?.id === item.id}
              className={`rounded-full px-3 py-1.5 text-[11px] font-semibold cursor-pointer transition-colors ${
                data.period?.id === item.id
                  ? "bg-[var(--color-ink)] text-white"
                  : "bg-white hairline-border text-[var(--color-ink-soft)] hover:bg-[var(--color-canvas-sunk)]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      {summary ? (
        <div data-tour="budget-pool">
          <SummaryStrip
            items={[
              { label: "Pool", value: php(summary.totalAmount), sublabel: "Shared by the council", accent: "default" },
              { label: "Allocated", value: php(summary.allocatedTotal), sublabel: `${summary.requestCount} requests`, accent: "default" },
              { label: "Committed", value: php(summary.committedTotal), sublabel: "Approved but not spent", accent: "default" },
              { label: "Spent", value: php(summary.spentTotal), sublabel: `${summary.approvedCount} approved`, accent: "default" },
              { label: "Remaining", value: php(summary.remaining), sublabel: "Unallocated pool", accent: "default" },
            ]}
            caption={`Period · ${data?.period?.label ?? "No active period"}`}
          />
        </div>
      ) : null}

      <section className="rounded-[16px] bg-white hairline-border p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[13px] font-semibold text-[var(--color-ink-deep)]">Council allocation</p>
            <p className="mt-0.5 text-[11px] text-[var(--color-ink-soft)]">
              Assigned to the student council officers, not to local councils.
            </p>
          </div>
          <div className="text-right">
            <p className="text-[18px] font-semibold text-[var(--color-ink-deep)]">
              {php(unit?.allocated ?? summary?.allocatedTotal ?? 0)}
            </p>
            <p className="text-[11px] text-[var(--color-ink-soft)]">
              {php(unit?.remainingAllocation ?? 0)} available
            </p>
          </div>
        </div>
      </section>

      <section data-tour="budget-requests" className="rounded-[16px] bg-white hairline-border overflow-hidden">
        <div className="border-b border-[rgba(22,50,79,0.08)] px-5 py-4">
          <h2 className="text-[15px] font-semibold text-[var(--color-ink-deep)]">Shared requests</h2>
          <p className="mt-0.5 text-[11px] text-[var(--color-ink-soft)]">
            Decide inside the same council tier. There is no university-to-local handoff.
          </p>
        </div>
        <div className="divide-y divide-[rgba(22,50,79,0.08)]">
          {(data?.budgets ?? []).length === 0 ? (
            <p className="px-5 py-8 text-center text-[12px] text-[var(--color-ink-muted)]">
              No requests for this period yet.
            </p>
          ) : (
            (data?.budgets ?? []).map((request) => {
              const draft = drafts[request.id] ?? {
                amount: String(request.requestedTotal ?? 0),
                remark: "",
              };
              const pending = isPending(request.status);
              return (
                <div key={request.id} className="px-5 py-4">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <p className="text-[12px] font-semibold text-[var(--color-ink-deep)]">{request.title}</p>
                      <p className="mt-0.5 text-[11px] text-[var(--color-ink-soft)]">
                        {request.unitName || "Student Council"} · {php(request.requestedTotal)}
                        {request.periodLabel ? ` · ${request.periodLabel}` : ""}
                      </p>
                      {request.decisionRemark ? (
                        <p className="mt-1 text-[11px] italic text-[var(--color-ink-soft)]">
                          “{request.decisionRemark}”
                        </p>
                      ) : null}
                    </div>
                    <StatusPill status={pill(request.status)} />
                  </div>
                  {pending ? (
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        aria-label={`Approved amount for ${request.title}`}
                        value={draft.amount}
                        onChange={(event) =>
                          setDrafts((current) => ({
                            ...current,
                            [request.id]: { ...draft, amount: event.target.value },
                          }))
                        }
                        className="h-11 w-full rounded-[8px] hairline-border px-3 text-[12px] sm:w-40"
                      />
                      <input
                        type="text"
                        placeholder="Remark (required to return)"
                        aria-label={`Remark for ${request.title}`}
                        value={draft.remark}
                        onChange={(event) =>
                          setDrafts((current) => ({
                            ...current,
                            [request.id]: { ...draft, remark: event.target.value },
                          }))
                        }
                        className="h-11 min-w-0 flex-1 rounded-[8px] hairline-border px-3 text-[12px]"
                      />
                      <button
                        type="button"
                        disabled={busyId === request.id}
                        onClick={() => void decide(request.id, "approved")}
                        className="h-11 rounded-[8px] bg-[#4F7A5A] px-3 text-[11px] font-semibold text-white cursor-pointer disabled:opacity-50"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={busyId === request.id}
                        onClick={() => void decide(request.id, "returned")}
                        className="h-11 rounded-[8px] bg-white hairline-border px-3 text-[11px] font-semibold text-[#A64545] cursor-pointer disabled:opacity-50"
                      >
                        Return
                      </button>
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
};
