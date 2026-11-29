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
  note?: string;
};

/** Sets one council's allocation inside a pool period. USG only. */
export async function POST(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  let body: Body = {};
  try {
    body = (await request.json()) as Body;
  } catch {
    body = {};
  }

  if (!body.periodId || !body.unitId) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  const amount = Number(body.amount ?? 0);
  if (!Number.isFinite(amount) || amount < 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_amount") }, { status: 400 });
  }
  const note = (body.note ?? "").trim();
  if (note.length < 2) {
    return NextResponse.json({ ok: false, message: messageFor("remark_required") }, { status: 400 });
  }

  try {
    const res = await callRpc<RpcResult & { allocatedAmount?: number; previousAmount?: number }>(
      "set_budget_allocation",
      {
        p_session_token: token,
        p_period_id: body.periodId,
        p_unit_id: body.unitId,
        p_amount: amount,
        p_note: note,
      },
    );
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      allocatedAmount: res.allocatedAmount,
      previousAmount: res.previousAmount,
    });
  } catch (error) {
    console.error("[budget:allocations:set]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

type BulkBody = { periodId?: string; note?: string; items?: Array<{ unitId?: string; amount?: number | string }> };

/** Sets several council allocations in one pass. USG only. */
export async function PUT(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  let body: BulkBody = {};
  try {
    body = (await request.json()) as BulkBody;
  } catch {
    body = {};
  }

  if (!body.periodId || !Array.isArray(body.items) || body.items.length === 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  const note = (body.note ?? "").trim();
  if (note.length < 2) {
    return NextResponse.json({ ok: false, message: messageFor("remark_required") }, { status: 400 });
  }
  const items = body.items
    .filter((item) => item.unitId)
    .map((item) => ({ unitId: item.unitId, amount: Number(item.amount ?? 0) }));
  if (items.length === 0 || items.some((item) => !Number.isFinite(item.amount) || item.amount < 0)) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_amount") }, { status: 400 });
  }

  try {
    const res = await callRpc<RpcResult & { updated?: number }>("bulk_set_budget_allocations", {
      p_session_token: token,
      p_period_id: body.periodId,
      p_items: items,
      p_note: note,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, updated: res.updated });
  } catch (error) {
    console.error("[budget:allocations:bulk]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
