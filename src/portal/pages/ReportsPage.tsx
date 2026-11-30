import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, Download, FileText, Printer, RefreshCw } from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import { SummaryStrip } from "../components/ui/SummaryStrip";
import { StatusPill, type PillVariant } from "../components/ui/StatusPill";

type Period = {
  id: string;
  label: string;
  startsOn: string;
  endsOn: string;
  status: string;
  isDefault?: boolean;
  totalAmount?: number;
  allocatedTotal?: number;
  committedTotal?: number;
  spentTotal?: number;
  daysLeft?: number;
};

type Proposal = {
  id: string;
  title: string;
  status: string;
  activityType?: string | null;
  eventDate?: string | null;
  createdAt?: string | null;
  unitId?: string | null;
  unitName?: string | null;
  programName?: string | null;
  latestRemark?: string | null;
};

type EventItem = {
  id: string;
  title: string;
  eventDate: string;
  status?: string;
  unitId?: string | null;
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
  periods: Period[];
  period: Period | null;
  totals: Totals;
  councils: CouncilRow[];
  recentProposals: Proposal[];
  proposalRows: Proposal[];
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
  const { pushToast } = useAuth();
  const portal = usePortal();
  const { isUsg } = useScope();

  const [data, setData] = useState<Report | null>(null);
  const [periodId, setPeriodId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (nextPeriodId?: string) => {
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
  }, []);

  useEffect(() => {
    void load(periodId || undefined);
  }, [load, periodId, portal.pollTick]);

  const totals = data?.totals;
  const councils = data?.councils ?? [];
  const recentProposals = data?.recentProposals ?? [];
  const upcomingEvents = data?.upcomingEvents ?? [];
  const periods = data?.periods ?? [];

  const exportRows = useMemo(() => {
    if (!data) return [] as string[][];
    if (data.scope === "organization") {
      const header = [
        "Council",
        "Campus",
        "Proposals",
        "Approved",
        "Pending",
        "Returned",
        "Rejected",
        "Allocated",
        "Committed",
        "Spent",
        "Remaining",
        "Events",
        "Upcoming events",
      ];
      const rows = councils.map((row) => [
        row.unitName,
        row.campusName ?? "",
        row.proposals,
        row.approved,
        row.pending,
        row.returned,
        row.rejected,
        row.allocated,
        row.committed,
        row.spent,
        row.remaining,
        row.events,
        row.upcomingEvents,
      ]);
      return [header, ...rows];
    }
    const header = ["Proposal", "Status", "Activity", "Event date", "Filed"];
    const rows = (data.proposalRows ?? []).map((proposal) => [
      proposal.title,
      proposalStatusLabel(proposal.status),
      proposal.activityType ?? "",
      proposal.eventDate ?? "",
      proposal.createdAt ?? "",
    ]);
    return [header, ...rows];
  }, [councils, data]);

  const handleExportCsv = () => {
    if (!data) return;
    const csv = exportRows.map((row) => row.map(csvCell).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `smartgov-executive-report-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    pushToast("Report exported", "The current report was downloaded as CSV.", "success");
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">Executive Report</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">
            {isUsg
              ? "Consolidated proposals, budget, and events across every council."
              : "Your council's proposals, budget, and events for the current period."}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void load(periodId || undefined)}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA] cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!data}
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
        <div className="flex items-center gap-2 flex-wrap">
          {periods.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPeriodId(item.id)}
              className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition-colors ${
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
        <div className="bg-white rounded-[16px] hairline-border p-8 text-center text-[13px] text-[#7D8EA1]">
          Building the report…
        </div>
      ) : error ? (
        <div className="bg-white rounded-[16px] hairline-border p-8 text-center">
          <p className="text-[13px] text-[#A64545]">{error}</p>
          <button
            type="button"
            onClick={() => void load(periodId || undefined)}
            className="mt-3 px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#16324F]"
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
                sublabel: `${totals.pending} pending · ${totals.returned} returned`,
              },
              {
                label: "Approved",
                value: totals.approved,
                sublabel: `${totals.approvalRate}% of decided proposals`,
                accent: "success",
                progressPct: totals.approvalRate,
              },
              {
                label: "Budget spent",
                value: formatPhp(totals.spent),
                sublabel: `${formatPhp(totals.allocated)} allocated · ${totals.utilization}% used`,
                accent: "brass",
                progressPct: totals.utilization,
              },
              {
                label: "Events",
                value: totals.events,
                sublabel: `${totals.upcomingEvents} upcoming · ${totals.completedEvents} completed`,
              },
            ]}
            caption={
              data.period
                ? `${data.period.label} · generated ${formatDate(data.generatedAt)}`
                : `Generated ${formatDate(data.generatedAt)}`
            }
          />

          {data.scope === "organization" ? (
            <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
              <div className="px-5 py-4 flex items-center justify-between gap-3 border-b border-[rgba(22,50,79,0.08)]">
                <div>
                  <h2 className="text-[15px] font-semibold text-[#0D2135]">Council scorecard</h2>
                  <p className="text-[11px] text-[#7D8EA1]">Proposals, budget, and events by council.</p>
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
                          No council activity for this period yet.
                        </td>
                      </tr>
                    ) : (
                      councils.map((row) => (
                        <tr key={row.unitId} className="border-t border-[rgba(22,50,79,0.06)]">
                          <td className="px-5 py-3">
                            <p className="font-semibold text-[#0D2135]">{row.unitName}</p>
                            <p className="text-[11px] text-[#7D8EA1]">
                              {[row.campusName, row.unitType].filter(Boolean).join(" · ") || "—"}
                            </p>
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
              <h2 className="text-[15px] font-semibold text-[#0D2135]">This period</h2>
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
                {totals.requests} budget request{totals.requests === 1 ? "" : "s"} this period ·{" "}
                {totals.pendingRequests} awaiting USG review.
              </p>
            </section>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
              <div className="px-5 py-3.5 flex items-center gap-2 border-b border-[rgba(22,50,79,0.08)]">
                <FileText className="w-4 h-4 text-[#16324F]" />
                <h2 className="text-[14px] font-semibold text-[#0D2135]">Recent proposals</h2>
              </div>
              {recentProposals.length === 0 ? (
                <p className="px-5 py-8 text-center text-[12px] text-[#7D8EA1]">No proposals yet.</p>
              ) : (
                <ul className="divide-y divide-[rgba(22,50,79,0.06)]">
                  {recentProposals.map((proposal) => (
                    <li key={proposal.id} className="px-5 py-3 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[12px] font-semibold text-[#0D2135] truncate">{proposal.title}</p>
                        <p className="text-[11px] text-[#7D8EA1]">
                          {[proposal.unitName, proposal.activityType, formatDate(proposal.eventDate)]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      </div>
                      <StatusPill status={proposalPill(proposal.status)} />
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
              <div className="px-5 py-3.5 flex items-center gap-2 border-b border-[rgba(22,50,79,0.08)]">
                <CalendarClock className="w-4 h-4 text-[#A8822F]" />
                <h2 className="text-[14px] font-semibold text-[#0D2135]">Upcoming events</h2>
              </div>
              {upcomingEvents.length === 0 ? (
                <p className="px-5 py-8 text-center text-[12px] text-[#7D8EA1]">No upcoming events.</p>
              ) : (
                <ul className="divide-y divide-[rgba(22,50,79,0.06)]">
                  {upcomingEvents.map((event) => (
                    <li key={event.id} className="px-5 py-3">
                      <p className="text-[12px] font-semibold text-[#0D2135]">{event.title}</p>
                      <p className="text-[11px] text-[#7D8EA1]">
                        {formatDate(event.eventDate)}
                        {event.scope ? ` · ${event.scope}` : ""}
                      </p>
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
