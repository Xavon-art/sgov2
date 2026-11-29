import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

type Body = {
  label?: string;
  startsOn?: string;
  endsOn?: string;
  totalAmount?: number | string;
  status?: string;
};

/** Updates a pool period. The pool cannot fall below what is already allocated. */
export async function PATCH(request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;

  let body: Body = {};
  try {
    body = (await request.json()) as Body;
  } catch {
    body = {};
  }

  const label = (body.label ?? "").trim();
  if (!label) return NextResponse.json({ ok: false, message: messageFor("invalid_title") }, { status: 400 });
  if (!body.startsOn || !body.endsOn) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_dates") }, { status: 400 });
  }
  const totalAmount = Number(body.totalAmount ?? 0);
  if (!Number.isFinite(totalAmount) || totalAmount < 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_amount") }, { status: 400 });
  }

  try {
    const res = await callRpc<RpcResult>("update_budget_period", {
      p_session_token: token,
      p_period_id: id,
      p_label: label,
      p_starts_on: body.startsOn,
      p_ends_on: body.endsOn,
      p_total_amount: totalAmount,
      p_status: body.status || "open",
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[budget:periods:update]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
