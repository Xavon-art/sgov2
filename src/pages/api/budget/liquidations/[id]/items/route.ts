import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

type ItemBody = {
  label?: string;
  quantity?: number | string;
  unitCost?: number | string;
};

type Body = { items?: ItemBody[] };

const MAX_ITEMS = 100;

/**
 * Replaces the council's itemized expense list. The database recomputes the
 * report amount from the rows, and only the council that owns the report (or
 * the USG office for its own report) may call this.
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

  const items = Array.isArray(body.items) ? body.items : [];
  if (items.length > MAX_ITEMS) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }

  const cleaned = items.map((item) => ({
    label: String(item.label ?? "").trim(),
    quantity: Number(item.quantity ?? 1),
    unitCost: Number(item.unitCost ?? 0),
  }));

  const invalid = cleaned.some(
    (item) =>
      item.label.length < 1 ||
      item.label.length > 160 ||
      !Number.isFinite(item.quantity) ||
      item.quantity <= 0 ||
      !Number.isFinite(item.unitCost) ||
      item.unitCost < 0,
  );
  if (invalid) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }

  try {
    const res = await callRpc<RpcResult & { itemsTotal?: number; items?: number }>(
      "set_budget_liquidation_items",
      {
        p_session_token: token,
        p_liquidation_id: id,
        p_items: cleaned,
      },
    );
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, itemsTotal: res.itemsTotal ?? 0, items: res.items ?? cleaned.length });
  } catch (error) {
    console.error("[budget:liquidations:items]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
