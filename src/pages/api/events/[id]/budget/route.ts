import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

type Item = { label?: string; quantity?: number | string; unitCost?: number | string; unit_cost?: number | string };

type Body = { title?: string; justification?: string; items?: Item[] };

/**
 * Files a budget request against an event. USG approves it later through the
 * budget review RPC, so an event can carry its own line-item request.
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
    return NextResponse.json({ ok: false, message: "Give the budget request a name." }, { status: 400 });
  }

  const items = Array.isArray(body.items)
    ? body.items
        .map((item) => ({
          label: String(item.label ?? "").trim(),
          quantity: Number(item.quantity ?? 0),
          unit_cost: Number(item.unitCost ?? item.unit_cost ?? 0),
        }))
        .filter((item) => item.label && item.quantity > 0)
    : [];

  if (items.length === 0) {
    return NextResponse.json({ ok: false, message: "Add at least one budget line." }, { status: 400 });
  }

  try {
    const res = await callRpc<RpcResult & { budgetId?: string; requestedTotal?: number }>(
      "submit_event_budget",
      {
        p_session_token: token,
        p_event_id: id,
        p_title: title,
        p_justification: (body.justification ?? "").trim(),
        p_items: items,
      },
    );
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      budgetId: res.budgetId,
      requestedTotal: res.requestedTotal,
    });
  } catch (error) {
    console.error("[events:budget]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
