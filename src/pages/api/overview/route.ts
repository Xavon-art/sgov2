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
  daysLeft?: number;
};

type Proposal = {
  id: string;
  title: string;
  status: string;
  unitId?: string | null;
  unitName?: string | null;
  createdAt?: string | null;
};

type EventItem = {
  id: string;
  title: string;
  eventDate: string;
  status?: string;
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
  status?: string;
};

type LsgBudget = {
  allocated?: number;
  committed?: number;
  spent?: number;
  totalSpent?: number;
  requestCount?: number;
  period?: Period | null;
};

type CouncilCard = {
  unitId: string;
  unitName: string;
  unitType: string;
  campusName: string | null;
  proposals: number;
  approved: number;
  pending: number;
  allocated: number;
  spent: number;
  remaining: number;
};

function todayStart(): Date {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
}

function isCancelled(event: EventItem): boolean {
  return Boolean(event.cancelledAt) || event.status === "cancelled";
}

function isPendingProposal(status: string): boolean {
  return status === "submitted" || status === "returned";
}

function isPendingRequest(status: string | undefined): boolean {
  return status === "under_review" || status === "submitted";
}

function asNumber(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Role-aware overview snapshot: budget, proposals, events, alerts in one call. */
export async function GET(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  const url = new URL(request.url);
  const requestedPeriod = url.searchParams.get("periodId");

  try {
    // Resolve the period before any period-scoped RPC. A browser may still hold
    // an id for a period that was closed or deleted; fall back to the default.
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

    const [proposalsRes, eventsRes, unitsRes, notificationsRes] = await Promise.all([
      callRpc<RpcResult & { proposals?: Proposal[] }>("list_proposals", { p_session_token: token }),
      callRpc<RpcResult & { events?: EventItem[] }>("list_events", { p_session_token: token }),
      callRpc<RpcResult & { units?: BudgetUnit[] }>("list_budget_units", {
        p_session_token: token,
        p_period_id: period?.id ?? null,
      }),
      // The RPC returns `count`; older callers looked for `unreadCount`.
      callRpc<RpcResult & { count?: number }>("unread_notification_count", {
        p_session_token: token,
      }),
    ]);

    if (!proposalsRes.ok) return NextResponse.json({ ok: false, message: messageFor(proposalsRes.reason) }, { status: 400 });
    if (!eventsRes.ok) return NextResponse.json({ ok: false, message: messageFor(eventsRes.reason) }, { status: 400 });

    const proposals = proposalsRes.proposals ?? [];
    const events = eventsRes.events ?? [];
    const unreadCount = notificationsRes.ok ? asNumber(notificationsRes.count) : 0;
    const today = todayStart();
    const upcoming = events
      .filter((event) => !isCancelled(event))
      .filter((event) => new Date(`${event.eventDate.slice(0, 10)}T00:00:00`) >= today)
      .sort((a, b) => a.eventDate.localeCompare(b.eventDate));

    // A freshly activated organization has no budget period yet. The
    // period-scoped RPCs answer not_found in that case; show an empty budget
    // overview instead of blocking the whole dashboard.
    if (unitsRes.ok || unitsRes.reason === "not_found") {
      let budgets: BudgetRequest[] = [];
      if (unitsRes.ok) {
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
        if (!budgetsRes.ok) {
          return NextResponse.json({ ok: false, message: messageFor(budgetsRes.reason) }, { status: 400 });
        }
        budgets = budgetsRes.budgets ?? [];
      }

      const units = (unitsRes.units ?? []).filter((unit) => unit.unitType !== "usg");
      const councils: CouncilCard[] = units.map((unit) => {
        const unitProposals = proposals.filter((item) => item.unitId === unit.unitId);
        return {
          unitId: unit.unitId,
          unitName: unit.unitName ?? unit.campusName ?? "Council",
          unitType: unit.unitType ?? "lsg",
          campusName: unit.campusName ?? null,
          proposals: unitProposals.length,
          approved: unitProposals.filter((item) => item.status === "approved").length,
          pending: unitProposals.filter((item) => isPendingProposal(item.status)).length,
          allocated: asNumber(unit.allocated),
          spent: asNumber(unit.spent),
          remaining: asNumber(unit.remainingAllocation),
        };
      });
      const allocated = asNumber(period?.allocatedTotal);

      return NextResponse.json({
        ok: true,
        scope: "organization",
        periods,
        period,
        totals: {
          proposals: proposals.length,
          approved: proposals.filter((item) => item.status === "approved").length,
          pending: proposals.filter((item) => isPendingProposal(item.status)).length,
          events: events.length,
          upcomingEvents: upcoming.length,
          budgetTotal: asNumber(period?.totalAmount),
          allocated,
          spent: asNumber(period?.spentTotal),
          utilization: allocated > 0 ? Math.round((asNumber(period?.spentTotal) / allocated) * 100) : 0,
          requests: budgets.length,
          pendingRequests: budgets.filter((item) => isPendingRequest(item.status)).length,
          unreadNotifications: unreadCount,
        },
        councils,
        upcomingEvents: upcoming.slice(0, 5),
        recentProposals: proposals.slice(0, 5),
      });
    }

    if (unitsRes.reason !== "forbidden") {
      return NextResponse.json({ ok: false, message: messageFor(unitsRes.reason) }, { status: 400 });
    }

    // LSG accounts cannot read the university pool. Their budget tile comes
    // from the council-scoped dashboard rather than a hard zero.
    const [lsgBudgetRes, budgetRequestsRes] = await Promise.all([
      callRpc<RpcResult & LsgBudget>("lsg_budget_dashboard", { p_session_token: token }),
      callRpc<RpcResult & { budgets?: BudgetRequest[] }>("list_unit_budget_requests", {
        p_session_token: token,
        p_unit_id: null,
        p_period_id: period?.id ?? null,
      }),
    ]);
    if (!lsgBudgetRes.ok) {
      return NextResponse.json({ ok: false, message: messageFor(lsgBudgetRes.reason) }, { status: 400 });
    }

    const ownProposals = proposals.filter((item) => item.status !== "draft");
    const allocated = asNumber(lsgBudgetRes.allocated);
    const spent = asNumber(lsgBudgetRes.spent ?? lsgBudgetRes.totalSpent);
    const budgets = budgetRequestsRes.ok ? budgetRequestsRes.budgets ?? [] : [];

    return NextResponse.json({
      ok: true,
      scope: "unit",
      periods,
      period,
      totals: {
        proposals: ownProposals.length,
        approved: ownProposals.filter((item) => item.status === "approved").length,
        pending: ownProposals.filter((item) => isPendingProposal(item.status)).length,
        events: events.length,
        upcomingEvents: upcoming.length,
        budgetTotal: allocated,
        allocated,
        spent,
        utilization: allocated > 0 ? Math.round((spent / allocated) * 100) : 0,
        requests: asNumber(lsgBudgetRes.requestCount ?? budgets.length),
        pendingRequests: budgets.filter((item) => isPendingRequest(item.status)).length,
        unreadNotifications: unreadCount,
      },
      councils: [],
      upcomingEvents: upcoming.slice(0, 5),
      recentProposals: ownProposals.slice(0, 5),
    });
  } catch (error) {
    console.error("[overview]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
