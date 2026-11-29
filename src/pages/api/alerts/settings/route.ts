import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Settings = {
  verificationStuckDays: number;
  liquidationOverdueDays: number;
  upcomingDeadlineDays: number;
};

/** Get the organization's SLA alert thresholds. USG only. */
export async function GET() {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  try {
    const res = await callRpc<RpcResult & { settings?: Settings }>("get_alert_settings", {
      p_session_token: token,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, settings: res.settings });
  } catch (error) {
    console.error("[alerts:settings]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

type Body = {
  verificationStuckDays?: number;
  liquidationOverdueDays?: number;
  upcomingDeadlineDays?: number;
};

/** Update the organization's SLA alert thresholds. USG only. */
export async function PATCH(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  let body: Body = {};
  try {
    body = (await request.json()) as Body;
  } catch {
    body = {};
  }

  const stuck = Number(body.verificationStuckDays ?? 5);
  const overdue = Number(body.liquidationOverdueDays ?? 7);
  const upcoming = Number(body.upcomingDeadlineDays ?? 3);
  if (!Number.isFinite(stuck) || stuck < 1 || stuck > 90) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  if (!Number.isFinite(overdue) || overdue < 1 || overdue > 180) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  if (!Number.isFinite(upcoming) || upcoming < 1 || upcoming > 90) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }

  try {
    const res = await callRpc<RpcResult>("set_alert_settings", {
      p_session_token: token,
      p_verification_stuck_days: stuck,
      p_liquidation_overdue_days: overdue,
      p_upcoming_deadline_days: upcoming,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      settings: { verificationStuckDays: stuck, liquidationOverdueDays: overdue, upcomingDeadlineDays: upcoming },
    });
  } catch (error) {
    console.error("[alerts:settings]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
