import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { currentAccount, readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isUsg(account: { accountKind: string } | null): boolean {
  return Boolean(account && account.accountKind !== "lsg");
}

export async function GET(request: Request) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const account = await currentAccount();
  if (!account) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  const url = new URL(request.url);

  try {
    if (isUsg(account)) {
      const res = await callRpc<RpcResult & { tasks?: unknown; scope?: string }>("list_tasks", {
        p_session_token: token,
      });
      if (!res.ok) {
        return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
      }
      const rows = Array.isArray(res.tasks) ? res.tasks : [];
      // The RPC counts only the legacy `done` status. This module uses
      // `under_review` / `approved`, so derive the submitted count from the
      // assignment statuses the card actually displays.
      const tasks = rows.map((row: any) => {
        const assignments = Array.isArray(row?.assignments) ? row.assignments : [];
        const submitted = assignments.filter(
          (a: any) => !["draft", "pending"].includes(String(a?.status ?? "").toLowerCase()),
        ).length;
        return {
          ...row,
          doneUnits: submitted,
          totalUnits: assignments.length || Number(row?.totalUnits ?? 0),
        };
      });
      return NextResponse.json({ ok: true, scope: res.scope ?? "organization", tasks });
    }

    const status = url.searchParams.get("status") ?? "";
    const dueFrom = url.searchParams.get("dueFrom");
    const dueTo = url.searchParams.get("dueTo");
    const overdue = url.searchParams.get("overdue") === "true";
    const search = url.searchParams.get("search") ?? "";

    const res = await callRpc<unknown>("list_unit_tasks", {
      p_session_token: token,
      p_status: status || null,
      p_due_from: dueFrom || null,
      p_due_to: dueTo || null,
      p_overdue: overdue,
      p_search: search || null,
    });

    if (Array.isArray(res)) {
      return NextResponse.json({ ok: true, tasks: res });
    }
    if (res && typeof res === "object" && "ok" in res && !(res as { ok: boolean }).ok) {
      return NextResponse.json(
        { ok: false, message: messageFor((res as { reason?: string }).reason) },
        { status: 400 },
      );
    }
    return NextResponse.json({ ok: true, tasks: Array.isArray(res) ? res : [] });
  } catch (error) {
    console.error("[tasks:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const account = await currentAccount();
  if (!account || !isUsg(account)) {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request body." }, { status: 400 });
  }

  const unitIds = Array.isArray(body.unitIds) ? body.unitIds : null;
  if (!unitIds || unitIds.length === 0) {
    return NextResponse.json({ ok: false, message: "Choose at least one unit." }, { status: 400 });
  }
  for (const u of unitIds) {
    if (typeof u !== "string" || !/^[0-9a-f-]{36}$/i.test(u)) {
      return NextResponse.json({ ok: false, message: "Choose valid units." }, { status: 400 });
    }
  }

  const requirements = Array.isArray(body.requirements) ? body.requirements : [];

  try {
    const res = await callRpc<RpcResult & { taskId?: string; assignedUnits?: number; requirements?: number }>(
      "create_task_draft",
      {
        p_session_token: token,
        p_title: String(body.title ?? ""),
        p_details: String(body.details ?? ""),
        p_due_date: body.dueDate ?? null,
        p_due_time: body.dueTime ?? null,
        p_due_timezone: body.dueTimezone ?? null,
        p_priority: body.priority ?? "normal",
        p_auto_close: Boolean(body.autoClose),
        p_unit_ids: unitIds,
        p_requirements: requirements,
      },
    );
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    }
    return NextResponse.json({ ok: true, taskId: res.taskId, assignedUnits: res.assignedUnits, requirements: res.requirements });
  } catch (error) {
    console.error("[tasks:create]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
