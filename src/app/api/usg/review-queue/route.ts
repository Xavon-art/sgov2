import { NextResponse } from "next/server";
import { callRpc } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { currentAccount, readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind === "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }

  const url = new URL(request.url);
  const status = url.searchParams.get("status") ?? "";
  const campus = url.searchParams.get("campus") ?? "";
  const unitId = url.searchParams.get("unitId");
  const dueFrom = url.searchParams.get("dueFrom");
  const dueTo = url.searchParams.get("dueTo");
  const overdue = url.searchParams.get("overdue") === "true";
  const late = url.searchParams.get("late") === "true";

  try {
    const res = await callRpc<unknown>("list_review_queue", {
      p_session_token: token,
      p_status: status || null,
      p_campus: campus || null,
      p_unit_id: unitId || null,
      p_due_from: dueFrom || null,
      p_due_to: dueTo || null,
      p_overdue: overdue,
      p_late: late,
    });

    if (Array.isArray(res)) {
      return NextResponse.json({ ok: true, items: res });
    }
    if (res && typeof res === "object" && "ok" in (res as object) && !(res as { ok: boolean }).ok) {
      return NextResponse.json(
        { ok: false, message: messageFor((res as { reason?: string }).reason) },
        { status: 400 },
      );
    }
    return NextResponse.json({ ok: true, items: Array.isArray(res) ? res : [] });
  } catch (error) {
    console.error("[usg:review-queue]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
