import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { currentAccount, readSessionToken } from "@/lib/auth/session";
import { resolveWorkspaceRole } from "@/lib/auth/workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Unit = { id: string; name: string; unitType: string };

type UnitChartResult = RpcResult & { units?: Unit[] };
type NotificationResult = RpcResult & { notifications?: unknown; unreadCount?: number };
type ProfileResult = RpcResult & {
  avatarPath?: string | null;
  profilePicture?: string | null;
  themeColor?: string | null;
  themeMode?: string | null;
};

/**
 * One authenticated read for the portal shell.
 *
 * The dashboard components are ported from the standalone USG/LSG app, but all
 * data still comes from the local `smartgov` security-definer functions. This
 * endpoint never accepts a unit, council, or organization id from the browser:
 * scope stays in `list_dashboard`, `unit_chart`, and `lsg_budget_dashboard`.
 */
export async function GET() {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  const account = await currentAccount();
  if (!account) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  const role = await resolveWorkspaceRole();
  if (!role) {
    return NextResponse.json({ ok: false, message: "Your workspace could not be resolved." }, { status: 403 });
  }

  async function read<T>(fn: string, args: Record<string, unknown>, fallback: T): Promise<T> {
    try {
      return await callRpc<T>(fn, args);
    } catch (error) {
      console.error(`[portal:session] ${fn} failed`, error);
      return fallback;
    }
  }

  const [dashboard, unitChart, notificationResult, profile, lockState] = await Promise.all([
    read<RpcResult>(
      "list_dashboard",
      { p_session_token: token },
      {
        ok: false,
        proposals: [],
        documents: [],
        budgets: [],
        tasks: [],
        timeline: [],
        counts: {},
      },
    ),
    read<UnitChartResult>("unit_chart", { p_session_token: token }, { ok: true, units: [] }),
    read<NotificationResult>(
      "list_notifications",
      { p_session_token: token, p_limit: 50 },
      { ok: true, notifications: [], unreadCount: 0 },
    ),
    read<ProfileResult>("get_my_profile", { p_session_token: token }, { ok: false }),
    read<RpcResult>("self_deletion_state", { p_session_token: token }, { ok: true, locked: false }),
  ]);

  const budget =
    role.side === "lsg"
      ? await read<RpcResult>(
          "lsg_budget_dashboard",
          { p_session_token: token },
          { ok: false, periods: [] },
        )
      : null;

  const appearance = {
    profilePicture: profile.profilePicture ?? profile.avatarPath ?? null,
    avatarPath: profile.avatarPath ?? profile.profilePicture ?? null,
    themeColor: typeof profile.themeColor === "string" ? profile.themeColor : "#16324f",
    themeMode:
      profile.themeMode === "dark" || profile.themeMode === "system" ? profile.themeMode : "light",
  };

  return NextResponse.json({
    ok: true,
    serverNow: new Date().toISOString(),
    governanceModel: account.governanceModel ?? "",
    accountKind: account.accountKind ?? "",
    account: { ...account, ...appearance },
    role,
    dashboard,
    units: unitChart.ok === false ? [] : (unitChart.units ?? []),
    notifications: notificationResult.notifications ?? [],
    unreadCount: notificationResult.unreadCount ?? 0,
    budget,
    appearance,
    lock: lockState,
  });
}
