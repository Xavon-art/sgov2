import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Period = {
  id: string;
  label: string;
  startsOn: string;
  endsOn: string;
  status: string;
  isDefault?: boolean;
  totalAmount?: number;
  allocatedTotal?: number;
  committedTotal?: number;
  spentTotal?: number;
  requestCount?: number;
  daysLeft?: number;
};

type Proposal = {
  id: string;
  title: string;
  status: string;
  activityType?: string | null;
  eventDate?: string | null;
  createdAt?: string | null;
  unitId?: string | null;
  unitName?: string | null;
};

type EventItem = {
  id: string;
  title: string;
  eventDate: string;
  status?: string;
  honorStatus?: string;
  unitId?: string | null;
  cancelledAt?: string | null;
  scope?: string;
};

type BudgetUnit = {
  unitId: string;
  unitName?: string;
  unitType?: string;
  campusName?: string | null;
  allocated: number;
  committed: number;
  spent: number;
  remainingAllocation: number;
};

type BudgetRequest = {
  id: string;
  status: string;
};

type CouncilRow = {
  unitId: string;
  unitName: string;
  unitType: string;
  campusName: string | null;
  proposals: number;
  approved: number;
  pending: number;
  returned: number;
  rejected: number;
  allocated: number;
  committed: number;
  spent: number;
  remaining: number;
  events: number;
  upcomingEvents: number;
};

const PENDING = new Set(["submitted", "returned"]);

function isCancelled(event: EventItem): boolean {
  return Boolean(event.cancelledAt) || event.status === "cancelled";
}

/** Only honored, non-cancelled events belong on a calendar or "Upcoming" list. */
function isOnCalendar(event: EventItem): boolean {
  if (isCancelled(event)) return false;
  if (event.status === "rejected" || event.status === "not_honored" || event.honorStatus === "not_honored") {
    return false;
  }
  return event.status === "honored" || event.honorStatus === "honored";
}

function todayStart(): Date {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
}

function asNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function countStatus(proposals: Proposal[], status: string): number {
  return proposals.filter((item) => item.status === status).length;
}

function proposalTotals(proposals: Proposal[]) {
  const approved = countStatus(proposals, "approved");
  const rejected = countStatus(proposals, "rejected");
  const pending = proposals.filter((item) => PENDING.has(item.status)).length;
  const returned = countStatus(proposals, "returned");
  const draft = countStatus(proposals, "draft");
  const decided = approved + rejected;
  return {
    proposals: proposals.length,
    approved,
    pending,
    returned,
    rejected,
    draft,
    approvalRate: decided > 0 ? Math.round((approved / decided) * 100) : 0,
  };
}

function eventTotals(events: EventItem[]) {
  const today = todayStart();
  const live = events.filter((event) => !isCancelled(event));
  const calendar = events.filter(isOnCalendar);
  return {
    events: events.length,
    upcomingEvents: calendar.filter(
      (event) => new Date(`${event.eventDate.slice(0, 10)}T00:00:00`) >= today,
    ).length,
    completedEvents: calendar.filter(
      (event) => new Date(`${event.eventDate.slice(0, 10)}T00:00:00`) < today,
    ).length,
    cancelledEvents: events.length - live.length,
  };
}

/** Role-aware executive report: proposals, budget, and events in one snapshot. */
export async function GET(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  const url = new URL(request.url);
  const requestedPeriod = url.searchParams.get("periodId");

  try {
    // Resolve first: a stale periodId from the browser must never reach a
    // period-scoped RPC. The default period is the safe fallback.
    const periodsRes = await callRpc<RpcResult & { periods?: Period[] }>("list_budget_periods", {
      p_session_token: token,
    });
    if (!periodsRes.ok) {
      return NextResponse.json({ ok: false, message: messageFor(periodsRes.reason) }, { status: 400 });
    }

    const periods = periodsRes.periods ?? [];
    const period =
      periods.find((item) => item.id === requestedPeriod) ??
      periods.find((item) => item.isDefault) ??
      periods[0] ??
      null;

    const [proposalsRes, eventsRes, unitsRes] = await Promise.all([
      callRpc<RpcResult & { proposals?: Proposal[] }>("list_proposals", { p_session_token: token }),
      callRpc<RpcResult & { events?: EventItem[] }>("list_events", { p_session_token: token }),
      callRpc<RpcResult & { units?: BudgetUnit[] }>("list_budget_units", {
        p_session_token: token,
        p_period_id: period?.id ?? null,
      }),
    ]);

    if (!proposalsRes.ok) {
      return NextResponse.json({ ok: false, message: messageFor(proposalsRes.reason) }, { status: 400 });
    }
    if (!eventsRes.ok) {
      return NextResponse.json({ ok: false, message: messageFor(eventsRes.reason) }, { status: 400 });
    }

    const proposals = proposalsRes.proposals ?? [];
    const events = eventsRes.events ?? [];
    const proposalSummary = proposalTotals(proposals);
    const eventSummary = eventTotals(events);
    const generatedAt = new Date().toISOString();
    const upcoming = events
      .filter(isOnCalendar)
      .filter((event) => new Date(`${event.eventDate.slice(0, 10)}T00:00:00`) >= todayStart())
      .sort((a, b) => a.eventDate.localeCompare(b.eventDate));

    // A freshly chartered organization has no budget period yet, so the
    // period-scoped budget RPC answers not_found; render an empty report.
    if (unitsRes.ok || unitsRes.reason === "not_found") {
      const budgetsRes = await callRpc<RpcResult & { budgets?: BudgetRequest[] }>(
        "list_budget_requests_filtered",
        {
          p_session_token: token,
          p_period_id: period?.id ?? null,
          p_campus: null,
          p_unit_type: null,
          p_unit_id: null,
          p_status: null,
        },
      );
      const budgets = budgetsRes.ok ? budgetsRes.budgets ?? [] : [];
      const units = (unitsRes.units ?? []).filter((unit) => unit.unitType !== "usg");
      const today = todayStart();
      const councils: CouncilRow[] = units.map((unit) => {
        const unitProposals = proposals.filter((item) => item.unitId === unit.unitId);
        const unitEvents = events.filter((event) => event.unitId === unit.unitId && isOnCalendar(event));
        return {
          unitId: unit.unitId,
          unitName: unit.unitName ?? unit.campusName ?? "Council",
          unitType: unit.unitType ?? "lsg",
          campusName: unit.campusName ?? null,
          proposals: unitProposals.length,
          approved: countStatus(unitProposals, "approved"),
          pending: unitProposals.filter((item) => PENDING.has(item.status)).length,
          returned: countStatus(unitProposals, "returned"),
          rejected: countStatus(unitProposals, "rejected"),
          allocated: asNumber(unit.allocated),
          committed: asNumber(unit.committed),
          spent: asNumber(unit.spent),
          remaining: asNumber(unit.remainingAllocation),
          events: unitEvents.length,
          upcomingEvents: unitEvents.filter(
            (event) => new Date(`${event.eventDate.slice(0, 10)}T00:00:00`) >= today,
          ).length,
        };
      });

      const allocated = asNumber(period?.allocatedTotal);
      const spent = asNumber(period?.spentTotal);

      return NextResponse.json({
        ok: true,
        scope: "organization",
        generatedAt,
        countBasis: "All time",
        periods,
        period,
        totals: {
          ...proposalSummary,
          ...eventSummary,
          budgetTotal: asNumber(period?.totalAmount),
          allocated,
          committed: asNumber(period?.committedTotal),
          spent,
          utilization: allocated > 0 ? Math.round((spent / allocated) * 100) : 0,
          requests: budgets.length,
          pendingRequests: budgets.filter(
            (item) => item.status === "under_review" || item.status === "submitted",
          ).length,
        },
        councils,
        recentProposals: proposals.slice(0, 10),
        proposalRows: proposals,
        upcomingEvents: upcoming.slice(0, 8),
      });
    }

    // A forbidden answer from the USG-only units RPC means this is an LSG account.
    if (unitsRes.reason !== "forbidden") {
      return NextResponse.json({ ok: false, message: messageFor(unitsRes.reason) }, { status: 400 });
    }

    const [overview, budgetsRes] = await Promise.all([
      callRpc<
        RpcResult & {
          allocated?: number;
          committed?: number;
          spent?: number;
          remainingAllocation?: number;
          requestCount?: number;
        }
      >("get_unit_budget_overview", {
        p_session_token: token,
        p_unit_id: null,
        p_period_id: period?.id ?? null,
      }),
      callRpc<RpcResult & { budgets?: BudgetRequest[] }>("list_unit_budget_requests", {
        p_session_token: token,
        p_unit_id: null,
        p_period_id: period?.id ?? null,
      }),
    ]);

    const allocated = asNumber(overview.ok ? overview.allocated : 0);
    const spent = asNumber(overview.ok ? overview.spent : 0);
    const budgets = budgetsRes.ok ? budgetsRes.budgets ?? [] : [];

    return NextResponse.json({
      ok: true,
      scope: "unit",
      generatedAt,
      countBasis: "All time",
      periods,
      period,
      totals: {
        ...proposalSummary,
        ...eventSummary,
        // A council sees its own allocation, never the university-wide pool.
        budgetTotal: allocated,
        allocated,
        committed: asNumber(overview.ok ? overview.committed : 0),
        spent,
        utilization: allocated > 0 ? Math.round((spent / allocated) * 100) : 0,
        requests: budgets.length,
        pendingRequests: budgets.filter(
          (item) => item.status === "under_review" || item.status === "submitted",
        ).length,
      },
      councils: [],
      recentProposals: proposals.slice(0, 10),
      proposalRows: proposals,
      upcomingEvents: upcoming.slice(0, 8),
    });
  } catch (error) {
    console.error("[reports:executive]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
