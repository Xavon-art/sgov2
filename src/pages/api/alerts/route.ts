import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Task = { id: string; title: string; unitId?: string | null; status?: string | null; dueDate?: string | null; createdAt?: string | null };
type Unit = { id: string; name: string; unitType?: string | null };
type Notification = {
  id: string;
  kind: string;
  title: string;
  body?: string | null;
  link?: string | null;
  readAt?: string | null;
  createdAt: string;
};

const STUCK_CATEGORIES = new Set(["In Verification", "Verification Stuck", "stuck"]);

function formatDate(iso?: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  } catch {
    return iso;
  }
}

function daysOld(iso?: string | null): number {
  if (!iso) return 0;
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return 0;
  return Math.max(0, Math.floor((Date.now() - then) / 86_400_000));
}

function daysUntil(iso?: string | null): number {
  if (!iso) return Number.NaN;
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return Number.NaN;
  return Math.ceil((then - Date.now()) / 86_400_000);
}

/** Lists SLA alerts derived from real tasks, notifications, and unit data. */
export async function GET() {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  try {
    const [settingsRes, tasksRes, unitsRes, notificationsRes] = await Promise.all([
      callRpc<RpcResult & { settings?: { verificationStuckDays?: number; liquidationOverdueDays?: number; upcomingDeadlineDays?: number } }>("get_alert_settings", { p_session_token: token }),
      callRpc<RpcResult & { tasks?: Task[] }>("list_tasks", { p_session_token: token }),
      callRpc<RpcResult & { units?: Unit[] }>("unit_chart", { p_session_token: token }),
      callRpc<RpcResult & { notifications?: Notification[] }>("list_notifications", { p_session_token: token, p_limit: 100 }),
    ]);

    const settings = settingsRes.ok ? settingsRes.settings : undefined;
    const tasks = tasksRes.ok ? tasksRes.tasks ?? [] : [];
    const units = unitsRes.ok ? unitsRes.units ?? [] : [];
    const notifications = notificationsRes.ok ? notificationsRes.notifications ?? [] : [];

    const settingsResUsg = settingsRes.ok;
    const tasksResUsg = tasksRes.ok;
    const unitsResUsg = unitsRes.ok;
    const notificationsResUsg = notificationsRes.ok;

    // A forbidden answer from the USG-only settings RPC means this is an LSG account.
    if (!settingsResUsg && settingsRes.reason === "forbidden") {
      // LSG sees only its own unread notifications and tasks due soon.
      const ownNotifications = notifications
        .filter((n) => !n.readAt)
        .slice(0, 20)
        .map((n) => ({
          id: n.id,
          category: n.kind,
          severity: "medium",
          councilId: "",
          councilName: "",
          title: n.title,
          detail: n.body ?? "",
          linkPath: n.link ?? "",
          createdAt: n.createdAt,
        }));
      return NextResponse.json({
        ok: true,
        scope: "unit",
        alerts: ownNotifications,
        settings: {
          verificationStuckDays: 5,
          liquidationOverdueDays: 7,
          upcomingDeadlineDays: 3,
        },
        unreadCount: ownNotifications.length,
      });
    }

    if (!settingsResUsg) return NextResponse.json({ ok: false, message: messageFor(settingsRes.reason) }, { status: 400 });
    if (!tasksResUsg) return NextResponse.json({ ok: false, message: messageFor(tasksRes.reason) }, { status: 400 });
    if (!unitsResUsg) return NextResponse.json({ ok: false, message: messageFor(unitsRes.reason) }, { status: 400 });
    if (!notificationsResUsg) return NextResponse.json({ ok: false, message: messageFor(notificationsRes.reason) }, { status: 400 });

    const stuckDays = settings!.verificationStuckDays ?? 5;

    const unitById = new Map(units.map((u) => [u.id, u]));
    const unitName = (id?: string | null) => id ? (unitById.get(id)?.name ?? "") : "";

    const alerts: Array<{
      id: string;
      category: string;
      severity: "high" | "medium";
      councilId: string;
      councilName: string;
      title: string;
      detail: string;
      linkPath: string;
      createdAt: string;
    }> = [];

    for (const task of tasks) {
      const councilId = task.unitId ?? "";
      const councilName = unitName(task.unitId);

      if (STUCK_CATEGORIES.has(task.status ?? "")) {
        const age = daysOld(task.createdAt);
        if (age >= stuckDays) {
          alerts.push({
            id: `verif-${task.id}`,
            category: "verification_stuck",
            severity: age >= stuckDays * 2 ? "high" : "medium",
            councilId,
            councilName,
            title: "Verification stuck",
            detail: `"${task.title}" has been in verification for ${age} day${age === 1 ? "" : "s"}`,
            linkPath: `/app/verification/${task.id}`,
            createdAt: task.createdAt ?? "",
          });
        }
      }

      if (task.dueDate && !task.status) {
        const daysLeft = daysUntil(task.dueDate);
        const upcomingDays = settings!.upcomingDeadlineDays ?? 3;
        if (Number.isFinite(daysLeft) && daysLeft >= 1 && daysLeft <= upcomingDays) {
          alerts.push({
            id: `deadline-${task.id}`,
            category: "upcoming_deadline",
            severity: daysLeft <= 1 ? "high" : "medium",
            councilId,
            councilName,
            title: "Deadline approaching",
            detail: `"${task.title}" is due ${formatDate(task.dueDate)}`,
            linkPath: `/app/tasks/${task.id}`,
            createdAt: task.createdAt ?? "",
          });
        }
      }
    }

    // Unread notifications become advisories.
    for (const n of notifications) {
      if (n.readAt) continue;
      alerts.push({
        id: `notify-${n.id}`,
        category: "notification",
        severity: n.kind === "urgent" || n.kind === "critical" ? "high" : "medium",
        councilId: "",
        councilName: "",
        title: n.title,
        detail: n.body ?? "",
        linkPath: n.link || "",
        createdAt: n.createdAt,
      });
    }

    alerts.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "high" ? -1 : 1));

    return NextResponse.json({
      ok: true,
      scope: "organization",
      alerts,
      settings: settings!,
      unreadCount: alerts.filter((a) => a.category === "notification").length,
    });
  } catch (error) {
    console.error("[alerts:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
