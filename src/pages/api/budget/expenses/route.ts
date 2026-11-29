import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = {
  unitId?: string;
  requestId?: string;
  periodId?: string;
  amount?: number | string;
  description?: string;
  receiptFile?: string;
};

/** Lists recorded expenses for the signed-in council or the whole organization. */
export async function GET(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  const url = new URL(request.url);
  const periodId = url.searchParams.get("periodId");
  const unitId = url.searchParams.get("unitId");

  try {
    const usg = await callRpc<RpcResult & { expenses?: unknown[] }>("list_usg_expenses", {
      p_session_token: token,
      p_period_id: periodId,
    });
    if (usg.ok) {
      return NextResponse.json({ ok: true, scope: "organization", expenses: usg.expenses ?? [] });
    }

    const lsg = await callRpc<RpcResult & { expenses?: unknown[] }>("list_unit_budget_expenses", {
      p_session_token: token,
      p_unit_id: unitId,
      p_period_id: periodId,
    });
    if (!lsg.ok) {
      return NextResponse.json({ ok: false, message: messageFor(lsg.reason) }, { status: 400 });
    }
    return NextResponse.json({ ok: true, scope: "unit", expenses: lsg.expenses ?? [] });
  } catch (error) {
    console.error("[budget:expenses:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

/** Records spending against an approved request (LSG) or a direct USG expense. */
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
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_amount") }, { status: 400 });
  }
  const description = (body.description ?? "").trim();
  if (!description) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }

  try {
    if (body.requestId) {
      const res = await callRpc<RpcResult & { id?: string; actualSpent?: number; remaining?: number }>(
        "record_budget_expense_by_request",
        {
          p_session_token: token,
          p_request_id: body.requestId,
          p_amount: amount,
          p_description: description,
          p_receipt_file: body.receiptFile || null,
        },
      );
      if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
      return NextResponse.json({
        ok: true,
        id: res.id,
        actualSpent: res.actualSpent,
        remaining: res.remaining,
      });
    }

    const res = await callRpc<RpcResult & { id?: string }>("create_usg_expense", {
      p_session_token: token,
      p_period_id: body.periodId || null,
      p_amount: amount,
      p_description: description,
      p_receipt_file: body.receiptFile || null,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, id: res.id });
  } catch (error) {
    console.error("[budget:expenses:create]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
