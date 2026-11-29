import React, { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  ClipboardList,
  Download,
  FilePlus2,
  Megaphone,
  MessageSquareWarning,
  Wallet,
  X,
} from "lucide-react";
import { api } from "../api";
import { useAuth, usePortal, useScope } from "../PortalContext";
import type { AppOutletContext } from "../AppLayout";
import { SummaryStrip } from "../ui/SummaryStrip";
import { StatusPill } from "../ui/StatusPill";
import { SubmissionPathwayPills } from "../ui/ProgressSteps";
import { AiBadge } from "../ui/AiBadge";

function formatPhp(value: number): string {
  return `₱${value.toLocaleString("en-PH")}`;
}

function formatShortDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

export const OverviewPage: React.FC = () => {
  const navigate = useNavigate();
  const { globalSearch } = useOutletContext<AppOutletContext>();
  const { announcements, pushToast, triggerRefresh } = useAuth();
  const portal = usePortal();
  const {
    councils,
    isUsg,
    isReadOnlyView,
    effectiveCouncilId,
    setViewingCouncilId,
    ownCouncil,
    viewedCouncil,
    can,
  } = useScope();

  const [councilFilter, setCouncilFilter] = useState("all");
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [broadcastTitle, setBroadcastTitle] = useState("");
  const [broadcastMessage, setBroadcastMessage] = useState("");
  const [broadcastPriority, setBroadcastPriority] = useState<"Notice" | "Advisory" | "Urgent">(
    "Advisory",
  );

  const [invitedCouncilIds, setInvitedCouncilIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    api.invites.list()
      .then((res) => {
        if (res.ok && res.invites) {
          const ids = new Set(
            res.invites
              .filter((i: any) => i.status.toLowerCase() === "activated" && i.unitId)
              .map((i: any) => i.unitId)
          );
          setInvitedCouncilIds(ids);
        }
      })
      .catch(() => {
        // Silently fail — invite list is optional for the overview
      });
  }, [portal.pollTick]);

  const submissions = portal.submissions;
  const budgets = portal.budgets;
  const pool = portal.pool;
  const budgetSummary = portal.budgetSummary;
  const requests = portal.requests;
  const events = portal.events;
  const requirements = portal.requirements;
  const featuredSummary = portal.featuredSummary;
  const activeCouncil = isReadOnlyView ? viewedCouncil : ownCouncil;
  const showLsgView = !isUsg || isReadOnlyView;
  const nowMs = Date.parse(portal.serverNow);

  const filteredSubmissions = useMemo(() => {
    const query = globalSearch.trim().toLowerCase();
    if (!query) return submissions;
    return submissions.filter(
      (submission) =>
        submission.title.toLowerCase().includes(query) ||
        submission.refCode.toLowerCase().includes(query) ||
        submission.docType.toLowerCase().includes(query),
    );
  }, [globalSearch, submissions]);

  function handleExportUniversityReport() {
    const lsgCouncils = councils.filter((council) => council.type === "lsg");
    const lines = [
      ["Council", "Campus", "Total Submissions", "Approved", "Pending", "Allocated", "Released", "Spent"].join(
        ",",
      ),
      ...lsgCouncils.map((council) => {
        const councilSubs = submissions.filter((submission) => submission.councilId === council.id);
        const councilBudget = budgets.find((budget) => budget.councilId === council.id);
        return [
          `"${council.shortName}"`,
          `"${council.campus}"`,
          councilSubs.length,
          councilSubs.filter((submission) => submission.status === "Approved").length,
          councilSubs.filter((submission) => submission.status === "Received").length,
          councilBudget?.allocated ?? 0,
          councilBudget?.released ?? 0,
          councilBudget?.spent ?? 0,
        ].join(",");
      }),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `NEUST_SmartGov_University_Report_${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    pushToast("University report exported", "CSV summary downloaded.", "success");
  }

  function handleBroadcast(event: React.FormEvent) {
    event.preventDefault();
    setBroadcastOpen(false);
    setBroadcastTitle("");
    setBroadcastMessage("");
    triggerRefresh();
    pushToast(
      "Broadcasting is read-only",
      `${broadcastTitle.trim() || "Your announcement"} was not sent because the local workspace has no announcement writer.`,
      "warning",
    );
  }

  if (portal.loading) {
    return (
      <div className="space-y-4">
        <div className="h-16 bg-white rounded-[16px] hairline-border animate-pulse" />
        <div className="h-32 bg-white rounded-[16px] hairline-border animate-pulse" />
        <div className="h-64 bg-white rounded-[16px] hairline-border animate-pulse" />
      </div>
    );
  }

  if (showLsgView) {
    const budget = budgets[0] ?? {
      id: "empty",
      councilId: effectiveCouncilId,
      allocated: 0,
      released: 0,
      spent: 0,
      liquidationOverdueDays: 0,
    };
    const remaining = Math.max(0, budget.allocated - budget.spent);
    const availableUnreleased = Math.max(0, budget.allocated - budget.released);
    const inHand = Math.max(0, budget.released - budget.spent);
    const pctRemaining = budget.allocated > 0 ? Math.round((remaining / budget.allocated) * 100) : 0;
    const pendingCount = submissions.filter((submission) => submission.status === "Received").length;
    const inVerifCount = submissions.filter(
      (submission) => submission.status === "In Verification",
    ).length;
    const revisionItems = submissions.filter(
      (submission) => submission.status === "Revision Requested",
    );
    const draftItems = submissions.filter((submission) => submission.status === "Draft");
    const upcomingDeadlines = events.filter((event) => {
      if (!event.isDeadline) return false;
      const diff = Math.ceil(
        (new Date(`${event.date}T23:59:59`).getTime() - nowMs) / (1000 * 60 * 60 * 24),
      );
      return diff >= 0 && diff <= 7;
    });
    const pendingAssignedReqs = requirements.filter((requirement) =>
      requirement.councilsStatus.some(
        (status) =>
          status.councilId === effectiveCouncilId &&
          (status.status === "Not Submitted" || status.status === "Overdue"),
      ),
    );
    const attentionCount =
      pendingAssignedReqs.length +
      revisionItems.length +
      (budget.liquidationOverdueDays > 0 ? 1 : 0) +
      upcomingDeadlines.length +
      (draftItems.length > 0 ? 1 : 0);

    return (
      <div className="flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">
                Overview
              </h1>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#E7D3A1]/35 text-[#A8822F]">
                {activeCouncil?.shortName ?? "Local Council"}
              </span>
            </div>
            <p className="text-[13px] text-[#4A6580] mt-1">
              {activeCouncil?.name ?? "Local Student Government"} · A.Y. 2026–2027
            </p>
          </div>
          {can.createDraft && (
            <button
              type="button"
              onClick={() => navigate("/app/submissions/new")}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] text-[#0D2135] text-[13px] font-semibold transition-colors cursor-pointer self-start sm:self-auto"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>New submission</span>
            </button>
          )}
        </div>

        {announcements.length > 0 && (
          <div className="bg-white rounded-[16px] hairline-border px-4 py-3 flex items-start justify-between gap-3 border-l-4 border-l-[#16324F]">
            <div className="flex items-start gap-2.5">
              <Megaphone className="w-4 h-4 text-[#A8822F] mt-0.5 shrink-0" />
              <div>
                <p className="text-[13px] font-semibold text-[#0D2135]">
                  USG Advisory: {announcements[0].title}
                </p>
                <p className="text-[12px] text-[#4A6580] mt-0.5">{announcements[0].message}</p>
              </div>
            </div>
            <span className="text-[11px] text-[#7D8EA1] shrink-0">
              {formatShortDate(announcements[0].createdAt)}
            </span>
          </div>
        )}

        <section className="bg-[#F4F2EA] rounded-[16px] hairline-border border-l-4 border-l-[#C9A24B] p-4">
          <div className="flex items-center justify-between pb-2.5 hairline-b">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-[#A8822F]" />
              <h2 className="text-[15px] font-semibold text-[#0D2135]">Needs your attention now</h2>
              <span className="px-2 py-0.5 rounded-full bg-[#E7D3A1] text-[#0D2135] text-[11px] font-semibold tabular-nums">
                {attentionCount}
              </span>
            </div>
            <span className="text-[11px] font-semibold text-[#4A6580] uppercase tracking-wider">
              Required Actions
            </span>
          </div>
          <div className="divide-y divide-[rgba(22,50,79,0.1)]">
            {pendingAssignedReqs.map((requirement) => (
              <div key={requirement.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <ClipboardList className="w-4 h-4 mt-0.5 shrink-0 text-[#A8822F]" />
                  <div>
                    <p className="text-[13px] font-medium text-[#0D2135]">
                      Assigned USG requirement: {requirement.title}
                    </p>
                    <p className="text-[12px] text-[#4A6580]">
                      Due {formatShortDate(requirement.deadline)}
                    </p>
                  </div>
                </div>
                <Link
                  to="/app/submissions/new"
                  className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#A8822F] hover:underline shrink-0"
                >
                  <span>Submit requirement</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ))}
            {revisionItems.map((revision) => (
              <div key={revision.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <MessageSquareWarning className="w-4 h-4 text-[#B8693A] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-[13px] font-medium text-[#0D2135]">
                      Revision requested: {revision.title}
                    </p>
                    <p className="text-[12px] text-[#4A6580]">Reviewer requested updated attachments.</p>
                  </div>
                </div>
                <Link
                  to="/app/verification"
                  className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#A8822F] hover:underline shrink-0"
                >
                  <span>View feedback</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ))}
            {upcomingDeadlines.map((deadline) => (
              <div key={deadline.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <Calendar className="w-4 h-4 text-[#A8822F] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-[13px] font-medium text-[#0D2135]">
                      Upcoming deadline: {deadline.title}
                    </p>
                    <p className="text-[12px] text-[#4A6580]">Due {formatShortDate(deadline.date)}</p>
                  </div>
                </div>
                <Link
                  to="/app/submissions/new"
                  className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#A8822F] hover:underline shrink-0"
                >
                  <span>Start draft</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ))}
            {draftItems.length > 0 && (
              <div className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <FilePlus2 className="w-4 h-4 text-[#4A6580] mt-0.5 shrink-0" />
                  <div>
                    <p className="text-[13px] font-medium text-[#0D2135]">
                      {draftItems.length} draft submission(s) waiting for completion
                    </p>
                    <p className="text-[12px] text-[#4A6580]">Attach required files and submit to USG queue.</p>
                  </div>
                </div>
                <Link
                  to="/app/submissions"
                  className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#16324F] hover:underline shrink-0"
                >
                  <span>Open drafts</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            )}
            {attentionCount === 0 && (
              <p className="py-3 text-[13px] text-[#4F7A5A] font-medium">
                All council requirements and revisions are currently up to date.
              </p>
            )}
          </div>
        </section>

        <SummaryStrip
          items={[
            { label: "Pending Submissions", value: pendingCount, sublabel: "In USG queue" },
            {
              label: "In Verification",
              value: inVerifCount,
              sublabel: "Active Secretariat review",
              accent: "brass",
            },
            {
              label: "Budget Remaining",
              value: formatPhp(remaining),
              sublabel: `Unreleased: ${formatPhp(availableUnreleased)} · ${pctRemaining}% unspent`,
            },
            {
              label: "Next Official Event",
              value: events[0]?.title.split(":")[0] ?? "No scheduled events",
              sublabel: events[0]
                ? `${formatShortDate(events[0].date)} · ${events[0].venue || "Venue TBA"}`
                : "Calendar clear",
            },
          ]}
          caption="Showing data for your council only."
        />

        <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
          <div className="px-5 py-3.5 hairline-b flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-[#0D2135]">My recent submissions</h2>
            <Link
              to="/app/submissions"
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#A8822F] hover:underline"
            >
              <span>View all submissions</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#F4F2EA]/70 text-[#4A6580] text-[11px] font-semibold uppercase tracking-wider hairline-b">
                  <th className="py-2.5 px-4">Title & Reference</th>
                  <th className="py-2.5 px-4">Type</th>
                  <th className="py-2.5 px-4">Date Filed</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Progress Pathway</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(22,50,79,0.08)] text-[13px]">
                {filteredSubmissions.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-4 text-center text-[#7D8EA1] text-[13px]">
                      No submissions filed yet.
                    </td>
                  </tr>
                ) : (
                  filteredSubmissions.slice(0, 6).map((submission) => (
                    <tr
                      key={submission.id}
                      onClick={() =>
                        navigate(
                          submission.status === "Draft"
                            ? `/app/submissions/${submission.id}/edit`
                            : `/app/verification/${submission.id}`,
                        )
                      }
                      className="hover:bg-[#FAFAF7] cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4">
                        <p className="font-medium text-[#0D2135]">{submission.title}</p>
                        <p className="text-[11px] text-[#7D8EA1] font-mono">Ref: {submission.refCode}</p>
                      </td>
                      <td className="py-3 px-4 text-[#4A6580]">{submission.docType}</td>
                      <td className="py-3 px-4 text-[#4A6580] tabular-nums">
                        {formatShortDate(submission.submittedAt ?? submission.updatedAt)}
                      </td>
                      <td className="py-3 px-4">
                        <StatusPill status={submission.status} />
                      </td>
                      <td className="py-3 px-4 text-right">
                        <SubmissionPathwayPills status={submission.status} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white rounded-[16px] hairline-border p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 hairline-b">
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-[#16324F]" />
                  <h2 className="text-[15px] font-semibold text-[#0D2135]">Budget Overview</h2>
                </div>
                <span className="text-[11px] text-[#4A6580]">Internal General Fund</span>
              </div>
              <div className="grid grid-cols-3 gap-2 py-4 hairline-b text-center">
                <div>
                  <span className="text-[11px] text-[#7D8EA1] uppercase font-semibold">Allocated</span>
                  <p className="text-[16px] font-semibold text-[#0D2135] mt-1 tabular-nums">
                    {formatPhp(budget.allocated)}
                  </p>
                </div>
                <div className="hairline-r border-l border-[rgba(22,50,79,0.11)]">
                  <span className="text-[11px] text-[#7D8EA1] uppercase font-semibold">Released</span>
                  <p className="text-[16px] font-semibold text-[#0D2135] mt-1 tabular-nums">
                    {formatPhp(budget.released)}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] text-[#7D8EA1] uppercase font-semibold">Spent</span>
                  <p className="text-[16px] font-semibold text-[#0D2135] mt-1 tabular-nums">
                    {formatPhp(budget.spent)}
                  </p>
                </div>
              </div>
              <div className="py-4">
                <div className="flex items-center justify-between text-[12px] mb-2">
                  <span className="text-[#4A6580]">Fiscal Utilization</span>
                  <span className="font-semibold text-[#0D2135] tabular-nums">
                    {budget.allocated > 0
                      ? `${Math.round((budget.spent / budget.allocated) * 100)}% Spent`
                      : "0%"}
                  </span>
                </div>
                <div className="w-full h-2.5 bg-[#F4F2EA] rounded-full overflow-hidden flex">
                  <div
                    className="h-full bg-[#16324F]"
                    style={{
                      width: `${budget.allocated ? (budget.spent / budget.allocated) * 100 : 0}%`,
                    }}
                  />
                  <div
                    className="h-full bg-[#E7D3A1]"
                    style={{ width: `${budget.allocated ? (inHand / budget.allocated) * 100 : 0}%` }}
                  />
                </div>
              </div>
            </div>
            <div className="pt-3 hairline-t flex items-center justify-between">
              <div>
                <span className="text-[11px] text-[#7D8EA1] uppercase font-semibold">Remaining Balance</span>
                <p className="font-serif-title text-[20px] font-semibold text-[#0D2135] tabular-nums">
                  {formatPhp(remaining)}
                </p>
              </div>
              {can.requestBudgetRelease && (
                <button
                  type="button"
                  onClick={() => navigate("/app/budget")}
                  className="px-3.5 py-1.5 rounded-[8px] bg-[#FAFAF7] hairline-border text-[12px] font-semibold text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer"
                >
                  Request release
                </button>
              )}
            </div>
          </section>

          <section className="bg-white rounded-[16px] hairline-border p-5 flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-3 hairline-b">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-[#16324F]" />
                  <h2 className="text-[15px] font-semibold text-[#0D2135]">Upcoming events</h2>
                </div>
                <Link to="/app/events" className="text-[12px] font-semibold text-[#A8822F] hover:underline">
                  Council Calendar →
                </Link>
              </div>
              <div className="divide-y divide-[rgba(22,50,79,0.08)]">
                {events.slice(0, 4).map((event) => {
                  const date = new Date(`${event.date}T00:00:00`);
                  return (
                    <div key={event.id} className="py-3 flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3">
                        <div className="w-11 h-11 rounded-[8px] bg-[#F4F2EA] hairline-border flex flex-col items-center justify-center shrink-0">
                          <span className="text-[10px] font-semibold uppercase text-[#A8822F] leading-none">
                            {date.toLocaleDateString("en-US", { month: "short" })}
                          </span>
                          <span className="text-[14px] font-bold text-[#0D2135] leading-none mt-1 tabular-nums">
                            {String(date.getDate()).padStart(2, "0")}
                          </span>
                        </div>
                        <div>
                          <p className="text-[13px] font-medium text-[#0D2135]">{event.title}</p>
                          <p className="text-[12px] text-[#4A6580]">{event.venue || "Venue TBA"}</p>
                        </div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 bg-[#F4F2EA] text-[#4A6580]">
                        Council
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>
        </div>
      </div>
    );
  }

  const lsgCouncils = councils.filter(
    (council) => council.type === "lsg" && invitedCouncilIds.has(council.id),
  );
  const awaitingQueue = submissions.filter(
    (submission) => submission.status === "Received" || submission.status === "In Verification",
  );
  const stuckQueue = awaitingQueue.filter(
    (submission) => submission.status === "In Verification",
  );
  const overdueBudgets = budgets.filter((budget) => budget.liquidationOverdueDays >= 7);
  const pendingReleases = requests.filter(
    (request) => request.status === "Pending" || request.status === "In Review",
  );
  const totalReleasePhp = pendingReleases.reduce((sum, request) => sum + request.amount, 0);
  const totalAllocated = budgets.reduce((sum, budget) => sum + budget.allocated, 0);
  const totalReleased = budgets.reduce((sum, budget) => sum + budget.released, 0);
  const totalSpent = budgets.reduce((sum, budget) => sum + budget.spent, 0);
  const approvedCount = submissions.filter((submission) => submission.status === "Approved").length;
  const displayedCouncils = lsgCouncils.filter(
    (council) => councilFilter === "all" || council.id === councilFilter,
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold text-[#4A6580] uppercase tracking-wider mb-1">
            Office of the Secretariat · Central Executive Dashboard
          </p>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">
            Overview
          </h1>
          <p className="text-[13px] text-[#4A6580] mt-0.5">
            University Student Government Central · Sumacab Campus · A.Y. 2026–2027
          </p>
        </div>
        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={handleExportUniversityReport}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export university report</span>
          </button>
          {can.broadcastAnnouncement && (
            <button
              type="button"
              onClick={() => setBroadcastOpen(true)}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] text-[#0D2135] text-[12px] font-semibold cursor-pointer"
            >
              <Megaphone className="w-4 h-4" />
              <span>Broadcast announcement</span>
            </button>
          )}
        </div>
      </div>

      <section className="bg-[#F4F2EA] rounded-[16px] hairline-border border-l-4 border-l-[#C9A24B] p-4">
        <div className="flex items-center justify-between pb-2.5 hairline-b">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-[#A8822F]" />
            <h2 className="text-[15px] font-semibold text-[#0D2135]">What needs your attention now</h2>
            <span className="px-2 py-0.5 rounded-full bg-[#16324F] text-white text-[11px] font-semibold">
              {1 + overdueBudgets.length + (pendingReleases.length > 0 ? 1 : 0)} items
            </span>
          </div>
          <span className="text-[11px] text-[#4A6580] hidden sm:inline">Priority queue escalated to USG</span>
        </div>
        <div className="divide-y divide-[rgba(22,50,79,0.1)]">
          <div className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="w-2 h-2 rounded-full bg-[#A64545]" />
              <span className="text-[13px] font-medium text-[#0D2135]">
                {awaitingQueue.length} submissions waiting for verification
              </span>
              {stuckQueue.length > 0 && (
                <span className="px-2 py-0.5 rounded bg-[#FBEAEA] text-[#A64545] text-[11px] font-semibold">
                  {stuckQueue.length} in verification
                </span>
              )}
            </div>
            <Link to="/app/verification" className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#16324F] hover:underline">
              <span>Open queue</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
          {pendingReleases.length > 0 && (
            <div className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="w-2 h-2 rounded-full bg-[#16324F]" />
                <span className="text-[13px] font-medium text-[#0D2135]">
                  {pendingReleases.length} release request(s) awaiting disbursement decision
                </span>
                <span className="px-2 py-0.5 rounded bg-white hairline-border text-[11px] font-mono text-[#0D2135]">
                  {formatPhp(totalReleasePhp)}
                </span>
              </div>
              <Link to="/app/budget" className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#16324F] hover:underline">
                <span>Review releases</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </div>
      </section>

      <SummaryStrip
        items={[
          {
            label: "Active Councils",
            value: lsgCouncils.length,
            sublabel: `of ${lsgCouncils.length} local councils reporting`,
            accent: "success",
          },
          {
            label: "Awaiting Review",
            value: awaitingQueue.length,
            sublabel: `${stuckQueue.length} in verification`,
            accent: "brass",
          },
          { label: "Approved", value: approvedCount, sublabel: "Resolutions & proposals" },
          {
            label: "Total Released",
            value: formatPhp(totalReleased),
            sublabel: `of ${formatPhp(totalAllocated)} allocated`,
            progressPct: totalAllocated > 0 ? (totalReleased / totalAllocated) * 100 : 0,
          },
        ]}
      />

      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-3.5 bg-[#F4F2EA]/70 hairline-b flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="font-serif-title text-[18px] font-semibold text-[#0D2135]">Councils at a glance</h2>
            <span className="px-2 py-0.5 rounded bg-white hairline-border text-[11px] font-medium text-[#4A6580]">
              {lsgCouncils.length} Local Councils
            </span>
          </div>
          <select
            aria-label="Filter councils"
            value={councilFilter}
            onChange={(event) => setCouncilFilter(event.target.value)}
            className="px-3 py-1.5 rounded-[8px] bg-white hairline-border text-[12px] text-[#0D2135]"
          >
            <option value="all">All Councils ({lsgCouncils.length})</option>
            {lsgCouncils.map((council) => (
              <option key={council.id} value={council.id}>
                {council.shortName}
              </option>
            ))}
          </select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#FAFAF7] text-[#4A6580] text-[11px] font-semibold uppercase tracking-wider hairline-b">
                <th className="py-3 px-4">Council Name</th>
                <th className="py-3 px-4 text-[#4A6580]">Email</th>
                <th className="py-3 px-4 text-center">Pending</th>
                <th className="py-3 px-4 text-center">Overdue</th>
                <th className="py-3 px-4">Budget Used</th>
                <th className="py-3 px-4">Compliance Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(22,50,79,0.08)] text-[13px]">
              {displayedCouncils.map((council) => {
                const councilSubs = submissions.filter((submission) => submission.councilId === council.id);
                const pending = councilSubs.filter((submission) => submission.status === "Received").length;
                const councilBudget = budgets.find((budget) => budget.councilId === council.id);
                const overdue = councilBudget && councilBudget.liquidationOverdueDays >= 7 ? 1 : 0;
                const pctUsed =
                  councilBudget && councilBudget.allocated > 0
                    ? Math.round((councilBudget.spent / councilBudget.allocated) * 100)
                    : 0;
                return (
                  <tr key={council.id} className="hover:bg-[#FAFAF7] transition-colors">
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-[#0D2135]">{council.name}</p>
                      <p className="text-[11px] text-[#7D8EA1]">{council.campus}</p>
                    </td>
                    <td className="py-3.5 px-4 text-[#4A6580]">{council.email || "—"}</td>
                    <td className="py-3.5 px-4 text-center font-semibold tabular-nums">{pending}</td>
                    <td
                      className={`py-3.5 px-4 text-center font-semibold tabular-nums ${
                        overdue > 0 ? "text-[#A64545]" : "text-[#7D8EA1]"
                      }`}
                    >
                      {overdue}
                    </td>
                    <td className="py-3.5 px-4 min-w-[180px]">
                      <div className="flex justify-between text-[11px] text-[#4A6580] mb-1 tabular-nums">
                        <span>
                          {formatPhp(councilBudget?.spent ?? 0)} / {formatPhp(councilBudget?.allocated ?? 0)}
                        </span>
                        <span className="font-semibold text-[#0D2135]">{pctUsed}%</span>
                      </div>
                      <div className="w-full h-1.5 bg-[#F4F2EA] rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${overdue > 0 ? "bg-[#A64545]" : "bg-[#16324F]"}`}
                          style={{ width: `${Math.min(100, pctUsed)}%` }}
                        />
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <StatusPill status="On track" />
                    </td>
                    <td className="py-3.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setViewingCouncilId(council.id)}
                        className="px-3 py-1 rounded-[8px] bg-[#F4F2EA] hover:bg-[#EAE7DC] text-[12px] font-semibold text-[#16324F] cursor-pointer"
                      >
                        View council
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white rounded-[16px] hairline-border p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between pb-3 mb-2 hairline-b">
              <div>
                <h2 className="font-serif-title text-[18px] font-semibold text-[#0D2135]">
                  Review queue preview
                </h2>
                <p className="text-[12px] text-[#4A6580]">Oldest submissions prioritized by Secretariat workflow</p>
              </div>
              <Link to="/app/verification" className="text-[12px] font-semibold text-[#A8822F] hover:underline">
                Full queue ({awaitingQueue.length}) →
              </Link>
            </div>
            <div className="divide-y divide-[rgba(22,50,79,0.08)]">
              {awaitingQueue.length === 0 ? (
                <p className="py-6 text-[13px] text-[#7D8EA1] text-center">
                  Verification queue is currently clear.
                </p>
              ) : (
                awaitingQueue.slice(0, 5).map((submission) => {
                  const council = councils.find((item) => item.id === submission.councilId);
                  return (
                    <div key={submission.id} className="py-3 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 mb-1 flex-wrap">
                          <span className="px-2 py-0.5 rounded bg-[#F4F2EA] text-[11px] font-medium text-[#4A6580]">
                            {council?.shortName ?? "Local Council"}
                          </span>
                          <StatusPill status={submission.status} />
                        </div>
                        <p className="text-[13px] font-medium text-[#0D2135] truncate">{submission.title}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate(`/app/verification/${submission.id}`)}
                        className="shrink-0 px-3 py-1.5 rounded-[8px] bg-[#F4F2EA] hover:bg-[#EAE7DC] text-[12px] font-semibold text-[#16324F] cursor-pointer"
                      >
                        Review
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>

        <div className="lg:col-span-5 flex flex-col gap-6">
          <section className="bg-white rounded-[16px] hairline-border p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0D2135]">University Budget Control</h2>
                <p className="text-[11px] text-[#7D8EA1]">
                  {pool.periodLabel} · Reserve:{" "}
                  <span
                    className={`font-semibold tabular-nums ${
                      budgetSummary.overAllocated ? "text-[#A64545]" : "text-[#4F7A5A]"
                    }`}
                  >
                    {formatPhp(budgetSummary.unallocatedPool)}
                  </span>
                </p>
              </div>
              <span className="text-[11px] text-[#7D8EA1]">{pool.academicYear}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 py-3 px-3 rounded-[10px] bg-[#F4F2EA] mb-4">
              <div>
                <span className="text-[10px] font-semibold text-[#4A6580] uppercase">Allocated</span>
                <p className="text-[15px] font-semibold text-[#0D2135] tabular-nums mt-0.5">
                  {formatPhp(totalAllocated)}
                </p>
              </div>
              <div>
                <span className="text-[10px] font-semibold text-[#4A6580] uppercase">Released</span>
                <p className="text-[15px] font-semibold text-[#0D2135] tabular-nums mt-0.5">
                  {formatPhp(totalReleased)}
                </p>
              </div>
              <div>
                <span className="text-[10px] font-semibold text-[#4A6580] uppercase">Liquidated</span>
                <p className="text-[15px] font-semibold text-[#0D2135] tabular-nums mt-0.5">
                  {formatPhp(totalSpent)}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => navigate("/app/budget")}
                className="flex-1 py-2 px-3 rounded-[8px] bg-white hairline-border hover:bg-[#F4F2EA] text-[12px] font-semibold text-[#16324F] cursor-pointer"
              >
                {can.allocateBudget ? "Pool & Allocations" : "View budgets"}
              </button>
              <button
                type="button"
                onClick={() => navigate("/app/budget")}
                className="flex-1 py-2 px-3 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] text-[12px] font-semibold text-[#0D2135] cursor-pointer"
              >
                {can.approveReleases
                  ? `Review releases (${pendingReleases.length})`
                  : `Releases (${pendingReleases.length})`}
              </button>
            </div>
          </section>

          {featuredSummary && (
            <section className="bg-white rounded-[16px] hairline-border p-5 space-y-2.5">
              <div className="flex items-start justify-between gap-2 pb-2 hairline-b">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <AiBadge label="Portal brief" />
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#A8822F]">
                      Resolution & Proposal Brief · {featuredSummary.refCode}
                    </span>
                  </div>
                  <h2 className="text-[14px] font-semibold text-[#0D2135] truncate mt-1">
                    {featuredSummary.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => navigate(`/app/verification/${featuredSummary.submissionId}`)}
                  className="shrink-0 text-[12px] font-semibold text-[#16324F] hover:underline cursor-pointer"
                >
                  Inspect →
                </button>
              </div>
              <p className="text-[12px] text-[#4A6580] leading-relaxed">{featuredSummary.summary}</p>
              <div className="rounded-[10px] bg-[#FAFAF7] hairline-border px-3 py-2 text-[11px] text-[#0D2135]">
                <span className="font-semibold">Focus: </span>
                <span className="text-[#4A6580]">{featuredSummary.recommendedFocus}</span>
              </div>
            </section>
          )}

          <section className="bg-white rounded-[16px] hairline-border p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h2 className="text-[15px] font-semibold text-[#0D2135]">Verification Turnaround</h2>
                <p className="text-[12px] text-[#4A6580]">Average days in Verification</p>
              </div>
              <span className="font-serif-title text-[20px] font-semibold text-[#4F7A5A] tabular-nums">—</span>
            </div>
            <div className="h-32 rounded-[10px] bg-[#FAFAF7] hairline-border flex items-center justify-center px-4 text-center text-[12px] text-[#7D8EA1]">
              Turnaround metrics appear once submissions complete USG verification.
            </div>
          </section>
        </div>
      </div>

      {broadcastOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-[#0D2135]/40" onClick={() => setBroadcastOpen(false)} />
          <div className="relative z-10 w-full max-w-lg bg-white rounded-[16px] hairline-border p-6">
            <div className="flex items-center justify-between pb-3 hairline-b">
              <h3 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">
                Broadcast announcement
              </h3>
              <button
                type="button"
                onClick={() => setBroadcastOpen(false)}
                className="text-[#7D8EA1] hover:text-[#0D2135] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleBroadcast} className="mt-4 space-y-4">
              <div>
                <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">Subject</label>
                <input
                  type="text"
                  required
                  value={broadcastTitle}
                  onChange={(event) => setBroadcastTitle(event.target.value)}
                  placeholder="e.g., Year-end liquidation deadline reminder"
                  className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">Priority</label>
                <select
                  value={broadcastPriority}
                  onChange={(event) =>
                    setBroadcastPriority(event.target.value as "Notice" | "Advisory" | "Urgent")
                  }
                  className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
                >
                  <option value="Notice">Notice</option>
                  <option value="Advisory">Advisory</option>
                  <option value="Urgent">Urgent</option>
                </select>
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                  Message to all LSG councils
                </label>
                <textarea
                  required
                  rows={4}
                  value={broadcastMessage}
                  onChange={(event) => setBroadcastMessage(event.target.value)}
                  placeholder="Enter announcement details..."
                  className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBroadcastOpen(false)}
                  className="px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[12px] font-medium text-[#16324F] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135] cursor-pointer"
                >
                  Send to all LSGs
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
