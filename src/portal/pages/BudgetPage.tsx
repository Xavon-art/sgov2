import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CalendarClock,
  Check,
  ListChecks,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import { StatusPill, type PillVariant } from "../components/ui/StatusPill";
import { SummaryStrip } from "../components/ui/SummaryStrip";
import { Reveal } from "../../components/fx/Reveal";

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

type ExpenseRow = {
  id: string;
  requestId?: string | null;
  amount: number;
  description: string;
  receiptFile?: string | null;
  recordedBy?: string;
  recordedAt: string;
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
  expenses?: ExpenseRow[];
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

type LineItem = { label: string; quantity: string; unitCost: string };

type RequestForm = {
  title: string;
  justification: string;
  unitId: string;
  items: LineItem[];
};

type BulkForm = {
  note: string;
  amounts: Record<string, string>;
};

type FilingState = "none" | "pending" | "approved";

type DecisionKind = "approved" | "returned" | "rejected";

function formatPhp(n: number | null | undefined): string {
  const value = Number(n ?? 0);
  return `₱${value.toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleDateString("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

function toDateInput(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function todayInput(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function statusLabel(status: string): string {
  switch (status) {
    case "under_review":
    case "submitted":
      return "In Review";
    case "returned":
      return "Revision Requested";
    case "approved":
      return "Approved";
    case "rejected":
    case "declined":
      return "Rejected";
    case "draft":
      return "Draft";
    case "open":
      return "Open";
    case "closed":
      return "Closed";
    default:
      return status;
  }
}

function pillFor(status: string): PillVariant {
  const label = statusLabel(status);
  const known: PillVariant[] = [
    "Draft",
    "Received",
    "In Verification",
    "Approved",
    "Revision Requested",
    "Rejected",
    "Overdue",
    "On track",
    "Needs follow-up",
    "At risk",
    "Pending",
    "In Review",
    "Declined",
  ];
  return known.includes(label as PillVariant) ? (label as PillVariant) : "Received";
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
  "mt-1 w-full px-3 py-2 rounded-[8px] hairline-border text-[13px] text-[#0D2135] bg-[#FCFCFA] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/40";

export const BudgetPage: React.FC = () => {
  const { pushToast } = useAuth();
  const portal = usePortal();
  const { isUsg, councils } = useScope();

  const [data, setData] = useState<Overview | null>(null);
  const [events, setEvents] = useState<UpcomingEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [periodId, setPeriodId] = useState<string>("");
  const [filter, setFilter] = useState<"pending" | "all" | "approved" | "rejected">("pending");
  const [saving, setSaving] = useState(false);

  const [poolForm, setPoolForm] = useState<PoolForm | null>(null);
  const [allocTarget, setAllocTarget] = useState<{ unitId: string; unitName: string; amount: string; allocated: number } | null>(null);
  const [allocNote, setAllocNote] = useState("");
  const [bulkForm, setBulkForm] = useState<BulkForm | null>(null);
  const [requestForm, setRequestForm] = useState<RequestForm | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [decisionTarget, setDecisionTarget] = useState<{ budget: BudgetRow; kind: DecisionKind } | null>(null);
  const [decisionAmount, setDecisionAmount] = useState("");
  const [decisionRemark, setDecisionRemark] = useState("");
  const [expenseTarget, setExpenseTarget] = useState<BudgetRow | null>(null);
  const [expenseAmount, setExpenseAmount] = useState("");
  const [expenseDescription, setExpenseDescription] = useState("");
  const [usgExpenseOpen, setUsgExpenseOpen] = useState(false);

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
  const expenses = data?.expenses ?? [];
  const summary = data?.summary;

  // USG is a valid allocation target too: the RPC already accepts its root unit.
  const allocatableUnits = units;

  const todayKey = todayInput();
  const periodOpen = Boolean(
    period &&
      period.status === "open" &&
      todayKey >= period.startsOn.slice(0, 10) &&
      todayKey <= period.endsOn.slice(0, 10),
  );

  const requestableUnits = useMemo(() => {
    const fromCouncils = councils
      .filter((council) => council.type === "lsg")
      .map((council) => ({ unitId: council.id, unitName: council.name }));
    const known = new Set(fromCouncils.map((unit) => unit.unitId));
    for (const unit of units) {
      if (unit.unitId && !known.has(unit.unitId)) {
        known.add(unit.unitId);
        fromCouncils.push({ unitId: unit.unitId, unitName: unit.unitName ?? unit.campusName ?? "Council" });
      }
    }
    return fromCouncils;
  }, [councils, units]);

  const pending = useMemo(
    () => budgets.filter((item) => item.status === "under_review" || item.status === "submitted" || item.status === "returned"),
    [budgets],
  );

  const visibleRequests = useMemo(() => {
    if (filter === "all") return budgets;
    if (filter === "pending") return pending;
    if (filter === "approved") return budgets.filter((item) => item.status === "approved");
    return budgets.filter((item) => item.status === "rejected" || item.status === "declined");
  }, [budgets, filter, pending]);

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

  const openAllocation = (unit: UnitRow) => {
    setAllocTarget({
      unitId: unit.unitId,
      unitName: unit.unitName ?? unit.campusName ?? "Council",
      amount: String(unit.allocated ?? 0),
      allocated: unit.allocated ?? 0,
    });
    setAllocNote("");
  };

  const saveAllocation = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!allocTarget || !period) return;
    if (allocNote.trim().length < 2) {
      pushToast("Add a note", "Write a short note explaining the change.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/budget/allocations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          periodId: period.id,
          unitId: allocTarget.unitId,
          amount: Number(allocTarget.amount || 0),
          note: allocNote.trim(),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.message || "Unable to save the allocation.");
      pushToast("Allocation saved", `${allocTarget.unitName} now has ${formatPhp(Number(allocTarget.amount || 0))}.`, "success");
      setAllocTarget(null);
      void load(period.id);
      portal.triggerRefresh();
    } catch (err) {
      pushToast("Could not save allocation", err instanceof Error ? err.message : "Try again.", "error");
    } finally {
      setSaving(false);
    }
  };

  const openBulk = () => {
    if (!period) return;
    setBulkForm({
      note: "",
      amounts: Object.fromEntries(
        allocatableUnits.map((unit) => [unit.unitId, String(unit.allocated ?? 0)]),
      ),
    });
  };

  const saveBulk = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!bulkForm || !period) return;
    if (bulkForm.note.trim().length < 2) {
      pushToast("Add a note", "Write a short note explaining the allocations.", "error");
      return;
    }
    const items = allocatableUnits.map((unit) => ({
      unitId: unit.unitId,
      amount: Number(bulkForm.amounts[unit.unitId] ?? unit.allocated ?? 0),
    }));
    if (items.some((item) => !Number.isFinite(item.amount) || item.amount < 0)) {
      pushToast("Check the amounts", "Every allocation must be zero or more.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/budget/allocations", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ periodId: period.id, note: bulkForm.note.trim(), items }),
      });
      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string; updated?: number };
      if (!res.ok || !payload.ok) throw new Error(payload.message || "Unable to save the allocations.");
      pushToast("Allocations saved", `${payload.updated ?? items.length} units updated for ${period.label}.`, "success");
      setBulkForm(null);
      void load(period.id);
      portal.triggerRefresh();
    } catch (err) {
      pushToast("Could not save allocations", err instanceof Error ? err.message : "Try again.", "error");
    } finally {
      setSaving(false);
    }
  };

  const openRequest = () => {
    setFormError(null);
    setRequestForm({
      title: "",
      justification: "",
      unitId: units[0]?.unitId || requestableUnits[0]?.unitId || "",
      items: [{ label: "", quantity: "1", unitCost: "0" }],
    });
  };

  const requestTotal = requestForm
    ? requestForm.items.reduce(
        (sum, item) => sum + Math.max(0, Number(item.quantity || 0)) * Math.max(0, Number(item.unitCost || 0)),
        0,
      )
    : 0;

  const submitRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!requestForm || !period) return;
    const items = requestForm.items
      .filter((item) => item.label.trim())
      .map((item) => ({
        label: item.label.trim(),
        quantity: Number(item.quantity || 0),
        unitCost: Number(item.unitCost || 0),
      }));
    if (!items.length) {
      pushToast("Add a line item", "Every request needs at least one line.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/budget/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          unitId: requestForm.unitId || undefined,
          periodId: period.id,
          title: requestForm.title,
          justification: requestForm.justification,
          items,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.message || "Unable to file the request.");
      pushToast("Request filed", `${formatPhp(requestTotal)} is now waiting for USG review.`, "success");
      setRequestForm(null);
      setFormError(null);
      void load(period.id);
      portal.triggerRefresh();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Try again.";
      setFormError(message);
      pushToast("Could not file request", message, "error");
    } finally {
      setSaving(false);
    }
  };

  const openDecision = (budget: BudgetRow, kind: DecisionKind) => {
    setDecisionTarget({ budget, kind });
    setDecisionAmount(String(budget.requestedTotal ?? 0));
    setDecisionRemark("");
  };

  const submitDecision = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!decisionTarget || !period) return;
    const { budget, kind } = decisionTarget;
    if (kind !== "approved" && decisionRemark.trim().length < 2) {
      pushToast("Add a remark", "Tell the council why it was returned or rejected.", "error");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/budget/requests/${encodeURIComponent(budget.id)}/decide`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision: kind,
          approvedTotal: kind === "approved" ? Number(decisionAmount || 0) : null,
          remark: decisionRemark.trim(),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.message || "Unable to save the decision.");
      pushToast(
        kind === "approved" ? "Request approved" : kind === "returned" ? "Request returned" : "Request rejected",
        budget.title,
        "success",
      );
      setDecisionTarget(null);
      void load(period.id);
      portal.triggerRefresh();
    } catch (err) {
      pushToast("Could not save decision", err instanceof Error ? err.message : "Try again.", "error");
    } finally {
      setSaving(false);
    }
  };

  const openExpense = (budget: BudgetRow) => {
    setExpenseTarget(budget);
    setExpenseAmount("");
    setExpenseDescription("");
  };

  const submitExpense = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!period) return;
    setSaving(true);
    try {
      const res = await fetch("/api/budget/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestId: expenseTarget?.id,
          periodId: period.id,
          amount: Number(expenseAmount || 0),
          description: expenseDescription.trim(),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { ok?: boolean; message?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.message || "Unable to record the expense.");
      pushToast("Expense recorded", `${formatPhp(Number(expenseAmount || 0))} logged against the budget.`, "success");
      setExpenseTarget(null);
      setUsgExpenseOpen(false);
      void load(period.id);
      portal.triggerRefresh();
    } catch (err) {
      pushToast("Could not record expense", err instanceof Error ? err.message : "Try again.", "error");
    } finally {
      setSaving(false);
    }
  };

  const openUsgExpense = () => {
    setExpenseTarget(null);
    setExpenseAmount("");
    setExpenseDescription("");
    setUsgExpenseOpen(true);
  };

  return (
    <div className="flex flex-col gap-6">
      <Reveal className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">Budget</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">
            {isUsg
              ? "Set the university pool, allocate it to councils, and review requests."
              : "Track your council allocation, file requests, and record spending."}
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
            <>
              <button
                type="button"
                onClick={openPoolEditor}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer"
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>{period ? "Pool settings" : "Create pool"}</span>
              </button>
              <button
                type="button"
                onClick={openBulk}
                disabled={!period}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#16324F] hover:bg-[#F4F2EA] disabled:opacity-50 cursor-pointer"
              >
                <ListChecks className="w-4 h-4" />
                <span>Bulk allocate</span>
              </button>
              <button
                type="button"
                onClick={openUsgExpense}
                disabled={!period}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] disabled:opacity-50 text-[#0D2135] text-[12px] font-semibold cursor-pointer"
              >
                <Receipt className="w-4 h-4" />
                <span>Record expense</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={openRequest}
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
                <section className="lg:col-span-2 bg-white rounded-[16px] hairline-border p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="text-[15px] font-semibold text-[#0D2135]">University pool</h2>
                      <p className="text-[11px] text-[#7D8EA1]">
                        {formatDate(period.startsOn)} – {formatDate(period.endsOn)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill status={pillFor(period.status)} />
                      <button
                        type="button"
                        onClick={openPoolEditor}
                        className="p-1.5 rounded-[8px] hairline-border bg-white text-[#4A6580] hover:bg-[#F4F2EA]"
                        title="Edit pool"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      { label: "Pool", value: formatPhp(summary?.totalAmount) },
                      { label: "Allocated", value: formatPhp(summary?.allocatedTotal) },
                      { label: "Committed", value: formatPhp(summary?.committedTotal) },
                      { label: "Spent", value: formatPhp(summary?.spentTotal) },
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
                    <p className="mt-1.5 text-[11px] text-[#7D8EA1]">
                      Unallocated: {formatPhp(summary?.remaining)}
                    </p>
                  </div>
                </section>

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

              <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
                <div className="px-5 py-4 flex items-center justify-between gap-3 border-b border-[rgba(22,50,79,0.08)]">
                  <div>
                    <h2 className="text-[15px] font-semibold text-[#0D2135]">Council allocations</h2>
                    <p className="text-[11px] text-[#7D8EA1]">How the pool is divided across councils.</p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[12px]">
                    <thead className="bg-[#FAFAF7] text-[#7D8EA1]">
                      <tr>
                        <th className="text-left font-semibold px-5 py-2.5">Council</th>
                        <th className="text-right font-semibold px-3 py-2.5">Allocated</th>
                        <th className="text-right font-semibold px-3 py-2.5">Committed</th>
                        <th className="text-right font-semibold px-3 py-2.5">Spent</th>
                        <th className="text-right font-semibold px-3 py-2.5">Remaining</th>
                        <th className="text-right font-semibold px-5 py-2.5">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {allocatableUnits.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-5 py-8 text-center text-[#7D8EA1]">
                            No councils are available to allocate yet.
                          </td>
                        </tr>
                      ) : (
                        allocatableUnits.map((unit) => (
                          <tr key={unit.unitId} className="border-t border-[rgba(22,50,79,0.06)]">
                            <td className="px-5 py-3">
                              <p className="font-semibold text-[#0D2135]">{unit.unitName ?? unit.campusName ?? "Council"}</p>
                              <p className="text-[11px] text-[#7D8EA1]">
                                {[unit.campusName, unit.unitType].filter(Boolean).join(" · ") || "—"}
                              </p>
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums text-[#0D2135]">{formatPhp(unit.allocated)}</td>
                            <td className="px-3 py-3 text-right tabular-nums text-[#4A6580]">{formatPhp(unit.committed)}</td>
                            <td className="px-3 py-3 text-right tabular-nums text-[#4A6580]">{formatPhp(unit.spent)}</td>
                            <td className="px-3 py-3 text-right tabular-nums font-semibold text-[#4F7A5A]">
                              {formatPhp(unit.remainingAllocation)}
                            </td>
                            <td className="px-5 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => openAllocation(unit)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-white hairline-border text-[11px] font-semibold text-[#16324F] hover:bg-[#F4F2EA]"
                              >
                                <Pencil className="w-3 h-3" />
                                Allocate
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section data-tour="budget-requests" className="bg-white rounded-[16px] hairline-border overflow-hidden">
                <div className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[rgba(22,50,79,0.08)]">
                  <div>
                    <h2 className="text-[15px] font-semibold text-[#0D2135]">Budget requests</h2>
                    <p className="text-[11px] text-[#7D8EA1]">
                      {pending.length} waiting for your decision.
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        ["pending", `Pending (${pending.length})`],
                        ["all", `All (${budgets.length})`],
                        ["approved", "Approved"],
                        ["rejected", "Rejected"],
                      ] as const
                    ).map(([value, label]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setFilter(value)}
                        className={`px-2.5 py-1.5 rounded-[8px] text-[11px] font-semibold ${
                          filter === value
                            ? "bg-[#E7D3A1] text-[#0D2135]"
                            : "text-[#4A6580] hover:bg-[#16324F]/5"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[12px]">
                    <thead className="bg-[#FAFAF7] text-[#7D8EA1]">
                      <tr>
                        <th className="text-left font-semibold px-5 py-2.5">Request</th>
                        <th className="text-left font-semibold px-3 py-2.5">Council</th>
                        <th className="text-left font-semibold px-3 py-2.5">Event</th>
                        <th className="text-right font-semibold px-3 py-2.5">Requested</th>
                        <th className="text-right font-semibold px-3 py-2.5">Approved</th>
                        <th className="text-left font-semibold px-3 py-2.5">Status</th>
                        <th className="text-right font-semibold px-5 py-2.5">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRequests.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-5 py-8 text-center text-[#7D8EA1]">
                            Nothing here yet.
                          </td>
                        </tr>
                      ) : (
                        visibleRequests.map((budget) => (
                          <tr key={budget.id} className="border-t border-[rgba(22,50,79,0.06)] align-top">
                            <td className="px-5 py-3">
                              <p className="font-semibold text-[#0D2135]">{budget.title}</p>
                              <p className="text-[11px] text-[#7D8EA1]">
                                Filed {formatDate(budget.createdAt)}
                                {budget.decisionRemark ? ` · ${budget.decisionRemark}` : ""}
                              </p>
                            </td>
                            <td className="px-3 py-3 text-[#4A6580]">{budget.unitName ?? "—"}</td>
                            <td className="px-3 py-3 text-[#4A6580]">
                              {budget.eventId ? (
                                <span title={`Event ${budget.eventId}`}>
                                  {budget.eventTitle ?? "Linked event"}
                                </span>
                              ) : (
                                "—"
                              )}
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums">{formatPhp(budget.requestedTotal)}</td>
                            <td className="px-3 py-3 text-right tabular-nums">
                              {budget.approvedTotal == null ? "—" : formatPhp(budget.approvedTotal)}
                            </td>
                            <td className="px-3 py-3">
                              <StatusPill status={pillFor(budget.status)} />
                            </td>
                            <td className="px-5 py-3">
                              {budget.status === "under_review" ||
                              budget.status === "submitted" ||
                              budget.status === "returned" ? (
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => openDecision(budget, "approved")}
                                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-[8px] bg-[#EAF2EC] text-[11px] font-semibold text-[#4F7A5A] hover:bg-[#DCEBDF]"
                                  >
                                    <Check className="w-3 h-3" />
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openDecision(budget, "returned")}
                                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-[8px] bg-white hairline-border text-[11px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA]"
                                  >
                                    Return
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openDecision(budget, "rejected")}
                                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-[8px] bg-[#FBEAEA] text-[11px] font-semibold text-[#A64545] hover:bg-[#F7DADA]"
                                  >
                                    <X className="w-3 h-3" />
                                    Reject
                                  </button>
                                </div>
                              ) : (
                                <span className="block text-right text-[11px] text-[#7D8EA1]">
                                  {budget.status === "approved" ? "Decided" : "Closed"}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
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
                    <StatusPill status={pillFor(period.status)} />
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

              <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
                <div className="px-5 py-4 flex items-center justify-between gap-3 border-b border-[rgba(22,50,79,0.08)]">
                  <div>
                    <h2 className="text-[15px] font-semibold text-[#0D2135]">My requests</h2>
                    <p className="text-[11px] text-[#7D8EA1]">Everything your council has filed this period.</p>
                  </div>
                  <button
                    type="button"
                    onClick={openRequest}
                    disabled={!periodOpen}
                    title={!periodOpen ? "The budget period is closed or outside its window." : undefined}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[8px] bg-[#E7D3A1] disabled:opacity-50 text-[#0D2135] text-[11px] font-semibold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New request
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-[12px]">
                    <thead className="bg-[#FAFAF7] text-[#7D8EA1]">
                      <tr>
                        <th className="text-left font-semibold px-5 py-2.5">Request</th>
                        <th className="text-left font-semibold px-3 py-2.5">Event</th>
                        <th className="text-right font-semibold px-3 py-2.5">Requested</th>
                        <th className="text-right font-semibold px-3 py-2.5">Approved</th>
                        <th className="text-right font-semibold px-3 py-2.5">Spent</th>
                        <th className="text-left font-semibold px-3 py-2.5">Status</th>
                        <th className="text-right font-semibold px-5 py-2.5">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {budgets.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-5 py-8 text-center text-[#7D8EA1]">
                            No requests yet. File one to get started.
                          </td>
                        </tr>
                      ) : (
                        budgets.map((budget) => (
                          <tr key={budget.id} className="border-t border-[rgba(22,50,79,0.06)] align-top">
                            <td className="px-5 py-3">
                              <p className="font-semibold text-[#0D2135]">{budget.title}</p>
                              <p className="text-[11px] text-[#7D8EA1]">
                                Filed {formatDate(budget.createdAt)}
                                {budget.decisionRemark ? ` · ${budget.decisionRemark}` : ""}
                              </p>
                            </td>
                            <td className="px-3 py-3 text-[#4A6580]">
                              {budget.eventId ? (
                                <span title={`Event ${budget.eventId}`}>
                                  {budget.eventTitle ?? "Linked event"}
                                </span>
                              ) : (
                                "—"
                              )}
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums">{formatPhp(budget.requestedTotal)}</td>
                            <td className="px-3 py-3 text-right tabular-nums">
                              {budget.approvedTotal == null ? "—" : formatPhp(budget.approvedTotal)}
                            </td>
                            <td className="px-3 py-3 text-right tabular-nums">{formatPhp(budget.spent ?? 0)}</td>
                            <td className="px-3 py-3">
                              <StatusPill status={pillFor(budget.status)} />
                            </td>
                            <td className="px-5 py-3 text-right">
                              {budget.status === "approved" ? (
                                <button
                                  type="button"
                                  onClick={() => openExpense(budget)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-white hairline-border text-[11px] font-semibold text-[#16324F] hover:bg-[#F4F2EA]"
                                >
                                  <Receipt className="w-3 h-3" />
                                  Record expense
                                </button>
                              ) : (
                                <span className="text-[11px] text-[#7D8EA1]">—</span>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
                <div className="px-5 py-4 border-b border-[rgba(22,50,79,0.08)]">
                  <h2 className="text-[15px] font-semibold text-[#0D2135]">Recorded expenses</h2>
                  <p className="text-[11px] text-[#7D8EA1]">Spending logged against approved requests.</p>
                </div>
                {expenses.length === 0 ? (
                  <p className="px-5 py-8 text-center text-[12px] text-[#7D8EA1]">
                    No expenses recorded yet.
                  </p>
                ) : (
                  <ul className="divide-y divide-[rgba(22,50,79,0.06)]">
                    {expenses.map((expense) => (
                      <li key={expense.id} className="px-5 py-3 flex items-center justify-between gap-3">
                        <div>
                          <p className="text-[12px] font-semibold text-[#0D2135]">{expense.description}</p>
                          <p className="text-[11px] text-[#7D8EA1]">
                            {formatDate(expense.recordedAt)}
                            {expense.recordedBy ? ` · ${expense.recordedBy}` : ""}
                          </p>
                        </div>
                        <span className="text-[13px] font-semibold tabular-nums text-[#A64545]">
                          −{formatPhp(expense.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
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
                <p className="text-[11px] text-[#7D8EA1]">Set the total amount and the deadline for this period.</p>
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
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-[11px] font-semibold text-[#4A6580]">
                Starts
                <input
                  required
                  type="date"
                  value={poolForm.startsOn}
                  onChange={(event) => setPoolForm({ ...poolForm, startsOn: event.target.value })}
                  className={inputClass}
                />
              </label>
              <label className="block text-[11px] font-semibold text-[#4A6580]">
                Deadline
                <input
                  required
                  type="date"
                  value={poolForm.endsOn}
                  onChange={(event) => setPoolForm({ ...poolForm, endsOn: event.target.value })}
                  className={inputClass}
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-[11px] font-semibold text-[#4A6580]">
                Total pool (₱)
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  value={poolForm.totalAmount}
                  onChange={(event) => setPoolForm({ ...poolForm, totalAmount: event.target.value })}
                  className={inputClass}
                />
              </label>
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
            </div>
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

      {allocTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D2135]/40 p-4">
          <form onSubmit={saveAllocation} className="w-full max-w-[420px] bg-white rounded-[16px] hairline-border p-5 space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0D2135]">Allocate to {allocTarget.unitName}</h2>
                <p className="text-[11px] text-[#7D8EA1]">
                  Currently {formatPhp(allocTarget.allocated)} this period.
                </p>
              </div>
              <button type="button" onClick={() => setAllocTarget(null)} className="p-1 text-[#7D8EA1] hover:text-[#0D2135]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Allocation (₱)
              <input
                required
                type="number"
                min="0"
                step="0.01"
                value={allocTarget.amount}
                onChange={(event) => setAllocTarget({ ...allocTarget, amount: event.target.value })}
                className={inputClass}
              />
            </label>
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Note
              <input
                required
                value={allocNote}
                onChange={(event) => setAllocNote(event.target.value)}
                className={inputClass}
                placeholder="Why this amount?"
              />
            </label>
            <p className="text-[10px] text-[#7D8EA1]">
              The total of all allocations cannot exceed the pool of {formatPhp(summary?.totalAmount)}.
            </p>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setAllocTarget(null)}
                className="px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] disabled:opacity-50 text-[#0D2135] text-[12px] font-semibold"
              >
                {saving ? "Saving…" : "Save allocation"}
              </button>
            </div>
          </form>
        </div>
      )}

      {bulkForm && period && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D2135]/40 p-4">
          <form onSubmit={saveBulk} className="w-full max-w-[480px] bg-white rounded-[16px] hairline-border max-h-[90vh] overflow-y-auto p-5 space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0D2135]">Bulk allocations</h2>
                <p className="text-[11px] text-[#7D8EA1]">
                  Set every allocation for {period.label} in one pass. Pool: {formatPhp(summary?.totalAmount)}.
                </p>
              </div>
              <button type="button" onClick={() => setBulkForm(null)} className="p-1 text-[#7D8EA1] hover:text-[#0D2135]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="max-h-64 overflow-y-auto rounded-[8px] hairline-border divide-y divide-[rgba(22,50,79,0.06)]">
              {allocatableUnits.map((unit) => (
                <label key={unit.unitId} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="text-[12px] font-semibold text-[#0D2135]">
                    {unit.unitName ?? unit.campusName ?? "Council"}
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={bulkForm.amounts[unit.unitId] ?? ""}
                    onChange={(event) =>
                      setBulkForm({
                        ...bulkForm,
                        amounts: { ...bulkForm.amounts, [unit.unitId]: event.target.value },
                      })
                    }
                    className="w-32 px-2 py-1.5 rounded-[6px] hairline-border text-[12px] bg-[#FCFCFA] text-right tabular-nums"
                  />
                </label>
              ))}
              {allocatableUnits.length === 0 && (
                <p className="px-3 py-4 text-center text-[12px] text-[#7D8EA1]">No units are available yet.</p>
              )}
            </div>
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Note
              <input
                required
                value={bulkForm.note}
                onChange={(event) => setBulkForm({ ...bulkForm, note: event.target.value })}
                className={inputClass}
                placeholder="Why these amounts?"
              />
            </label>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setBulkForm(null)}
                className="px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] disabled:opacity-50 text-[#0D2135] text-[12px] font-semibold cursor-pointer"
              >
                {saving ? "Saving…" : "Save allocations"}
              </button>
            </div>
          </form>
        </div>
      )}

      {requestForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D2135]/40 p-4">
          <form
            onSubmit={submitRequest}
            className="w-full max-w-[560px] bg-white rounded-[16px] hairline-border max-h-[90vh] overflow-y-auto p-5 space-y-3"
          >
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0D2135]">New budget request</h2>
                <p className="text-[11px] text-[#7D8EA1]">
                  Available to request: {formatPhp(summary?.remaining)}
                </p>
              </div>
              <button type="button" onClick={() => setRequestForm(null)} className="p-1 text-[#7D8EA1] hover:text-[#0D2135]">
                <X className="w-4 h-4" />
              </button>
            </div>
            {formError && (
              <div className="flex items-start gap-2 rounded-[8px] bg-[#FBEAEA] px-3 py-2 text-[11px] text-[#A64545]">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}
            {requestableUnits.length > 0 && (
              <label className="block text-[11px] font-semibold text-[#4A6580]">
                Request for
                <select
                  value={requestForm.unitId}
                  onChange={(event) => setRequestForm({ ...requestForm, unitId: event.target.value })}
                  className={inputClass}
                >
                  {requestableUnits.map((unit) => (
                    <option key={unit.unitId} value={unit.unitId}>{unit.unitName}</option>
                  ))}
                </select>
              </label>
            )}
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Title
              <input
                required
                value={requestForm.title}
                onChange={(event) => setRequestForm({ ...requestForm, title: event.target.value })}
                className={inputClass}
                placeholder="Leadership summit materials"
              />
            </label>
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Justification
              <textarea
                rows={2}
                value={requestForm.justification}
                onChange={(event) => setRequestForm({ ...requestForm, justification: event.target.value })}
                className={inputClass}
                placeholder="What is this for?"
              />
            </label>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-semibold text-[#4A6580]">Line items</span>
                <button
                  type="button"
                  onClick={() =>
                    setRequestForm({
                      ...requestForm,
                      items: [...requestForm.items, { label: "", quantity: "1", unitCost: "0" }],
                    })
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#16324F]"
                >
                  <Plus className="w-3 h-3" /> Add line
                </button>
              </div>
              <div className="space-y-2">
                {requestForm.items.map((item, index) => (
                  <div key={index} className="grid grid-cols-[1fr_64px_88px_28px] gap-1.5 items-center">
                    <input
                      value={item.label}
                      onChange={(event) => {
                        const items = [...requestForm.items];
                        items[index] = { ...item, label: event.target.value };
                        setRequestForm({ ...requestForm, items });
                      }}
                      placeholder="Item"
                      className="px-2 py-1.5 rounded-[6px] hairline-border text-[12px] bg-[#FCFCFA]"
                    />
                    <input
                      type="number"
                      min="1"
                      value={item.quantity}
                      onChange={(event) => {
                        const items = [...requestForm.items];
                        items[index] = { ...item, quantity: event.target.value };
                        setRequestForm({ ...requestForm, items });
                      }}
                      placeholder="Qty"
                      className="px-2 py-1.5 rounded-[6px] hairline-border text-[12px] bg-[#FCFCFA]"
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.unitCost}
                      onChange={(event) => {
                        const items = [...requestForm.items];
                        items[index] = { ...item, unitCost: event.target.value };
                        setRequestForm({ ...requestForm, items });
                      }}
                      placeholder="Unit cost"
                      className="px-2 py-1.5 rounded-[6px] hairline-border text-[12px] bg-[#FCFCFA]"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setRequestForm({
                          ...requestForm,
                          items: requestForm.items.filter((_, i) => i !== index),
                        })
                      }
                      className="p-1 text-[#A64545] hover:bg-[#FBEAEA] rounded-[6px]"
                      title="Remove line"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-right text-[12px] font-semibold text-[#0D2135]">
                Total: {formatPhp(requestTotal)}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setRequestForm(null)}
                className="px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] disabled:opacity-50 text-[#0D2135] text-[12px] font-semibold"
              >
                {saving ? "Filing…" : "File request"}
              </button>
            </div>
          </form>
        </div>
      )}

      {decisionTarget && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0D2135]/40 p-4">
          <form onSubmit={submitDecision} className="w-full max-w-[420px] bg-white rounded-[16px] hairline-border p-5 space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0D2135]">
                  {decisionTarget.kind === "approved"
                    ? "Approve request"
                    : decisionTarget.kind === "returned"
                      ? "Return for revision"
                      : "Reject request"}
                </h2>
                <p className="text-[11px] text-[#7D8EA1]">{decisionTarget.budget.title}</p>
              </div>
              <button type="button" onClick={() => setDecisionTarget(null)} className="p-1 text-[#7D8EA1] hover:text-[#0D2135]">
                <X className="w-4 h-4" />
              </button>
            </div>
            {decisionTarget.kind === "approved" && (
              <label className="block text-[11px] font-semibold text-[#4A6580]">
                Approved amount (₱)
                <input
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  max={decisionTarget.budget.requestedTotal}
                  value={decisionAmount}
                  onChange={(event) => setDecisionAmount(event.target.value)}
                  className={inputClass}
                />
              </label>
            )}
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Remark {decisionTarget.kind === "approved" ? "(optional)" : ""}
              <textarea
                rows={2}
                value={decisionRemark}
                onChange={(event) => setDecisionRemark(event.target.value)}
                className={inputClass}
                placeholder={
                  decisionTarget.kind === "approved"
                    ? "Any note for the council."
                    : "Tell the council what to change."
                }
              />
            </label>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setDecisionTarget(null)}
                className="px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className={`px-3.5 py-2 rounded-[8px] disabled:opacity-50 text-[12px] font-semibold ${
                  decisionTarget.kind === "rejected"
                    ? "bg-[#FBEAEA] text-[#A64545] hover:bg-[#F7DADA]"
                    : "bg-[#E7D3A1] text-[#0D2135] hover:bg-[#DFC484]"
                }`}
              >
                {saving
                  ? "Saving…"
                  : decisionTarget.kind === "approved"
                    ? "Approve"
                    : decisionTarget.kind === "returned"
                      ? "Return"
                      : "Reject"}
              </button>
            </div>
          </form>
        </div>
      )}

      {(expenseTarget || usgExpenseOpen) && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#0D2135]/40 p-4">
          <form onSubmit={submitExpense} className="w-full max-w-[420px] bg-white rounded-[16px] hairline-border p-5 space-y-3">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0D2135]">Record expense</h2>
                <p className="text-[11px] text-[#7D8EA1]">
                  {expenseTarget
                    ? `Against: ${expenseTarget.title}`
                    : "A direct expense from the university pool."}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setExpenseTarget(null);
                  setUsgExpenseOpen(false);
                }}
                className="p-1 text-[#7D8EA1] hover:text-[#0D2135]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Amount (₱)
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                value={expenseAmount}
                onChange={(event) => setExpenseAmount(event.target.value)}
                className={inputClass}
              />
            </label>
            <label className="block text-[11px] font-semibold text-[#4A6580]">
              Description
              <input
                required
                value={expenseDescription}
                onChange={(event) => setExpenseDescription(event.target.value)}
                className={inputClass}
                placeholder="Venue rental, printing, etc."
              />
            </label>
            {expenseTarget && (
              <p className="text-[10px] text-[#7D8EA1]">
                Approved {formatPhp(expenseTarget.approvedTotal)} · already spent {formatPhp(expenseTarget.spent ?? 0)}.
              </p>
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setExpenseTarget(null);
                  setUsgExpenseOpen(false);
                }}
                className="px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] disabled:opacity-50 text-[#0D2135] text-[12px] font-semibold"
              >
                {saving ? "Saving…" : "Record expense"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
