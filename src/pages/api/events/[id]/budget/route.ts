import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";
import { resolveWorkspaceRole } from "@/lib/auth/workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

type Item = { label?: string; quantity?: number | string; unitCost?: number | string; unit_cost?: number | string };

type Body = { title?: string; justification?: string; items?: Item[] };

type BudgetItem = {
  id?: string;
  label?: string;
  quantity?: number | string;
  unitCost?: number | string;
  subtotal?: number | string;
};

type BudgetRequest = {
  id?: string;
  eventId?: string | null;
  eventTitle?: string | null;
  eventDate?: string | null;
  title?: string | null;
  justification?: string | null;
  status?: string | null;
  unitId?: string | null;
  unitName?: string | null;
  requestedTotal?: number;
  approvedTotal?: number | null;
  decisionRemark?: string | null;
  createdAt?: string | null;
  items?: BudgetItem[];
};

type BudgetDetailResult = RpcResult & Partial<BudgetRequest>;
type BudgetListResult = RpcResult & { budgets?: Array<{ id?: string; eventId?: string }> };
type SubmitResult = RpcResult & {
  id?: string;
  budgetId?: string;
  eventId?: string;
  requestedTotal?: number;
};

/** A trigger rejection is an exception, not an `{ ok: false }` RPC answer. */
function isPeriodClosed(error: unknown): boolean {
  const text = error instanceof Error ? error.message : String(error);
  return /period_closed/i.test(text);
}

function failure(error: unknown, context: string) {
  console.error(`[${context}]`, error);
  if (isPeriodClosed(error)) {
    return NextResponse.json({ ok: false, message: messageFor("period_closed") }, { status: 400 });
  }
  return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
}

/** Reads the request already attached to this event, if the caller may see it. */
export async function GET(_request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;

  try {
    const list = await callRpc<BudgetListResult>("list_budgets", { p_session_token: token });
    if (!list.ok) {
      return NextResponse.json({ ok: false, message: messageFor(list.reason) }, { status: 400 });
    }

    const match = (list.budgets ?? []).find((budget) => budget.eventId === id);
    if (!match?.id) return NextResponse.json({ ok: true, request: null });

    const detail = await callRpc<BudgetDetailResult>("budget_detail", {
      p_session_token: token,
      p_budget_id: match.id,
    });
    if (!detail.ok) {
      return NextResponse.json({ ok: false, message: messageFor(detail.reason) }, { status: 400 });
    }

    const items = Array.isArray(detail.items) ? detail.items : [];
    return NextResponse.json({
      ok: true,
      request: {
        id: detail.id ?? match.id,
        eventId: detail.eventId ?? id,
        eventTitle: detail.eventTitle ?? null,
        eventDate: detail.eventDate ?? null,
        title: detail.title ?? "",
        justification: detail.justification ?? null,
        status: detail.status ?? null,
        unitId: detail.unitId ?? null,
        unitName: detail.unitName ?? null,
        requestedTotal: Number(detail.requestedTotal ?? 0),
        approvedTotal: detail.approvedTotal ?? null,
        decisionRemark: detail.decisionRemark ?? null,
        createdAt: detail.createdAt ?? null,
        items,
      } satisfies BudgetRequest,
    });
  } catch (error) {
    return failure(error, "events:budget:get");
  }
}

/**
 * Files a budget request against an event. USG uses the organization-scoped
 * wrapper; an LSG keeps the unit-scoped path so the ask lands on its own ledger.
 * USG approves the request later through the budget review RPC.
 */
export async function POST(request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;

  let body: Body = {};
  try {
    body = (await request.json()) as Body;
  } catch {
    body = {};
  }

  const title = (body.title ?? "").trim();
  if (title.length < 4) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_title") }, { status: 400 });
  }

  const items = (Array.isArray(body.items) ? body.items : [])
    .map((item) => ({
      label: String(item.label ?? "").trim(),
      quantity: Number(item.quantity ?? 0),
      unit_cost: Number(item.unitCost ?? item.unit_cost ?? 0),
    }))
    .filter((item) => item.label && Number.isFinite(item.quantity) && item.quantity > 0 &&
      Number.isFinite(item.unit_cost) && item.unit_cost >= 0);

  if (items.length === 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_items") }, { status: 400 });
  }

  try {
    const role = await resolveWorkspaceRole(token);
    if (!role) {
      return NextResponse.json({ ok: false, message: "Your workspace could not be resolved." }, { status: 403 });
    }

    const rpcName = role.side === "usg" ? "public_submit_event_budget" : "submit_event_budget";
    const res = await callRpc<SubmitResult>(rpcName, {
      p_session_token: token,
      p_event_id: id,
      p_title: title,
      p_justification: (body.justification ?? "").trim(),
      p_items: items,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      budgetId: res.id ?? res.budgetId,
      requestedTotal: res.requestedTotal,
      eventId: res.eventId ?? id,
    });
  } catch (error) {
    return failure(error, "events:budget");
  }
}
