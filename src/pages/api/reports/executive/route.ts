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
  programName?: string | null;
  latestRemark?: string | null;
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
  requested: number;
  approved: number;
  committed: number;
  spent: number;
  remainingAllocation: number;
};

type BudgetRequest = {
  id: string;
  unitId?: string;
  unitName?: string;
  status: string;
  requestedTotal: number;
  approvedTotal?: number | null;
  spent?: number;
  createdAt?: string;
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

function todayStart(): Date {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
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
  return {
    events: events.length,
    upcomingEvents: live.filter((event) => new Date(`${event.eventDate.slice(0, 10)}T00:00:00`) >= today).length,
    completedEvents: live.filter((event) => new Date(`${event.eventDate.slice(0, 10)}T00:00:00`) < today).length,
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
    const [periodsRes, proposalsRes, eventsRes, unitsRes] = await Promise.all([
      callRpc<RpcResult & { periods?: Period[] }>("list_budget_periods", { p_session_token: token }),
      callRpc<RpcResult & { proposals?: Proposal[] }>("list_proposals", { p_session_token: token }),
      callRpc<RpcResult & { events?: EventItem[] }>("list_events", { p_session_token: token }),
      callRpc<RpcResult & { units?: BudgetUnit[] }>("list_budget_units", {
        p_session_token: token,
        p_period_id: requestedPeriod,
      }),
    ]);

    if (!periodsRes.ok) {
      return NextResponse.json({ ok: false, message: messageFor(periodsRes.reason) }, { status: 400 });
    }
    if (!proposalsRes.ok) {
      return NextResponse.json({ ok: false, message: messageFor(proposalsRes.reason) }, { status: 400 });
    }
    if (!eventsRes.ok) {
      return NextResponse.json({ ok: false, message: messageFor(eventsRes.reason) }, { status: 400 });
    }

    const periods = periodsRes.periods ?? [];
    const period =
      periods.find((item) => item.id === requestedPeriod) ??
      periods.find((item) => item.isDefault) ??
      periods[0] ??
      null;
    const proposals = proposalsRes.proposals ?? [];
    const events = eventsRes.events ?? [];

    if (unitsRes.ok) {
      const budgetsRes = await callRpc<RpcResult & { budgets?: BudgetRequest[] }>("list_budget_requests_filtered", {
        p_session_token: token,
        p_period_id: period?.id ?? null,
        p_campus: null,
        p_unit_type: null,
        p_unit_id: null,
        p_status: null,
      });
      if (!budgetsRes.ok) {
        return NextResponse.json({ ok: false, message: messageFor(budgetsRes.reason) }, { status: 400 });
      }
      const budgets = budgetsRes.budgets ?? [];
      const units = (unitsRes.units ?? []).filter((unit) => unit.unitType !== "usg");

      const councils: CouncilRow[] = units.map((unit) => {
        const unitProposals = proposals.filter((item) => item.unitId === unit.unitId);
        const unitEvents = events.filter((event) => event.unitId === unit.unitId && !isCancelled(event));
        const today = todayStart();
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
          allocated: Number(unit.allocated ?? 0),
          committed: Number(unit.committed ?? 0),
          spent: Number(unit.spent ?? 0),
          remaining: Number(unit.remainingAllocation ?? 0),
          events: unitEvents.length,
          upcomingEvents: unitEvents.filter(
            (event) => new Date(`${event.eventDate.slice(0, 10)}T00:00:00`) >= today,
          ).length,
        };
      });

      const proposalSummary = proposalTotals(proposals);
      const eventSummary = eventTotals(events);
      const totalAmount = Number(period?.totalAmount ?? 0);
      const allocated = Number(period?.allocatedTotal ?? 0);
      const committed = Number(period?.committedTotal ?? 0);
      const spent = Number(period?.spentTotal ?? 0);

      return NextResponse.json({
        ok: true,
        scope: "organization",
        generatedAt: new Date().toISOString(),
        periods,
        period,
        totals: {
          ...proposalSummary,
          ...eventSummary,
          budgetTotal: totalAmount,
          allocated,
          committed,
          spent,
          utilization: allocated > 0 ? Math.round((spent / allocated) * 100) : 0,
          requests: budgets.length,
          pendingRequests: budgets.filter((item) => item.status === "under_review" || item.status === "submitted").length,
        },
        councils,
        recentProposals: proposals.slice(0, 10),
        proposalRows: proposals,
        upcomingEvents: events
          .filter((event) => !isCancelled(event))
          .filter((event) => new Date(`${event.eventDate.slice(0, 10)}T00:00:00`) >= todayStart())
          .sort((a, b) => a.eventDate.localeCompare(b.eventDate))
          .slice(0, 8),
      });
    }

    // A forbidden answer from the USG-only units RPC means this is an LSG account.
    if (unitsRes.reason !== "forbidden") {
      return NextResponse.json({ ok: false, message: messageFor(unitsRes.reason) }, { status: 400 });
    }

    const overview = await callRpc<
      RpcResult & {
        allocated?: number;
        requested?: number;
        approved?: number;
        spent?: number;
        committed?: number;
        remainingAllocation?: number;
        remainingApproved?: number;
        requestCount?: number;
      }
    >("get_unit_budget_overview", {
      p_session_token: token,
      p_unit_id: null,
      p_period_id: period?.id ?? null,
    });
    const budgetsRes = await callRpc<RpcResult & { budgets?: BudgetRequest[] }>("list_unit_budget_requests", {
      p_session_token: token,
      p_unit_id: null,
      p_period_id: period?.id ?? null,
    });

    const proposalSummary = proposalTotals(proposals);
    const eventSummary = eventTotals(events);
    const allocated = Number(overview.allocated ?? 0);
    const spent = Number(overview.spent ?? 0);
    const budgets = budgetsRes.ok ? budgetsRes.budgets ?? [] : [];

    return NextResponse.json({
      ok: true,
      scope: "unit",
      generatedAt: new Date().toISOString(),
      periods,
      period,
      totals: {
        ...proposalSummary,
        ...eventSummary,
        budgetTotal: Number(period?.totalAmount ?? 0),
        allocated,
        committed: Number(overview.committed ?? 0),
        spent,
        utilization: allocated > 0 ? Math.round((spent / allocated) * 100) : 0,
        requests: budgets.length,
        pendingRequests: budgets.filter((item) => item.status === "under_review" || item.status === "submitted").length,
      },
      councils: [],
      recentProposals: proposals.slice(0, 10),
      proposalRows: proposals,
      upcomingEvents: events
        .filter((event) => !isCancelled(event))
        .filter((event) => new Date(`${event.eventDate.slice(0, 10)}T00:00:00`) >= todayStart())
        .sort((a, b) => a.eventDate.localeCompare(b.eventDate))
        .slice(0, 8),
    });
  } catch (error) {
    console.error("[reports:executive]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
