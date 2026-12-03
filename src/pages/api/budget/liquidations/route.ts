import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = {
  periodId?: string;
  unitId?: string;
  self?: boolean;
  title?: string;
  note?: string;
  amount?: number | string;
  dueOn?: string | null;
};

/** Lists liquidations visible to the caller (USG: all; LSG: own + approved). */
export async function GET(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const periodId = new URL(request.url).searchParams.get("periodId");
  try {
    const res = await callRpc<RpcResult & { liquidations?: unknown[]; isUsg?: boolean }>(
      "list_budget_liquidations",
      { p_session_token: token, p_period_id: periodId },
    );
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      periodId: (res as { periodId?: string }).periodId,
      isUsg: res.isUsg === true,
      liquidations: res.liquidations ?? [],
    });
  } catch (error) {
    console.error("[budget:liquidations:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

/** A council/USG files its own liquidation, or USG requests one from a council. */
export async function POST(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  let body: Body = {};
  try {
    body = (await request.json()) as Body;
  } catch {
    body = {};
  }
  const title = (body.title ?? "").trim();
  const self = body.self === true;
  if ((!self && !body.unitId) || title.length < 4) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_title") }, { status: 400 });
  }
  const amount = Number(body.amount ?? 0);
  if (!Number.isFinite(amount) || amount < 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_amount") }, { status: 400 });
  }
  try {
    const res = await callRpc<RpcResult & { id?: string; status?: string }>(
      self ? "create_self_budget_liquidation" : "create_budget_liquidation",
      {
        p_session_token: token,
        p_period_id: body.periodId || null,
        p_unit_id: body.unitId ?? null,
        p_title: title,
        p_note: (body.note ?? "").trim(),
        p_amount: amount,
        p_due_on: body.dueOn || null,
      },
    );
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, id: res.id, status: res.status });
  } catch (error) {
    console.error("[budget:liquidations:create]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
