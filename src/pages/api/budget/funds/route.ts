import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = {
  periodId?: string;
  unitId?: string;
  amount?: number | string;
  spendFrom?: string | null;
  spendTo?: string | null;
  note?: string;
  eventId?: string | null;
};

/** Lists itemized fund allocations for a period. USG only. */
export async function GET(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const periodId = new URL(request.url).searchParams.get("periodId");
  try {
    const res = await callRpc<RpcResult & Record<string, unknown>>("list_budget_fund_allocations", {
      p_session_token: token,
      p_period_id: periodId,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    let events: unknown[] = [];
    try {
      const ev = await callRpc<RpcResult & { events?: unknown[] }>("list_budget_fund_events", {
        p_session_token: token,
      });
      if (ev.ok) events = ev.events ?? [];
    } catch {
      // The ledger is still usable if the event lookup is temporarily down.
    }
    return NextResponse.json({
      ok: true,
      periodId: res.periodId,
      totalPool: res.totalPool ?? 0,
      allocatedTotal: res.allocatedTotal ?? 0,
      unallocated: res.unallocated ?? 0,
      scopeFrom: res.scopeFrom ?? null,
      scopeTo: res.scopeTo ?? null,
      events,
      entries: res.entries ?? [],
      unitTotals: res.unitTotals ?? [],
    });
  } catch (error) {
    console.error("[budget:funds:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

/** Adds one allocation tranche (optional spend window). USG only. */
export async function POST(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  let body: Body = {};
  try {
    body = (await request.json()) as Body;
  } catch {
    body = {};
  }
  const amount = Number(body.amount ?? 0);
  if (!body.periodId || !body.unitId || !Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_amount") }, { status: 400 });
  }
  try {
    const res = await callRpc<RpcResult & { id?: string; allocatedTotal?: number }>(
      "add_budget_fund_allocation_v2",
      {
        p_session_token: token,
        p_period_id: body.periodId,
        p_unit_id: body.unitId,
        p_amount: amount,
        p_spend_from: body.spendFrom || null,
        p_spend_to: body.spendTo || null,
        p_note: (body.note ?? "").trim(),
        p_event_id: body.eventId || null,
      },
    );
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, id: res.id, allocatedTotal: res.allocatedTotal });
  } catch (error) {
    console.error("[budget:funds:add]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

/** Removes one tranche and returns its amount to the pool. USG only. */
export async function DELETE(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const id = new URL(request.url).searchParams.get("id");
  if (!id) return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  try {
    const res = await callRpc<RpcResult>("delete_budget_fund_allocation", {
      p_session_token: token,
      p_entry_id: id,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[budget:funds:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
