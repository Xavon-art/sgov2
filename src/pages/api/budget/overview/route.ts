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

type PeriodsResult = RpcResult & { periods?: Period[] };
type UnitsResult = RpcResult & { units?: unknown[]; periodId?: string };
type BudgetsResult = RpcResult & { budgets?: unknown[] };
type LsgResult = RpcResult & {
  period?: Period | null;
  totalSpent?: number;
  allocated?: number;
  approved?: number;
  committed?: number;
  remaining?: number;
  remainingApproved?: number;
  requestCount?: number;
  approvedCount?: number;
};

type UnitOverviewResult = RpcResult & {
  unitId?: string;
  allocated?: number;
  requested?: number;
  approved?: number;
  spent?: number;
  committed?: number;
  remainingAllocation?: number;
  remainingApproved?: number;
  requestCount?: number;
};

/**
 * One role-aware snapshot for the budget page.
 * USG gets the pool, per-council allocations and every request.
 * LSG gets its own allocation, requests and expenses.
 */
export async function GET(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  const url = new URL(request.url);
  const requestedPeriod = url.searchParams.get("periodId");

  try {
    const periodsRes = await callRpc<PeriodsResult>("list_budget_periods", { p_session_token: token });
    if (!periodsRes.ok) {
      return NextResponse.json({ ok: false, message: messageFor(periodsRes.reason) }, { status: 400 });
    }
    const periods = periodsRes.periods ?? [];
    const period =
      periods.find((item) => item.id === requestedPeriod) ??
      periods.find((item) => item.isDefault) ??
      periods[0] ??
      null;

    // USG-only RPC: a forbidden answer means this is an LSG account.
    const unitsRes = await callRpc<UnitsResult>("list_budget_units", {
      p_session_token: token,
      p_period_id: period?.id ?? null,
    });

    // Any other failure means the USG office has no usable period yet.
    if (!unitsRes.ok && unitsRes.reason !== "forbidden") {
      return NextResponse.json({
        ok: true,
        scope: "organization",
        periods,
        period,
        units: [],
        budgets: [],
        summary: {
          totalAmount: period?.totalAmount ?? 0,
          allocatedTotal: period?.allocatedTotal ?? 0,
          committedTotal: period?.committedTotal ?? 0,
          spentTotal: period?.spentTotal ?? 0,
          remaining: Math.max(0, (period?.totalAmount ?? 0) - (period?.allocatedTotal ?? 0)),
          requestCount: 0,
          pendingCount: 0,
          approvedCount: 0,
        },
      });
    }

    if (unitsRes.ok) {
      const budgetsRes = await callRpc<BudgetsResult>("list_budget_requests_filtered", {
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
      const budgets = (budgetsRes.budgets ?? []) as Array<{ status?: string }>;
      const pendingCount = budgets.filter((item) => item.status === "under_review").length;
      const approvedCount = budgets.filter((item) => item.status === "approved").length;
      return NextResponse.json({
        ok: true,
        scope: "organization",
        periods,
        period,
        units: unitsRes.units ?? [],
        budgets,
        summary: {
          totalAmount: period?.totalAmount ?? 0,
          allocatedTotal: period?.allocatedTotal ?? 0,
          committedTotal: period?.committedTotal ?? 0,
          spentTotal: period?.spentTotal ?? 0,
          remaining: Math.max(0, (period?.totalAmount ?? 0) - (period?.allocatedTotal ?? 0)),
          requestCount: period?.requestCount ?? budgets.length,
          pendingCount,
          approvedCount,
        },
      });
    }

    const dashboard = await callRpc<LsgResult>("lsg_budget_dashboard", { p_session_token: token });
    if (!dashboard.ok) {
      return NextResponse.json({ ok: false, message: messageFor(dashboard.reason) }, { status: 400 });
    }
    const overview = await callRpc<UnitOverviewResult>("get_unit_budget_overview", {
      p_session_token: token,
      p_unit_id: null,
      p_period_id: period?.id ?? null,
    });
    const budgetsRes = await callRpc<BudgetsResult>("list_unit_budget_requests", {
      p_session_token: token,
      p_unit_id: null,
      p_period_id: period?.id ?? null,
    });
    const expensesRes = await callRpc<BudgetsResult>("list_unit_budget_expenses", {
      p_session_token: token,
      p_unit_id: null,
      p_period_id: period?.id ?? null,
    });

    return NextResponse.json({
      ok: true,
      scope: "unit",
      periods,
      period,
      units: overview.ok
        ? [
            {
              unitId: overview.unitId,
              allocated: overview.allocated ?? 0,
              requested: overview.requested ?? 0,
              approved: overview.approved ?? 0,
              spent: overview.spent ?? 0,
              committed: overview.committed ?? 0,
              remainingAllocation: overview.remainingAllocation ?? 0,
              remainingApproved: overview.remainingApproved ?? 0,
            },
          ]
        : [],
      budgets: budgetsRes.ok ? budgetsRes.budgets ?? [] : [],
      expenses: expensesRes.ok ? (expensesRes as { expenses?: unknown[] }).expenses ?? [] : [],
      summary: {
        totalAmount: period?.totalAmount ?? dashboard.period?.totalAmount ?? 0,
        allocatedTotal: overview.ok ? overview.allocated ?? 0 : dashboard.allocated ?? 0,
        committedTotal: overview.ok ? overview.committed ?? 0 : dashboard.committed ?? 0,
        spentTotal: overview.ok ? overview.spent ?? 0 : dashboard.totalSpent ?? 0,
        remaining: overview.ok ? overview.remainingAllocation ?? 0 : dashboard.remaining ?? 0,
        requestCount: overview.ok ? overview.requestCount ?? 0 : dashboard.requestCount ?? 0,
        pendingCount: 0,
        approvedCount: budgetsRes.ok
          ? (budgetsRes.budgets ?? []).filter((item) => (item as { status?: string }).status === "approved").length
          : dashboard.approvedCount ?? 0,
      },
    });
  } catch (error) {
    console.error("[budget:overview]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
