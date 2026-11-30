import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";
import { resolveWorkspaceRole } from "@/lib/auth/workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Item = { label?: string; quantity?: number | string; unitCost?: number | string; unit_cost?: number | string };

type CreateBody = {
  unitId?: string;
  periodId?: string;
  title?: string;
  justification?: string;
  items?: Item[];
  eventId?: string | null;
  proposalId?: string | null;
};

type BudgetRow = {
  id?: string;
  eventId?: string | null;
  eventTitle?: string | null;
  eventDate?: string | null;
  [key: string]: unknown;
};

type BudgetListResult = RpcResult & { budgets?: BudgetRow[] };
type SubmitResult = RpcResult & {
  id?: string;
  budgetId?: string;
  requestedTotal?: number;
  unitId?: string;
  eventId?: string;
};

/** Every row keeps its event link so the budget page can show what it funds. */
function withEventLink(row: BudgetRow): BudgetRow {
  return {
    ...row,
    eventId: row.eventId ?? null,
    eventTitle: row.eventTitle ?? null,
    eventDate: row.eventDate ?? null,
  };
}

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

/** Lists the signed-in council's requests, or every request for USG. */
export async function GET(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  const url = new URL(request.url);
  const periodId = url.searchParams.get("periodId");
  const unitId = url.searchParams.get("unitId");

  try {
    const usg = await callRpc<BudgetListResult>("list_budget_requests_filtered", {
      p_session_token: token,
      p_period_id: periodId,
      p_campus: null,
      p_unit_type: null,
      p_unit_id: unitId,
      p_status: null,
    });

    if (usg.ok) {
      return NextResponse.json({
        ok: true,
        scope: "organization",
        requests: (usg.budgets ?? []).map(withEventLink),
      });
    }

    const lsg = await callRpc<BudgetListResult>("list_unit_budget_requests", {
      p_session_token: token,
      p_unit_id: unitId,
      p_period_id: periodId,
    });
    if (!lsg.ok) {
      return NextResponse.json({ ok: false, message: messageFor(lsg.reason) }, { status: 400 });
    }
    return NextResponse.json({
      ok: true,
      scope: "unit",
      requests: (lsg.budgets ?? []).map(withEventLink),
    });
  } catch (error) {
    return failure(error, "budget:requests:list");
  }
}

/** Files a new budget request; USG event asks use the organization wrapper. */
export async function POST(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  let body: CreateBody = {};
  try {
    body = (await request.json()) as CreateBody;
  } catch {
    body = {};
  }

  const title = (body.title ?? "").trim();
  if (title.length < 4) return NextResponse.json({ ok: false, message: messageFor("invalid_title") }, { status: 400 });

  // `budget_write_items` expects `unit_cost`; the camel-case key only exists on
  // the read side. Sending the wrong key silently produced an empty request.
  const items = (body.items ?? [])
    .filter((item) => (item.label ?? "").trim().length > 0)
    .map((item) => ({
      label: (item.label ?? "").trim(),
      quantity: Number(item.quantity ?? 1),
      unit_cost: Number(item.unitCost ?? item.unit_cost ?? 0),
    }));
  if (items.length === 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  if (items.some((item) => !Number.isFinite(item.quantity) || item.quantity <= 0 ||
    !Number.isFinite(item.unit_cost) || item.unit_cost < 0)) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_amount") }, { status: 400 });
  }
  if (body.eventId && body.proposalId) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }

  try {
    const role = await resolveWorkspaceRole(token);
    if (!role) {
      return NextResponse.json({ ok: false, message: "Your workspace could not be resolved." }, { status: 403 });
    }

    const usgEvent = role.side === "usg" && Boolean(body.eventId);
    const rpcName = usgEvent ? "public_submit_event_budget" : "submit_unit_budget_request";
    const args = usgEvent
      ? {
          p_session_token: token,
          p_event_id: body.eventId,
          p_title: title,
          p_justification: (body.justification ?? "").trim(),
          p_items: items,
        }
      : {
          p_session_token: token,
          p_unit_id: body.unitId || null,
          p_period_id: body.periodId || null,
          p_title: title,
          p_justification: (body.justification ?? "").trim(),
          p_items: items,
          p_event_id: body.eventId || null,
          p_proposal_id: body.proposalId || null,
        };

    const res = await callRpc<SubmitResult>(rpcName, args);
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      budgetId: res.id ?? res.budgetId,
      requestedTotal: res.requestedTotal,
      unitId: res.unitId,
      eventId: res.eventId ?? body.eventId ?? null,
    });
  } catch (error) {
    return failure(error, "budget:requests:create");
  }
}
