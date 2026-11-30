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

type OverviewData = {
  ok: boolean;
  scope: "organization" | "unit";
  period: Period | null;
  totals: {
    proposals: number;
    approved: number;
    pending: number;
    events: number;
    upcomingEvents: number;
    budgetTotal: number;
    allocated: number;
    spent: number;
    utilization: number;
    requests: number;
    pendingRequests: number;
    unreadNotifications: number;
  };
  councils: CouncilCard[];
  upcomingEvents: EventItem[];
  recentProposals: Proposal[];
};

function todayStart(): Date {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date;
}

function isCancelled(event: EventItem): boolean {
  return Boolean(event.cancelledAt) || event.status === "cancelled";
}

/** Role-aware overview snapshot: budget, proposals, events, alerts in one call. */
export async function GET(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  const url = new URL(request.url);
  const requestedPeriod = url.searchParams.get("periodId");

  try {
    const [periodsRes, proposalsRes, eventsRes, unitsRes, notificationsRes] = await Promise.all([
      callRpc<RpcResult & { periods?: Period[] }>("list_budget_periods", { p_session_token: token }),
      callRpc<RpcResult & { proposals?: Proposal[] }>("list_proposals", { p_session_token: token }),
      callRpc<RpcResult & { events?: EventItem[] }>("list_events", { p_session_token: token }),
      callRpc<RpcResult & { units?: BudgetUnit[] }>("list_budget_units", {
        p_session_token: token,
        p_period_id: requestedPeriod,
      }),
      callRpc<RpcResult & { unreadCount?: number }>("unread_notification_count", {
        p_session_token: token,
      }),
    ]);

    if (!periodsRes.ok) return NextResponse.json({ ok: false, message: messageFor(periodsRes.reason) }, { status: 400 });
    if (!proposalsRes.ok) return NextResponse.json({ ok: false, message: messageFor(proposalsRes.reason) }, { status: 400 });
    if (!eventsRes.ok) return NextResponse.json({ ok: false, message: messageFor(eventsRes.reason) }, { status: 400 });

    const periods = periodsRes.periods ?? [];
    const period =
      periods.find((item) => item.id === requestedPeriod) ??
      periods.find((item) => item.isDefault) ??
      periods[0] ??
      null;
    const proposals = proposalsRes.proposals ?? [];
    const events = eventsRes.events ?? [];
    const unreadCount = notificationsRes.ok ? notificationsRes.unreadCount ?? 0 : 0;

    if (unitsRes.ok) {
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
          pending: unitProposals.filter((item) => item.status === "submitted" || item.status === "returned").length,
          allocated: Number(unit.allocated ?? 0),
          spent: Number(unit.spent ?? 0),
          remaining: Number(unit.remainingAllocation ?? 0),
        };
      });

      const totalAmount = Number(period?.totalAmount ?? 0);
      const allocated = Number(period?.allocatedTotal ?? 0);
      const spent = Number(period?.spentTotal ?? 0);
      const today = todayStart();
      const upcoming = events
        .filter((e) => !isCancelled(e))
        .filter((e) => new Date(`${e.eventDate.slice(0, 10)}T00:00:00`) >= today)
        .sort((a, b) => a.eventDate.localeCompare(b.eventDate));

      return NextResponse.json({
        ok: true,
        scope: "organization",
        period,
        totals: {
          proposals: proposals.length,
          approved: proposals.filter((p) => p.status === "approved").length,
          pending: proposals.filter((p) => p.status === "submitted" || p.status === "returned").length,
          events: events.length,
          upcomingEvents: upcoming.length,
          budgetTotal: totalAmount,
          allocated,
          spent,
          utilization: allocated > 0 ? Math.round((spent / allocated) * 100) : 0,
          requests: councils.reduce((sum, c) => sum + c.pending, 0),
          pendingRequests: councils.reduce((sum, c) => sum + c.pending, 0),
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

    const ownProposals = proposals.filter((p) => p.status !== "draft");
    const today = todayStart();
    const upcoming = events
      .filter((e) => !isCancelled(e))
      .filter((e) => new Date(`${e.eventDate.slice(0, 10)}T00:00:00`) >= today)
      .sort((a, b) => a.eventDate.localeCompare(b.eventDate));

    return NextResponse.json({
      ok: true,
      scope: "unit",
      period,
      totals: {
        proposals: ownProposals.length,
        approved: ownProposals.filter((p) => p.status === "approved").length,
        pending: ownProposals.filter((p) => p.status === "submitted" || p.status === "returned").length,
        events: events.length,
        upcomingEvents: upcoming.length,
        budgetTotal: Number(period?.totalAmount ?? 0),
        allocated: 0,
        spent: 0,
        utilization: 0,
        requests: ownProposals.filter((p) => p.status === "submitted" || p.status === "returned").length,
        pendingRequests: ownProposals.filter((p) => p.status === "submitted" || p.status === "returned").length,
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
