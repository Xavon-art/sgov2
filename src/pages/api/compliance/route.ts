import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Proposal = {
  id: string;
  status: string;
  unitId?: string | null;
  createdAt?: string | null;
};

type EventItem = { id: string; eventDate: string; unitId?: string | null; status?: string; cancelledAt?: string | null };

type TaskAssignment = { unitId?: string | null; status?: string | null };
type Task = { id: string; overdue?: boolean; daysLeft?: number | null; dueDate?: string | null; assignments?: TaskAssignment[] };

type BudgetUnit = {
  unitId: string;
  unitName?: string;
  unitType?: string;
  campusName?: string | null;
  allocated: number;
  committed: number;
  spent: number;
};

type ChartUnit = { id: string; name: string; unitType?: string; campus?: string | null };

const PENDING = new Set(["submitted", "returned"]);

function clamp(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function daysSince(iso?: string | null): number {
  if (!iso) return 0;
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return 0;
  return Math.max(0, Math.floor((Date.now() - then) / 86_400_000));
}

function buildRow(input: {
  unitId: string;
  name: string;
  shortName: string;
  campus: string;
  proposals: Proposal[];
  tasks: Task[];
  budget: BudgetUnit | null;
}) {
  const { unitId, name, shortName, campus, proposals, tasks, budget } = input;
  const approved = proposals.filter((item) => item.status === "approved").length;
  const rejected = proposals.filter((item) => item.status === "rejected").length;
  const pending = proposals.filter((item) => PENDING.has(item.status));
  const decided = approved + rejected;
  const approvalRate = decided > 0 ? (approved / decided) * 100 : 100;

  let proposalOverdue = 0;
  for (const item of pending) proposalOverdue = Math.max(proposalOverdue, daysSince(item.createdAt) - 14);

  const assignments = tasks.flatMap((task) =>
    (task.assignments ?? [])
      .filter((assignment) => assignment.unitId === unitId)
      .map((assignment) => ({ status: assignment.status ?? "", overdue: Boolean(task.overdue), daysLeft: task.daysLeft ?? null })),
  );
  const overdueTasks = assignments.filter((assignment) => assignment.overdue && assignment.status !== "done");
  const taskOverdueDays = overdueTasks.reduce((max, item) => Math.max(max, Math.abs(Math.min(0, item.daysLeft ?? 0))), 0);

  const overdueDays = Math.max(proposalOverdue, taskOverdueDays);
  const score = clamp(approvalRate - pending.length * 10 - overdueDays * 2 - overdueTasks.length * 5);

  return {
    councilId: unitId,
    councilName: name,
    shortName,
    campus,
    reqAssigned: assignments.length,
    reqApproved: assignments.filter((assignment) => assignment.status === "done").length,
    reqInProgress: assignments.filter((assignment) => ["submitted", "review"].includes(assignment.status)).length,
    reqPendingOrOverdue: overdueTasks.length,
    subTotal: proposals.length,
    subApproved: approved,
    subRevisions: proposals.filter((item) => item.status === "returned").length,
    structureStatus: approved > 0 ? "Approved" : "Not Filed",
    budgetAllocated: Number(budget?.allocated ?? 0),
    budgetReleased: Number(budget?.committed ?? 0),
    budgetSpent: Number(budget?.spent ?? 0),
    overdueDays,
    score,
    standing: score >= 80 ? "On track" : score >= 50 ? "Needs follow-up" : "At risk",
  };
}

export async function GET() {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  try {
    const [proposalsRes, tasksRes, unitsRes, chartRes] = await Promise.all([
      callRpc<RpcResult & { proposals?: Proposal[] }>("list_proposals", { p_session_token: token }),
      callRpc<RpcResult & { tasks?: Task[] }>("list_tasks", { p_session_token: token }),
      callRpc<RpcResult & { units?: BudgetUnit[] }>("list_budget_units", {
        p_session_token: token,
        p_period_id: null,
      }),
      callRpc<RpcResult & { units?: ChartUnit[] }>("unit_chart", { p_session_token: token }),
    ]);

    if (!proposalsRes.ok) {
      return NextResponse.json({ ok: false, message: messageFor(proposalsRes.reason) }, { status: 400 });
    }
    const proposals = proposalsRes.proposals ?? [];
    const tasks = tasksRes.ok ? tasksRes.tasks ?? [] : [];
    const chart = chartRes.ok ? chartRes.units ?? [] : [];

    // A freshly chartered organization has no budget period yet, so the
    // period-scoped budget RPC answers not_found; render an empty scorecard.
    if (unitsRes.ok || unitsRes.reason === "not_found") {
      const units = (unitsRes.units ?? []).filter((unit) => unit.unitType !== "usg");
      const compliance = units.map((unit) =>
        buildRow({
          unitId: unit.unitId,
          name: unit.unitName ?? "Council",
          shortName: unit.unitName ?? "Council",
          campus: unit.campusName ?? "",
          proposals: proposals.filter((item) => item.unitId === unit.unitId),
          tasks,
          budget: unit,
        }),
      );
      return NextResponse.json({ ok: true, scope: "organization", compliance });
    }

    if (unitsRes.reason !== "forbidden") {
      return NextResponse.json({ ok: false, message: messageFor(unitsRes.reason) }, { status: 400 });
    }

    const overview = await callRpc<
      RpcResult & { unitId?: string; allocated?: number; committed?: number; spent?: number }
    >("get_unit_budget_overview", {
      p_session_token: token,
      p_unit_id: null,
      p_period_id: null,
    });
    const unitId = overview.unitId ?? chart[0]?.id;
    if (!unitId) {
      return NextResponse.json({ ok: true, scope: "unit", compliance: [] });
    }
    const own = chart.find((unit) => unit.id === unitId);
    const row = buildRow({
      unitId,
      name: own?.name ?? "My council",
      shortName: own?.name ?? "My council",
      campus: own?.campus ?? "",
      proposals: proposals.filter((item) => item.unitId === unitId),
      tasks,
      budget: {
        unitId,
        allocated: Number(overview.allocated ?? 0),
        committed: Number(overview.committed ?? 0),
        spent: Number(overview.spent ?? 0),
      },
    });
    return NextResponse.json({ ok: true, scope: "unit", compliance: [row] });
  } catch (error) {
    console.error("[compliance:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}



