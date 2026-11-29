import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Item = { label?: string; quantity?: number | string; unitCost?: number | string };

type CreateBody = {
  unitId?: string;
  periodId?: string;
  title?: string;
  justification?: string;
  items?: Item[];
  eventId?: string | null;
  proposalId?: string | null;
};

/** Lists the signed-in council's requests, or every request for USG. */
export async function GET(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  const url = new URL(request.url);
  const periodId = url.searchParams.get("periodId");
  const unitId = url.searchParams.get("unitId");

  try {
    const usg = await callRpc<RpcResult & { budgets?: unknown[] }>("list_budget_requests_filtered", {
      p_session_token: token,
      p_period_id: periodId,
      p_campus: null,
      p_unit_type: null,
      p_unit_id: unitId,
      p_status: null,
    });

    if (usg.ok) {
      return NextResponse.json({ ok: true, scope: "organization", requests: usg.budgets ?? [] });
    }

    const lsg = await callRpc<RpcResult & { budgets?: unknown[] }>("list_unit_budget_requests", {
      p_session_token: token,
      p_unit_id: unitId,
      p_period_id: periodId,
    });
    if (!lsg.ok) {
      return NextResponse.json({ ok: false, message: messageFor(lsg.reason) }, { status: 400 });
    }
    return NextResponse.json({ ok: true, scope: "unit", requests: lsg.budgets ?? [] });
  } catch (error) {
    console.error("[budget:requests:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

/** Files a new budget request against a council's allocation. LSG only. */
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

  const items = (body.items ?? [])
    .filter((item) => (item.label ?? "").trim().length > 0)
    .map((item) => ({
      label: (item.label ?? "").trim(),
      quantity: Number(item.quantity ?? 1),
      unitCost: Number(item.unitCost ?? 0),
    }));
  if (items.length === 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  if (items.some((item) => !Number.isFinite(item.quantity) || item.quantity <= 0 || !Number.isFinite(item.unitCost) || item.unitCost < 0)) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_amount") }, { status: 400 });
  }
  if (body.eventId && body.proposalId) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }

  try {
    const res = await callRpc<RpcResult & { budgetId?: string; requestedTotal?: number; unitId?: string }>(
      "submit_unit_budget_request",
      {
        p_session_token: token,
        p_unit_id: body.unitId || null,
        p_period_id: body.periodId || null,
        p_title: title,
        p_justification: (body.justification ?? "").trim(),
        p_items: items,
        p_event_id: body.eventId || null,
        p_proposal_id: body.proposalId || null,
      },
    );
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      budgetId: res.budgetId,
      requestedTotal: res.requestedTotal,
      unitId: res.unitId,
    });
  } catch (error) {
    console.error("[budget:requests:create]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
