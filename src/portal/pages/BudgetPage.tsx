import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  CalendarClock,
  ClipboardCheck,
  Eye,
  FileText,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { StatusPill } from "../components/ui/StatusPill";
import { SummaryStrip } from "../components/ui/SummaryStrip";
import { DateSelects } from "../components/ui/DateSelects";
import { Reveal } from "../../components/fx/Reveal";
import { AllocatedFundsPanel } from "../components/budget/AllocatedFundsPanel";
import { LiquidationPanel } from "../components/budget/LiquidationPanel";
import { PoolFundsPanel } from "../components/budget/PoolFundsPanel";
import { BudgetTrackerCompact } from "../components/budget/BudgetTracker";
import {
  budgetIsOpen,
  budgetPill,
  formatDate,
  formatPhp,
} from "../components/budget/budgetUtils";

type Period = {
  id: string;
  label: string;
  startsOn: string;
  endsOn: string;
  status: string;
  isDefault?: boolean;
  totalAmount: number;
  allocatedTotal: number;
  committedTotal: number;
  spentTotal: number;
  requestCount: number;
  daysLeft: number;
};

type UnitRow = {
  unitId: string;
  unitName?: string;
  unitType?: string;
  campusName?: string;
  allocated: number;
  requested: number;
  approved: number;
  committed: number;
  spent: number;
  remainingAllocation: number;
  remainingApproved: number;
  requestCount?: number;
};

type BudgetRow = {
  id: string;
  unitId?: string;
  unitName?: string;
  unitType?: string;
  campusName?: string;
  periodLabel?: string;
  eventId?: string | null;
  eventTitle?: string | null;
  eventDate?: string | null;
  title: string;
  status: string;
  requestedTotal: number;
  approvedTotal?: number | null;
  spent?: number;
  decisionRemark?: string | null;
  createdAt: string;
};

type UpcomingEvent = {
  id: string;
  title: string;
  date?: string;
  eventDate?: string;
  venue?: string | null;
  honorStatus?: string;
  status?: string;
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

type Overview = {
  ok: boolean;
  scope: "organization" | "unit";
  periods: Period[];
  period: Period | null;
  units: UnitRow[];
  budgets: BudgetRow[];
  summary: Summary;
};

type PoolForm = {
  id?: string;
  label: string;
  startsOn: string;
  endsOn: string;
  totalAmount: string;
  status: string;
};

type FilingState = "none" | "pending" | "approved";

function toDateInput(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function todayInput(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** Mirrors the event page: only honored, non-cancelled events are upcoming. */
function isOnCalendar(event: UpcomingEvent): boolean {
  if (event.status === "cancelled" || event.status === "rejected" || event.honorStatus === "not_honored") {
    return false;
  }
  if (event.honorStatus === "pending") return false;
  return event.honorStatus === "honored" || event.status === "honored";
}

function filingLabel(state: FilingState): string {
  if (state === "approved") return "Request approved";
  if (state === "pending") return "Request pending";
  return "No request yet";
}

const inputClass =
  "mt-1 w-full px-3 py-2 rounded-[8px] hairline-border text-[13px] text-[var(--color-ink-deep)] bg-[var(--color-canvas)] focus:outline-none focus:ring-2 focus:ring-[var(--color-brass)]/40";

const TabButton: React.FC<{
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  badge?: number;
}> = ({ active, onClick, icon, label, badge }) => (
  <button
    type="button"
    onClick={onClick}
    className={`inline-flex items-center gap-2 px-4 py-2 rounded-[8px] text-[13px] font-semibold transition-colors cursor-pointer ${
      active ? "bg-[var(--color-brass)] text-white shadow-sm" : "text-[var(--color-ink-soft)] hover:bg-[var(--color-canvas-sunk)]"
    }`}
  >
    {icon}
    <span>{label}</span>
    {badge != null && badge > 0 && (
      <span
        className={`min-w-[20px] h-5 px-1.5 rounded-full inline-flex items-center justify-center text-[10px] font-bold ${
          active ? "bg-white/20 text-white" : "bg-[var(--color-canvas-sunk)]/20 text-[var(--color-ink-soft)]"
        }`}
      >
        {badge}
      </span>
    )}
  </button>
);

export const BudgetPage: React.FC = () => {
  const { pushToast } = useAuth();
  const portal = usePortal();
  const { isUsg } = useScope();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // An LSG account only ever files for its own council — it never represents
  // the other councils under the university umbrella.
  const ownCouncilName = portal.ownCouncil?.name ?? "Your council";

  const [data, setData] = useState<Overview | null>(null);
  const [events, setEvents] = useState<UpcomingEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [periodId, setPeriodId] = useState<string>(searchParams.get("periodId") || "");
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<"overview" | "action" | "liquidation">(
    searchParams.get("tab") === "liquidation"
      ? "liquidation"
      : searchParams.get("tab") === "action"
        ? "action"
        : "overview",
  );

  const [poolForm, setPoolForm] = useState<PoolForm | null>(null);
  const [pendingDeleteRequest, setPendingDeleteRequest] = useState<BudgetRow | null>(null);
  const [deletingRequest, setDeletingRequest] = useState(false);

  const load = useCallback(async (nextPeriodId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const query = nextPeriodId ? `?periodId=${encodeURIComponent(nextPeriodId)}` : "";
      const res = await fetch(`/api/budget/overview${query}`, { cache: "no-store" });
      const payload = (await res.json().catch(() => ({}))) as Overview & { message?: string };
      if (!res.ok || !payload.ok) {
        throw new Error(payload.message || "Unable to load the budget.");
      }
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load the budget.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(periodId || undefined);
  }, [load, periodId, portal.pollTick]);

  const loadEvents = useCallback(async () => {
    try {
      const res = await fetch("/api/events", { cache: "no-store" });
      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; events?: UpcomingEvent[]; message?: string };
      if (!res.ok || !payload.ok) return;
      setEvents(Array.isArray(payload.events) ? payload.events : []);
    } catch {
      setEvents([]);
    }
  }, []);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents, portal.pollTick]);

  const period = data?.period ?? null;
  const periods = data?.periods ?? [];
  const budgets = data?.budgets ?? [];
  const units = data?.units ?? [];
  const summary = data?.summary;

  const todayKey = todayInput();
  const periodOpen = Boolean(
    period &&
      period.status === "open" &&
      todayKey >= period.startsOn.slice(0, 10) &&
      todayKey <= period.endsOn.slice(0, 10),
  );

  const pending = useMemo(
    () => budgets.filter((item) => item.status === "under_review" || item.status === "submitted" || item.status === "returned"),
    [budgets],
  );

  const sortedRequests = useMemo(() => {
    const rank = (item: BudgetRow) => {
      if (item.status === "submitted" || item.status === "under_review") return 0;
      if (item.status === "returned") return 1;
      return 2;
    };
    return [...budgets].sort(
      (a, b) => rank(a) - rank(b) || String(b.createdAt).localeCompare(String(a.createdAt)),
    );
  }, [budgets]);

  const periodQuery = period ? `?periodId=${encodeURIComponent(period.id)}` : "";
  const newRequestHref = `/app/budget/requests/new${periodQuery}`;
  const requestHref = (budget: BudgetRow) =>
    `/app/budget/requests/${encodeURIComponent(budget.id)}${periodQuery}`;
  const reviewRequestHref = (budget: BudgetRow) =>
    `/app/budget/requests/${encodeURIComponent(budget.id)}/review${periodQuery}`;

  const filingByEvent = useMemo(() => {
    const map = new Map<string, FilingState>();
    for (const budget of budgets) {
      if (!budget.eventId) continue;
      if (budget.status === "approved") {
        map.set(budget.eventId, "approved");
      } else if (map.get(budget.eventId) !== "approved") {
        map.set(budget.eventId, "pending");
      }
    }
    return map;
  }, [budgets]);

  const upcomingEvents = useMemo(() =>
    events
      .filter((event) => isOnCalendar(event))
      .map((event) => ({ ...event, day: String(event.date ?? event.eventDate ?? "").slice(0, 10) }))
      .filter((event) => event.day >= todayKey)
      .sort((a, b) => a.day.localeCompare(b.day))
      .slice(0, 5), [events, todayKey]);

  const allocatedPct = summary && summary.totalAmount > 0
    ? Math.round((summary.allocatedTotal / summary.totalAmount) * 100)
    : 0;
  const spentPct = summary && summary.allocatedTotal > 0
    ? Math.round((summary.spentTotal / summary.allocatedTotal) * 100)
    : 0;

  const openPoolEditor = () => {
    if (!period) {
      const start = new Date();
      const end = new Date();
      end.setFullYear(end.getFullYear() + 1);
      setPoolForm({
        label: `A.Y. ${start.getFullYear()}–${start.getFullYear() + 1}`,
        startsOn: toDateInput(start),
        endsOn: toDateInput(end),
        totalAmount: "0",
        status: "open",
      });
      return;
    }
    setPoolForm({
      id: period.id,
      label: period.label,
      startsOn: period.startsOn.slice(0, 10),
      endsOn: period.endsOn.slice(0, 10),
      totalAmount: String(period.totalAmount ?? 0),
      status: period.status,
    });
  };

  /** Mirrors the server rule: an approved request is final for both sides. */
  const canDeleteRequest = (budget: BudgetRow): boolean => budget.status !== "approved";

  const deleteRequest = async () => {
    if (!pendingDeleteRequest) return;
    setDeletingRequest(true);
    try {
      const res = await fetch(`/api/budget/requests/${encodeURIComponent(pendingDeleteRequest.id)}`, {
        method: "DELETE",
      });
      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.message || "Could not delete the request.");
      pushToast("Deleted", `${pendingDeleteRequest.title} is no longer on the budget page.`, "success");
      setPendingDeleteRequest(null);
      await load(periodId || undefined);
      portal.triggerRefresh();
    } catch (err) {
      setPendingDeleteRequest(null);
      pushToast("Could not delete request", err instanceof Error ? err.message : "Please try again.", "error");
    } finally {
      setDeletingRequest(false);
    }
  };

  const savePool = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!poolForm) return;
    setSaving(true);
    try {
      const res = await fetch(
        poolForm.id ? `/api/budget/periods/${encodeURIComponent(poolForm.id)}` : "/api/budget/periods",
        {
          method: poolForm.id ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            label: poolForm.label,
            startsOn: poolForm.startsOn,
            endsOn: poolForm.endsOn,
            totalAmount: Number(poolForm.totalAmount || 0),
            status: poolForm.status,
          }),
        },
      );
      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; id?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.message || "Unable to save the pool.");
      pushToast(poolForm.id ? "Pool updated" : "Pool created", "The budget period is now live.", "success");
      setPoolForm(null);
      if (!poolForm.id && payload.id) setPeriodId(payload.id);
      else void load(periodId || undefined);
      portal.triggerRefresh();
    } catch (err) {
      pushToast("Could not save pool", err instanceof Error ? err.message : "Try again.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <Reveal className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">Budget</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">
            {isUsg
              ? "Set the university pool, allocate it to councils, and review requests."
              : "Track your council allocation, file requests, and liquidate spending."}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void load(periodId || undefined)}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA] cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Refresh</span>
          </button>
          {isUsg ? (
            <button
              type="button"
              onClick={openPoolEditor}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>{period ? "Pool settings" : "Create pool"}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navigate(newRequestHref)}
              disabled={!periodOpen}
              title={period && !periodOpen ? "The budget period is closed or outside its window." : undefined}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] disabled:opacity-50 text-[#0D2135] text-[12px] font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>New request</span>
            </button>
          )}
        </div>
      </Reveal>

      {periods.length > 1 && (
        <div className="flex items-center gap-2 flex-wrap">
          {periods.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPeriodId(item.id)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition-colors ${
                period?.id === item.id
                  ? "bg-[#16324F] text-white"
                  : "bg-white hairline-border text-[#4A6580] hover:bg-[#F4F2EA]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {loading && !data ? (
        <div className="bg-white rounded-[16px] hairline-border p-8 text-center text-[13px] text-[#7D8EA1]">
          Loading the budget…
        </div>
      ) : error ? (
        <div className="bg-white rounded-[16px] hairline-border p-8 text-center">
          <p className="text-[13px] text-[#A64545]">{error}</p>
          <button
            type="button"
            onClick={() => void load(periodId || undefined)}
            className="mt-3 px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#16324F]"
          >
            Try again
          </button>
        </div>
      ) : !period ? (
        <div className="bg-white rounded-[16px] hairline-border p-10 text-center">
          <Wallet className="w-8 h-8 mx-auto text-[#C9A24B]" />
          <h2 className="mt-3 text-[15px] font-semibold text-[#0D2135]">No budget period yet</h2>
          <p className="mt-1 text-[12px] text-[#7D8EA1]">
            {isUsg
              ? "Create a period with a total pool and deadline to start allocating."
              : "USG has not opened a budget period yet. Check back soon."}
          </p>
          {isUsg && (
            <button
              type="button"
              onClick={openPoolEditor}
              className="mt-4 inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] text-[#0D2135] text-[12px] font-semibold"
            >
              <Plus className="w-4 h-4" />
              Create the first pool
            </button>
          )}
        </div>
      ) : (
        <>
          <div data-tour="budget-requests" className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 bg-white hairline-border rounded-[12px] p-1.5">
              <TabButton
                active={tab === "overview"}
                onClick={() => setTab("overview")}
                icon={<Wallet className="w-4 h-4" />}
                label="Budget Overview"
              />
              <TabButton
                active={tab === "action"}
                onClick={() => setTab("action")}
                icon={isUsg ? <ClipboardCheck className="w-4 h-4" /> : <FileText className="w-4 h-4" />}
                label={isUsg ? "Review Requests" : "My Requests"}
                badge={isUsg ? pending.length : undefined}
              />
              <TabButton
                active={tab === "liquidation"}
                onClick={() => setTab("liquidation")}
                icon={<FileText className="w-4 h-4" />}
                label="Spend"
              />
            </div>
            <p className="text-[11px] text-[#7D8EA1]">
              {tab === "overview"
                ? isUsg
                  ? "Your pool, allocations, and spending at a glance."
                  : "Your allocation, deadline, and spending at a glance."
                : tab === "liquidation"
                  ? isUsg
                    ? "Track spend against allocations, request council reports, and file your own liquidation."
                    : "Track spend against your allocation and file your liquidation."
                  : isUsg
                    ? "Review council requests and assign their allocations, step by step."
                    : "Everything your council filed, with the latest decision."}
            </p>
          </div>

          {tab === "overview" ? (
          <>
          <div data-tour="budget-pool">
          <Reveal delay={0.08}>
          <SummaryStrip
            items={
              isUsg
                ? [
                    {
                      label: "Pool",
                      value: formatPhp(summary?.totalAmount),
                      sublabel: `${period.label} · ${period.daysLeft} day${period.daysLeft === 1 ? "" : "s"} left`,
                      accent: "brass",
                    },
                    {
                      label: "Allocated",
                      value: formatPhp(summary?.allocatedTotal),
                      sublabel: `${allocatedPct}% of the pool assigned`,
                      progressPct: allocatedPct,
                    },
                    {
                      label: "Committed",
                      value: formatPhp(summary?.committedTotal),
                      sublabel: "Approved but not yet spent",
                    },
                    {
                      label: "Spent",
                      value: formatPhp(summary?.spentTotal),
                      sublabel: `${spentPct}% of allocations used`,
                      progressPct: spentPct,
                      accent: spentPct > 90 ? "danger" : "default",
                    },
                  ]
                : [
                    {
                      label: "Allocation",
                      value: formatPhp(summary?.allocatedTotal),
                      sublabel: `${period.label} · ${period.daysLeft} day${period.daysLeft === 1 ? "" : "s"} left`,
                      accent: "brass",
                    },
                    {
                      label: "Committed",
                      value: formatPhp(summary?.committedTotal),
                      sublabel: "Approved and reserved",
                    },
                    {
                      label: "Spent",
                      value: formatPhp(summary?.spentTotal),
                      sublabel: `${spentPct}% of your allocation`,
                      progressPct: spentPct,
                      accent: spentPct > 90 ? "danger" : "default",
                    },
                    {
                      label: "Remaining",
                      value: formatPhp(summary?.remaining),
                      sublabel: "Still available to request",
                      accent: (summary?.remaining ?? 0) <= 0 ? "danger" : "success",
                    },
                  ]
            }
            caption={
              periodOpen
                ? `Requests close on ${formatDate(period.endsOn)}.`
                : `This period is ${period.status} or outside its window. New requests are paused.`
            }
          />
          </Reveal>
          </div>

          {isUsg ? (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 flex flex-col gap-4">
                  <PoolFundsPanel
                    periodId={period.id}
                    refreshKey={portal.pollTick}
                    pushToast={pushToast}
                    onChanged={() => void load(period.id)}
                  />
                  <section className="bg-white rounded-[16px] hairline-border p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h2 className="text-[15px] font-semibold text-[#0D2135]">Pool distribution</h2>
                        <p className="text-[11px] text-[#7D8EA1]">
                          {formatDate(period.startsOn)} – {formatDate(period.endsOn)}
                        </p>
                      </div>
                      <StatusPill status={budgetPill(period.status)} />
                    </div>
                    <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {[
                        { label: "Allocated", value: formatPhp(summary?.allocatedTotal) },
                        { label: "Committed", value: formatPhp(summary?.committedTotal) },
                        { label: "Spent", value: formatPhp(summary?.spentTotal) },
                        { label: "Unallocated", value: formatPhp(summary?.remaining) },
                      ].map((item) => (
                        <div key={item.label} className="rounded-[10px] bg-[#FAFAF7] hairline-border px-3 py-2.5">
                          <p className="text-[10px] uppercase tracking-wider text-[#7D8EA1] font-semibold">{item.label}</p>
                          <p className="text-[15px] font-semibold text-[#0D2135] tabular-nums mt-0.5">{item.value}</p>
                        </div>
                      ))}
                    </div>
                    <div className="mt-4">
                      <div className="flex items-center justify-between text-[11px] text-[#4A6580] mb-1.5">
                        <span>Pool allocation</span>
                        <span>{allocatedPct}% assigned</span>
                      </div>
                      <div className="w-full h-2 bg-[#F4F2EA] rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${allocatedPct > 100 ? "bg-[#A64545]" : "bg-[#16324F]"}`}
                          style={{ width: `${Math.min(100, Math.max(0, allocatedPct))}%` }}
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => setTab("action")}
                        className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#16324F] hover:underline"
                      >
                        View allocated funds →
                      </button>
                    </div>
                  </section>
                </div>

                <section className="bg-[#F7EFD8] rounded-[16px] hairline-border p-5">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="w-4 h-4 text-[#A8822F]" />
                    <h2 className="text-[14px] font-semibold text-[#0D2135]">Upcoming events</h2>
                  </div>
                  {upcomingEvents.length === 0 ? (
                    <p className="mt-3 text-[12px] text-[#7D8EA1]">No events scheduled yet.</p>
                  ) : (
                    <ul className="mt-3 space-y-2.5">
                      {upcomingEvents.map((event) => {
                        const state = filingByEvent.get(event.id) ?? "none";
                        return (
                          <li key={event.id} className="rounded-[10px] bg-white/70 px-3 py-2">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-[12px] font-semibold text-[#0D2135] leading-snug">{event.title}</p>
                              <span
                                className={`shrink-0 px-1.5 py-0.5 rounded-full text-[9px] font-semibold ${
                                  state === "approved"
                                    ? "bg-[#EAF2EC] text-[#4F7A5A]"
                                    : state === "pending"
                                      ? "bg-[#F7EFD8] text-[#A8822F]"
                                      : "bg-[#F4F2EA] text-[#7D8EA1]"
                                }`}
                              >
                                {filingLabel(state)}
                              </span>
                            </div>
                            <p className="text-[11px] text-[#7D8EA1] mt-0.5">
                              {formatDate(event.day)}
                              {event.venue ? ` · ${event.venue}` : ""}
                            </p>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <p className="mt-3 text-[10px] text-[#A8822F]">
                    Only approved events are listed. File before {formatDate(period.endsOn)}.
                  </p>
                </section>
              </div>

            </>
          ) : (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <section className="lg:col-span-2 bg-white rounded-[16px] hairline-border p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-[15px] font-semibold text-[#0D2135]">
                        {portal.ownCouncil?.name ?? "Council"} allocation
                      </h2>
                      <p className="text-[11px] text-[#7D8EA1]">{period.label}</p>
                    </div>
                    <StatusPill status={budgetPill(period.status)} />
                  </div>
                  <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      { label: "Allocated", value: formatPhp(summary?.allocatedTotal) },
                      { label: "Committed", value: formatPhp(summary?.committedTotal) },
                      { label: "Spent", value: formatPhp(summary?.spentTotal) },
                      { label: "Remaining", value: formatPhp(summary?.remaining) },
                    ].map((item) => (
                      <div key={item.label} className="rounded-[10px] bg-[#FAFAF7] hairline-border px-3 py-2.5">
                        <p className="text-[10px] uppercase tracking-wider text-[#7D8EA1] font-semibold">{item.label}</p>
                        <p className="text-[15px] font-semibold text-[#0D2135] tabular-nums mt-0.5">{item.value}</p>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4">
                    <div className="flex items-center justify-between text-[11px] text-[#4A6580] mb-1.5">
                      <span>Allocation used</span>
                      <span>{spentPct}%</span>
                    </div>
                    <div className="w-full h-2 bg-[#F4F2EA] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${spentPct > 90 ? "bg-[#A64545]" : "bg-[#4F7A5A]"}`}
                        style={{ width: `${Math.min(100, Math.max(0, spentPct))}%` }}
                      />
                    </div>
                  </div>
                </section>

                <section className="bg-[#F7EFD8] rounded-[16px] hairline-border p-5 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <CalendarClock className="w-4 h-4 text-[#A8822F]" />
                      <h2 className="text-[14px] font-semibold text-[#0D2135]">Deadline</h2>
                    </div>
                    <p className="mt-2 font-serif-title text-[26px] font-semibold text-[#0D2135]">
                      {period.daysLeft} day{period.daysLeft === 1 ? "" : "s"}
                    </p>
                    <p className="text-[12px] text-[#7D8EA1]">left until {formatDate(period.endsOn)}</p>
                  </div>
                  <p className="mt-3 text-[11px] text-[#A8822F]">
                    {period.status === "open"
                      ? "File requests before the deadline so USG can review them."
                      : "This period is closed. New requests are paused."}
                  </p>
                </section>
              </div>

            </>
          )}
          </>
          ) : tab === "liquidation" ? (
            <>
              <Reveal delay={0.05}>
                <SummaryStrip
                  items={[
                    {
                      label: isUsg ? "Allocated" : "Allocation",
                      value: formatPhp(summary?.allocatedTotal),
                      sublabel: isUsg ? "Assigned to councils this period" : `${period.label} allocation`,
                      accent: "brass",
                    },
                    {
                      label: "Spent",
                      value: formatPhp(summary?.spentTotal),
                      sublabel: "Approved liquidations",
                      progressPct: spentPct,
                      accent: spentPct > 90 ? "danger" : "default",
                    },
                    {
                      label: "Unspent",
                      value: formatPhp(Math.max(0, (summary?.allocatedTotal ?? 0) - (summary?.spentTotal ?? 0))),
                      sublabel: "Still available from allocations",
                      accent: (summary?.allocatedTotal ?? 0) - (summary?.spentTotal ?? 0) <= 0 ? "danger" : "success",
                    },
                    {
                      label: "Utilization",
                      value: `${spentPct}%`,
                      sublabel: isUsg ? "Of allocations liquidated" : "Of your allocation liquidated",
                    },
                  ]}
                  caption="Spent increases only when a liquidation is approved. USG's own filing auto-approves on submit."
                />
              </Reveal>
              <LiquidationPanel
                isUsg={isUsg}
                periodId={period.id}
                units={units}
                pushToast={pushToast}
                onChanged={() => void load(periodId || undefined)}
                selfUnitName={isUsg ? "USG office" : ownCouncilName}
                refreshKey={portal.pollTick}
              />
            </>
          ) : isUsg ? (
            <div className="flex flex-col gap-4">
              <section className="flex flex-col gap-3" data-tour="budget-requests">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h2 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">
                      Requests to check
                    </h2>
                    <p className="text-[12px] text-[#4A6580]">
                      {pending.length === 0
                        ? "Nothing is waiting for a decision. Everything filed this period is below."
                        : `${pending.length} request${pending.length === 1 ? "" : "s"} waiting for your decision.`}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void load(periodId || undefined)}
                    className="inline-flex items-center gap-2 px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Refresh</span>
                  </button>
                </div>

                {sortedRequests.length === 0 ? (
                  <div className="rounded-[16px] bg-white p-10 text-center hairline-border">
                    <ClipboardCheck className="mx-auto h-8 w-8 text-[#CED6E0]" />
                    <p className="mt-3 text-[13px] text-[#7D8EA1]">
                      No council requests have been filed this period.
                    </p>
                  </div>
                ) : (
                  sortedRequests.map((budget) => {
                    const open = budgetIsOpen(budget.status);
                    return (
                      <article
                        key={budget.id}
                        className="rounded-[16px] bg-white p-4 sm:p-5 hairline-border"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-[#A8822F]">
                              Budget request
                            </p>
                            <h3 className="font-serif-title text-[17px] leading-snug font-semibold text-[#0D2135]">
                              {budget.title}
                            </h3>
                            <p className="mt-0.5 text-[11px] text-[#7D8EA1]">
                              {budget.unitName ?? "Council"}
                              {budget.campusName ? ` · ${budget.campusName}` : ""} · Filed{" "}
                              {formatDate(budget.createdAt)}
                            </p>
                          </div>
                          <div className="flex flex-col items-end gap-1">
                            <div className="flex items-center gap-1.5">
                              <StatusPill status={budgetPill(budget.status)} />
                              {canDeleteRequest(budget) && (
                                <button
                                  type="button"
                                  title="Delete request"
                                  aria-label={`Delete ${budget.title}`}
                                  onClick={() => setPendingDeleteRequest(budget)}
                                  className="rounded-[6px] p-1 text-[#A64545] hover:bg-[#FBEAEA]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                            <p className="text-[15px] font-semibold text-[#0D2135] tabular-nums">
                              {formatPhp(budget.requestedTotal)}
                            </p>
                            <p className="text-[10px] text-[#7D8EA1]">requested</p>
                          </div>
                        </div>

                        {budget.decisionRemark && (
                          <p className="mt-2 rounded-[8px] bg-[#F7EFD8] px-3 py-2 text-[11px] text-[#7A5B15]">
                            <span className="font-semibold">Remark: </span>
                            {budget.decisionRemark}
                          </p>
                        )}

                        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                          <div className="rounded-[12px] bg-[#FAFAF7] hairline-border p-3.5">
                            <BudgetTrackerCompact budget={budget} />
                          </div>
                          <Link
                            to={open ? reviewRequestHref(budget) : requestHref(budget)}
                            className={`inline-flex items-center justify-center gap-1.5 rounded-[8px] px-3.5 py-2 text-[11px] font-semibold ${
                              open
                                ? "bg-[#16324F] text-white hover:bg-[#0D2135]"
                                : "bg-white hairline-border text-[#4A6580] hover:bg-[#F4F2EA]"
                            }`}
                          >
                            <ClipboardCheck className="h-3.5 w-3.5" />
                            {open ? "Review request" : "View request"}
                          </Link>
                        </div>
                      </article>
                    );
                  })
                )}
              </section>

              <AllocatedFundsPanel
                periodId={period.id}
                units={units}
                refreshKey={portal.pollTick}
                pushToast={pushToast}
                onChanged={() => void load(period.id)}
              />
            </div>
                  ) : (
            <div className="flex flex-col gap-4">
              <section className="rounded-[16px] bg-[#F7EFD8] p-5 hairline-border">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <h2 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">
                      File a budget request
                    </h2>
                    <p className="mt-1 max-w-[540px] text-[12px] text-[#7A5B15]">
                      Tell USG what your council needs, break it down into line items, then review
                      the total before filing — the same three steps as an assignment. You follow
                      every decision here.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(newRequestHref)}
                    disabled={!periodOpen}
                    title={!periodOpen ? "The budget period is closed or outside its window." : undefined}
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-[8px] bg-[#E7D3A1] px-4 py-2 text-[12px] font-semibold text-[#0D2135] hover:bg-[#DFC484] disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" /> New request
                  </button>
                </div>
              </section>

              <section className="flex flex-col gap-3">
                <div>
                  <h2 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">
                    My requests
                  </h2>
                  <p className="text-[12px] text-[#4A6580]">
                    Everything your council has filed this period, with the latest decision.
                  </p>
                </div>

                {budgets.length === 0 ? (
                  <div className="rounded-[16px] bg-white p-10 text-center hairline-border">
                    <FileText className="mx-auto h-8 w-8 text-[#C9A24B]" />
                    <p className="mt-3 text-[13px] text-[#7D8EA1]">
                      No requests yet. File one to get started.
                    </p>
                  </div>
                ) : (
                  budgets.map((budget) => (
                    <article
                      key={budget.id}
                      className="rounded-[16px] bg-white p-4 sm:p-5 hairline-border"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-[#A8822F]">
                            Budget request
                          </p>
                          <h3 className="font-serif-title text-[17px] leading-snug font-semibold text-[#0D2135]">
                            {budget.title}
                          </h3>
                          <p className="mt-0.5 text-[11px] text-[#7D8EA1]">
                            Filed {formatDate(budget.createdAt)}
                            {budget.eventTitle ? ` · ${budget.eventTitle}` : ""}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <div className="flex items-center gap-1.5">
                            <StatusPill status={budgetPill(budget.status)} />
                            {canDeleteRequest(budget) && (
                              <button
                                type="button"
                                title="Delete request"
                                aria-label={`Delete ${budget.title}`}
                                onClick={() => setPendingDeleteRequest(budget)}
                                className="rounded-[6px] p-1 text-[#A64545] hover:bg-[#FBEAEA]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                          <p className="text-[15px] font-semibold text-[#0D2135] tabular-nums">
                            {formatPhp(budget.requestedTotal)}
                          </p>
                          <p className="text-[10px] text-[#7D8EA1]">requested</p>
                        </div>
                      </div>

                      {budget.decisionRemark && (
                        <p className="mt-2 rounded-[8px] bg-[#F7EFD8] px-3 py-2 text-[11px] text-[#7A5B15]">
                          <span className="font-semibold">USG remark: </span>
                          {budget.decisionRemark}
                        </p>
                      )}

                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                        <div className="rounded-[12px] bg-[#FAFAF7] hairline-border p-3.5">
                          <BudgetTrackerCompact budget={budget} />
                        </div>
                        <Link
                          to={requestHref(budget)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-[8px] bg-white hairline-border px-3.5 py-2 text-[11px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA]"
                        >
                          <Eye className="h-3.5 w-3.5" /> View request
                        </Link>
                      </div>
                    </article>
                  ))
                )}
              </section>
            </div>
          )}
        </>
      )}

      {poolForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D2135]/40 p-4">
          <form onSubmit={savePool} className="w-full max-w-[460px] bg-white rounded-[16px] hairline-border p-5 space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0D2135]">
                  {poolForm.id ? "Pool settings" : "Create budget pool"}
                </h2>
                <p className="text-[11px] text-[#7D8EA1]">
                  Set the label and request window. Add money with “Add funds” in the pool panel —
                  supporting documents are optional.
                </p>
              </div>
              <button type="button" onClick={() => setPoolForm(null)} className="p-1 text-[#7D8EA1] hover:text-[#0D2135]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Label
              <input
                required
                value={poolForm.label}
                onChange={(event) => setPoolForm({ ...poolForm, label: event.target.value })}
                className={inputClass}
                placeholder="A.Y. 2026–2027"
              />
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <p className="text-[11px] font-semibold text-[#4A6580]">Starts</p>
                <DateSelects
                  label="Budget starts"
                  value={poolForm.startsOn}
                  onChange={(startsOn) => setPoolForm({ ...poolForm, startsOn })}
                  min={poolForm.id ? "2000-01-01" : undefined}
                  className="mt-1"
                />
              </div>
              <div>
                <p className="text-[11px] font-semibold text-[#4A6580]">Deadline</p>
                <DateSelects
                  label="Budget deadline"
                  value={poolForm.endsOn}
                  onChange={(endsOn) => setPoolForm({ ...poolForm, endsOn })}
                  min={poolForm.startsOn || undefined}
                  className="mt-1"
                />
              </div>
            </div>
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Status
              <select
                value={poolForm.status}
                onChange={(event) => setPoolForm({ ...poolForm, status: event.target.value })}
                className={inputClass}
              >
                <option value="draft">Draft</option>
                <option value="open">Open</option>
                <option value="closed">Closed</option>
              </select>
            </label>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setPoolForm(null)}
                className="px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] disabled:opacity-50 text-[#0D2135] text-[12px] font-semibold"
              >
                {saving ? "Saving…" : poolForm.id ? "Save pool" : "Create pool"}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pendingDeleteRequest)}
        title="Delete this request?"
        message={
          pendingDeleteRequest
            ? `${pendingDeleteRequest.title} will be removed from the budget page. This cannot be undone.`
            : ""
        }
        confirmLabel="Delete"
        destructive
        loading={deletingRequest}
        onConfirm={() => void deleteRequest()}
        onCancel={() => setPendingDeleteRequest(null)}
      />
    </div>
  );
};
