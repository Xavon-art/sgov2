import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = {
  periodId?: string;
  amount?: number | string;
  note?: string;
  spendFrom?: string | null;
  spendTo?: string | null;
};

export async function GET(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const periodId = new URL(request.url).searchParams.get("periodId");
  try {
    const res = await callRpc<RpcResult & { deposits?: unknown[] }>("list_budget_pool_deposits", {
      p_session_token: token,
      p_period_id: periodId,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, periodId: (res as { periodId?: string }).periodId, deposits: res.deposits ?? [] });
  } catch (error) {
    console.error("[budget:deposits:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function DELETE(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  let body: Body & { reason?: string } = {};
  try {
    body = (await request.json()) as Body & { reason?: string };
  } catch {
    body = {};
  }
  const reason = (body.reason ?? "").trim();
  if (!body.periodId || reason.length < 5) {
    return NextResponse.json(
      { ok: false, message: "Pick the period and write a reason of at least 5 characters." },
      { status: 400 },
    );
  }
  try {
    const res = await callRpc<RpcResult & { amount?: number; count?: number }>("drain_all_budget_pool_deposits", {
      p_session_token: token,
      p_period_id: body.periodId,
      p_reason: reason,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, amount: res.amount, count: res.count });
  } catch (error) {
    console.error("[budget:deposits:drain-all]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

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
  if (!body.periodId || !Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_amount") }, { status: 400 });
  }
  try {
    const res = await callRpc<RpcResult & { id?: string; totalAmount?: number }>("add_budget_pool_deposit", {
      p_session_token: token,
      p_period_id: body.periodId,
      p_amount: amount,
      p_note: (body.note ?? "").trim(),
      p_spend_from: body.spendFrom || null,
      p_spend_to: body.spendTo || null,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, id: res.id, totalAmount: res.totalAmount });
  } catch (error) {
    console.error("[budget:deposits:add]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
