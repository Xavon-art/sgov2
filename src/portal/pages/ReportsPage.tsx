import React, { useEffect, useEffectEvent, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  CalendarClock,
  Download,
  FileText,
  Printer,
  RefreshCw,
} from "lucide-react";
import { useAuth, usePortal } from "../PortalContext";
import { SummaryStrip } from "../components/ui/SummaryStrip";
import { StatusPill, type PillVariant } from "../components/ui/StatusPill";

type Period = {
  id: string;
  label: string;
  startsOn: string;
  endsOn: string;
  status: string;
};

type Proposal = {
  id: string;
  title: string;
  status: string;
  activityType?: string | null;
  eventDate?: string | null;
  createdAt?: string | null;
  unitName?: string | null;
};

type EventItem = {
  id: string;
  title: string;
  eventDate: string;
  scope?: string;
};

type CouncilRow = {
  unitId: string;
  unitName: string;
  unitType: string;
  campusName: string | null;
  proposals: number;
  approved: number;
  pending: number;
  returned: number;
  rejected: number;
  allocated: number;
  committed: number;
  spent: number;
  remaining: number;
  events: number;
  upcomingEvents: number;
};

type Totals = {
  proposals: number;
  approved: number;
  pending: number;
  returned: number;
  rejected: number;
  draft: number;
  approvalRate: number;
  events: number;
  upcomingEvents: number;
  completedEvents: number;
  cancelledEvents: number;
  budgetTotal: number;
  allocated: number;
  committed: number;
  spent: number;
  utilization: number;
  requests: number;
  pendingRequests: number;
};

type Report = {
  ok: boolean;
  scope: "organization" | "unit";
  generatedAt: string;
  countBasis?: string;
  periods: Period[];
  period: Period | null;
  totals: Totals;
  councils: CouncilRow[];
  recentProposals: Proposal[];
  upcomingEvents: EventItem[];
};

function formatPhp(value: number | null | undefined): string {
  return `₱${Number(value ?? 0).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;
}

function formatDate(value?: string | null): string {
  if (!value) return "—";
  try {
    return new Date(value.length <= 10 ? `${value}T00:00:00` : value).toLocaleDateString("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return value;
  }
}

function proposalPill(status: string): PillVariant {
  switch (status) {
    case "approved":
      return "Approved";
    case "rejected":
      return "Rejected";
    case "returned":
      return "Revision Requested";
    case "draft":
      return "Draft";
    case "submitted":
      return "In Review";
    default:
      return "Received";
  }
}

function proposalStatusLabel(status: string): string {
  switch (status) {
    case "approved":
      return "Approved";
    case "rejected":
      return "Rejected";
    case "returned":
      return "Returned";
    case "draft":
      return "Draft";
    case "submitted":
      return "In Review";
    default:
      return status;
  }
}

function csvCell(value: string | number): string {
  return `"${String(value).replace(/"/g, '""')}"`;
}

export const ReportsPage: React.FC = () => {
  const { pushToast, triggerRefresh } = useAuth();
  const portal = usePortal();
  const navigate = useNavigate();

  const [data, setData] = useState<Report | null>(null);
  const [periodId, setPeriodId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useEffectEvent(async (nextPeriodId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const query = nextPeriodId ? `?periodId=${encodeURIComponent(nextPeriodId)}` : "";
      const res = await fetch(`/api/reports/executive${query}`, { cache: "no-store" });
      const payload = (await res.json().catch(() => ({}))) as Report & { message?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.message || "Unable to load the report.");
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load the report.");
    } finally {
      setLoading(false);
    }
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      void load(periodId || undefined);
    }, 0);
    return () => clearTimeout(timer);
  }, [periodId, portal.pollTick]);

  const totals = data?.totals;
  const councils = data?.councils ?? [];
  const recentProposals = data?.recentProposals ?? [];
  const upcomingEvents = data?.upcomingEvents ?? [];
  const periods = data?.periods ?? [];
  const basis = data?.countBasis ?? "All time";
  const periodLabel = data?.period?.label ?? "Current budget period";
  const periodWindow = data?.period
    ? `${formatDate(data.period.startsOn)} – ${formatDate(data.period.endsOn)}`
    : "";
  const generatedAt = data ? new Date(data.generatedAt).toISOString() : "";
  const isUniversity = data?.scope === "organization";

  const exportRows = useMemo(() => {
    type CsvRow = Array<string | number>;
    if (!data || !totals) return [] as CsvRow[];

    const rows: CsvRow[] = [
      [isUniversity ? "SmartGov University Executive Report" : "SmartGov Council Period Report"],
      ["Period", periodLabel],
      ["Period window", periodWindow],
      ["Generated", generatedAt],
      ["Count basis", `${basis} for proposal and event counts; budget figures are period-scoped`],
      [],
      ["Summary"],
      ["Metric", "Value"],
      ["Proposals", totals.proposals],
      ["Approved", totals.approved],
      ["Pending", totals.pending],
      ["Returned", totals.returned],
      ["Approval rate", `${totals.approvalRate}%`],
      ["Events", totals.events],
      ["Upcoming events", totals.upcomingEvents],
      ["Completed events", totals.completedEvents],
      ["Budget allocated", totals.allocated],
      ["Budget committed", totals.committed],
      ["Budget spent", totals.spent],
      ["Utilization", `${totals.utilization}%`],
      [],
    ];

    if (isUniversity) {
      rows.push(["Council scorecard"]);
      rows.push([
        "Council",
        "Campus",
        "Proposals (all time)",
        "Approved (all time)",
        "Pending (all time)",
        "Allocated (period)",
        "Committed (period)",
        "Spent (period)",
        "Remaining (period)",
        "Events (all time)",
        "Upcoming events (all time)",
      ]);
      for (const row of data.councils ?? []) {
        rows.push([
          row.unitName,
          row.campusName ?? "",
          row.proposals,
          row.approved,
          row.pending,
          row.allocated,
          row.committed,
          row.spent,
          row.remaining,
          row.events,
          row.upcomingEvents,
        ]);
      }
    } else {
      rows.push(["Council budget"]);
      rows.push(["Metric", "Value"]);
      rows.push(["Allocation", totals.allocated]);
      rows.push(["Committed", totals.committed]);
      rows.push(["Spent", totals.spent]);
      rows.push(["Remaining", totals.allocated - totals.committed]);
      rows.push(["Budget requests", totals.requests]);
      rows.push(["Awaiting review", totals.pendingRequests]);
    }
    rows.push([]);

    rows.push(["Recent proposals (all time)"]);
    rows.push(["Proposal", "Status", "Council", "Activity", "Event date", "Filed"]);
    for (const proposal of data.recentProposals ?? []) {
      rows.push([
        proposal.title,
        proposalStatusLabel(proposal.status),
        proposal.unitName ?? "",
        proposal.activityType ?? "",
        proposal.eventDate ?? "",
        proposal.createdAt ?? "",
      ]);
    }
    rows.push([]);

    rows.push(["Upcoming events (all time)"]);
    rows.push(["Event", "Date", "Scope"]);
    for (const event of data.upcomingEvents ?? []) {
      rows.push([event.title, event.eventDate, event.scope ?? ""]);
    }

    return rows;
  }, [basis, data, generatedAt, isUniversity, periodLabel, periodWindow, totals]);

  const handleExportCsv = () => {
    if (!data || exportRows.length === 0) return;
    const csv = exportRows.map((row) => row.map(csvCell).join(",")).join("\n");
    const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    const slug =
      data.period?.label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "period";
    const stamp = generatedAt.replace(/[:.]/g, "-").slice(0, 19);
    anchor.download = `smartgov-report-${slug}-${stamp}.csv`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    pushToast("Report exported", "The current report was downloaded as CSV.", "success");
  };

  const openCouncilBudget = (unitId: string) => {
    // USG-only data: enter the read-only council view before navigating.
    portal.setViewingCouncilId(unitId);
    navigate("/app/budget");
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">
            {isUniversity ? "University Executive Report" : "Council Period Report"}
          </h1>
          <p className="text-[13px] text-[#4A6580] mt-1">
            {isUniversity
              ? "Consolidated proposals, budget, and events across every council."
              : "Your council's proposals, budget, and events."}
            <span className="block text-[11px] text-[#7D8EA1] mt-0.5">
              Counts are {basis.toLowerCase()}; budget figures are for {periodLabel}.
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap no-print">
          <button
            type="button"
            onClick={() => {
              triggerRefresh();
              pushToast("Report refreshed", "Showing the latest data.", "info");
            }}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA] cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!data || exportRows.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-white hairline-border disabled:opacity-50 text-[12px] font-semibold text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-[8px] bg-[#F4F2EA] text-[#16324F] text-[12px] font-semibold hover:bg-[#EAE7DC] cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Print</span>
          </button>
        </div>
      </div>

      {periods.length > 1 && (
        <div className="flex items-center gap-2 flex-wrap no-print" aria-label="Budget period">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#7D8EA1]">
            Budget period
          </span>
          {periods.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPeriodId(item.id)}
              aria-pressed={data?.period?.id === item.id}
              className={`px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                data?.period?.id === item.id
                  ? "bg-[#16324F] text-white"
                  : "bg-white hairline-border text-[#4A6580] hover:bg-[#F4F2EA]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {loading && !data ? (
        <div className="bg-white rounded-[16px] hairline-border p-8 text-center text-[13px] text-[#7D8EA1]" aria-busy="true">
          Building the report…
        </div>
      ) : error ? (
        <div className="bg-white rounded-[16px] hairline-border p-8 text-center">
          <p className="text-[13px] text-[#A64545]">{error}</p>
          <button
            type="button"
            onClick={triggerRefresh}
            className="mt-3 px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#16324F] cursor-pointer"
          >
            Try again
          </button>
        </div>
      ) : !data || !totals ? null : (
        <>
          <SummaryStrip
            items={[
              {
                label: "Proposals",
                value: totals.proposals,
                sublabel: `${basis} · ${totals.pending} pending · ${totals.returned} returned`,
              },
              {
                label: "Approved",
                value: totals.approved,
                sublabel: `${basis} · ${totals.approvalRate}% of decided proposals`,
                accent: "success",
                progressPct: totals.approvalRate,
              },
              {
                label: "Budget spent",
                value: formatPhp(totals.spent),
                sublabel: `${periodLabel} · ${formatPhp(totals.allocated)} allocated · ${totals.utilization}% used`,
                accent: "brass",
                progressPct: totals.utilization,
              },
              {
                label: "Events",
                value: totals.events,
                sublabel: `${basis} · ${totals.upcomingEvents} upcoming · ${totals.completedEvents} completed`,
              },
            ]}
            caption={`${periodLabel}${periodWindow ? ` (${periodWindow})` : ""} budget · generated ${formatDate(generatedAt)}`}
          />

          {isUniversity ? (
            <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
              <div className="px-5 py-4 flex items-center justify-between gap-3 border-b border-[rgba(22,50,79,0.08)]">
                <div>
                  <h2 className="text-[15px] font-semibold text-[#0D2135]">Council scorecard</h2>
                  <p className="text-[11px] text-[#7D8EA1]">
                    Proposals and events are {basis.toLowerCase()} · budget is for {periodLabel}.
                  </p>
                </div>
                <span className="text-[11px] text-[#7D8EA1]">{councils.length} councils</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[12px]">
                  <thead className="bg-[#FAFAF7] text-[#7D8EA1]">
                    <tr>
                      <th className="text-left font-semibold px-5 py-2.5">Council</th>
                      <th className="text-right font-semibold px-3 py-2.5">Proposals</th>
                      <th className="text-right font-semibold px-3 py-2.5">Approved</th>
                      <th className="text-right font-semibold px-3 py-2.5">Pending</th>
                      <th className="text-right font-semibold px-3 py-2.5">Allocated</th>
                      <th className="text-right font-semibold px-3 py-2.5">Committed</th>
                      <th className="text-right font-semibold px-3 py-2.5">Spent</th>
                      <th className="text-right font-semibold px-3 py-2.5">Remaining</th>
                      <th className="text-right font-semibold px-5 py-2.5">Events</th>
                    </tr>
                  </thead>
                  <tbody>
                    {councils.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-5 py-8 text-center text-[#7D8EA1]">
                          No council activity yet.
                        </td>
                      </tr>
                    ) : (
                      councils.map((row) => (
                        <tr key={row.unitId} className="border-t border-[rgba(22,50,79,0.06)]">
                          <td className="px-5 py-3">
                            <button
                              type="button"
                              onClick={() => openCouncilBudget(row.unitId)}
                              aria-label={`Open read-only budget view for ${row.unitName}`}
                              className="text-left cursor-pointer hover:text-[#A8822F] transition-colors"
                            >
                              <span className="inline-flex items-center gap-1.5 font-semibold text-[#0D2135]">
                                {row.unitName}
                                <ArrowRight className="w-3 h-3" aria-hidden="true" />
                              </span>
                              <span className="block text-[11px] text-[#7D8EA1]">
                                {[row.campusName, row.unitType].filter(Boolean).join(" · ") || "—"}
                              </span>
                            </button>
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">{row.proposals}</td>
                          <td className="px-3 py-3 text-right tabular-nums text-[#4F7A5A]">{row.approved}</td>
                          <td className="px-3 py-3 text-right tabular-nums text-[#A8822F]">{row.pending}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{formatPhp(row.allocated)}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{formatPhp(row.committed)}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{formatPhp(row.spent)}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{formatPhp(row.remaining)}</td>
                          <td className="px-5 py-3 text-right tabular-nums">
                            {row.events}
                            <span className="text-[10px] text-[#7D8EA1]"> ({row.upcomingEvents} soon)</span>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          ) : (
            <section className="bg-white rounded-[16px] hairline-border p-5">
              <h2 className="text-[15px] font-semibold text-[#0D2135]">{periodLabel} budget</h2>
              <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: "Allocation", value: formatPhp(totals.allocated) },
                  { label: "Committed", value: formatPhp(totals.committed) },
                  { label: "Spent", value: formatPhp(totals.spent) },
                  { label: "Remaining", value: formatPhp(totals.allocated - totals.committed) },
                ].map((item) => (
                  <div key={item.label} className="rounded-[10px] bg-[#FAFAF7] hairline-border px-3 py-2.5">
                    <p className="text-[10px] uppercase tracking-wider text-[#7D8EA1] font-semibold">{item.label}</p>
                    <p className="text-[15px] font-semibold text-[#0D2135] tabular-nums mt-0.5">{item.value}</p>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[11px] text-[#7D8EA1]">
                {totals.requests} budget request{totals.requests === 1 ? "" : "s"} for {periodLabel} ·{" "}
                {totals.pendingRequests} awaiting USG review.
              </p>
            </section>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
              <div className="px-5 py-3.5 flex items-center gap-2 border-b border-[rgba(22,50,79,0.08)]">
                <FileText className="w-4 h-4 text-[#16324F]" />
                <h2 className="text-[14px] font-semibold text-[#0D2135]">Recent proposals</h2>
                <span className="ml-auto text-[11px] text-[#7D8EA1]">{basis}</span>
              </div>
              {recentProposals.length === 0 ? (
                <p className="px-5 py-8 text-center text-[12px] text-[#7D8EA1]">No proposals yet.</p>
              ) : (
                <ul className="divide-y divide-[rgba(22,50,79,0.06)]">
                  {recentProposals.map((proposal) => (
                    <li key={proposal.id}>
                      <Link
                        to={`/app/submissions/${proposal.id}`}
                        className="px-5 py-3 flex items-start justify-between gap-3 hover:bg-[#FAFAF7] transition-colors cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-[12px] font-semibold text-[#0D2135] truncate">{proposal.title}</p>
                          <p className="text-[11px] text-[#7D8EA1]">
                            {[proposal.unitName, proposal.activityType, formatDate(proposal.eventDate)]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                        <StatusPill status={proposalPill(proposal.status)} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
              <div className="px-5 py-3.5 flex items-center gap-2 border-b border-[rgba(22,50,79,0.08)]">
                <CalendarClock className="w-4 h-4 text-[#A8822F]" />
                <h2 className="text-[14px] font-semibold text-[#0D2135]">Upcoming events</h2>
                <span className="ml-auto text-[11px] text-[#7D8EA1]">{basis}</span>
              </div>
              {upcomingEvents.length === 0 ? (
                <p className="px-5 py-8 text-center text-[12px] text-[#7D8EA1]">No upcoming events.</p>
              ) : (
                <ul className="divide-y divide-[rgba(22,50,79,0.06)]">
                  {upcomingEvents.map((event) => (
                    <li key={event.id}>
                      <Link
                        to="/app/events"
                        className="block px-5 py-3 hover:bg-[#FAFAF7] transition-colors cursor-pointer"
                      >
                        <p className="text-[12px] font-semibold text-[#0D2135]">{event.title}</p>
                        <p className="text-[11px] text-[#7D8EA1]">
                          {formatDate(event.eventDate)}
                          {event.scope ? ` · ${event.scope}` : ""}
                        </p>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
};
