import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { currentAccount, readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function isUsg(account: { accountKind: string } | null): boolean {
  return Boolean(account && account.accountKind !== "lsg");
}

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const account = await currentAccount();
  if (!account) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const { id } = await ctx.params;

  try {
    const res = await callRpc<RpcResult & Record<string, unknown>>("task_detail", {
      p_session_token: token,
      p_task_id: id,
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    }

    if (!isUsg(account)) {
      try {
        const list = await callRpc<unknown>("list_unit_tasks", {
          p_session_token: token,
          p_status: null,
          p_due_from: null,
          p_due_to: null,
          p_overdue: false,
          p_search: null,
        });
        let openedByUsgAt: string | null = null;
        if (Array.isArray(list)) {
          const row = (list as Array<Record<string, unknown>>).find(
            (r: Record<string, unknown>) => r?.task_id === id || r?.taskId === id,
          );
          openedByUsgAt =
            (row?.opened_by_usg_at as string | null) ??
            (row?.openedByUsgAt as string | null) ??
            null;
        }
        if (openedByUsgAt) {
          const task = (res.task as Record<string, unknown>) ?? {};
          task.openedByUsgAt = openedByUsgAt;
          res.task = task;
          res.openedByUsgAt = openedByUsgAt;
          if (Array.isArray(res.assignments)) {
            res.assignments = (res.assignments as Array<Record<string, unknown>>).map((a) => {
              if (a.unitId === account.unitId || a.mine === true) {
                return { ...a, openedByUsgAt };
              }
              return a;
            });
          }
        }
      } catch {
        // ignore merge failures
      }
    }

    return NextResponse.json(res);
  } catch (error) {
    console.error("[tasks:detail]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
