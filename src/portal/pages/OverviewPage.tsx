import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useOutletContext } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  ClipboardList,
  FilePlus2,
  Megaphone,
  MessageSquareWarning,
  Wallet,
  RefreshCw,
} from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import type { AppOutletContext } from "../AppLayout";
import { SummaryStrip } from "../components/ui/SummaryStrip";
import { StatusPill, type PillVariant } from "../components/ui/StatusPill";

function formatPhp(value: number | null | undefined): string {
  return `₱${Number(value ?? 0).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;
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

type CouncilCard = {
  unitId: string;
  unitName: string;
  unitType: string;
  campusName: string | null;
  proposals: number;
  approved: number;
  pending: number;
  allocated: number;
  spent: number;
  remaining: number;
};

type EventItem = {
  id: string;
  title: string;
  eventDate: string;
  status?: string;
  cancelledAt?: string | null;
};

type ProposalItem = {
  id: string;
  title: string;
  status: string;
  createdAt?: string | null;
};

type OverviewData = {
  ok: boolean;
  scope: "organization" | "unit";
  period: Period | null;
  totals: {
    proposals: number;
    approved: number;
    pending: number;
    events: number;
    upcomingEvents: number;
    budgetTotal: number;
    allocated: number;
    spent: number;
    utilization: number;
    requests: number;
    pendingRequests: number;
    unreadNotifications: number;
  };
  councils: CouncilCard[];
  upcomingEvents: EventItem[];
  recentProposals: ProposalItem[];
};

export const OverviewPage: React.FC = () => {
  const navigate = useNavigate();
  const { globalSearch } = (useOutletContext<AppOutletContext>() as AppOutletContext) ?? {
    globalSearch: "",
  };
  const { announcements, pushToast, triggerRefresh } = useAuth();
  const portal = usePortal();
  const {
    councils,
    isUsg,
    isReadOnlyView,
    effectiveCouncilId,
    ownCouncil,
    viewedCouncil,
    can,
  } = useScope();

  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/overview", { cache: "no-store" });
      const payload = (await res.json().catch(() => ({}))) as OverviewData & { message?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.message || "Unable to load the overview.");
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load the overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, portal.pollTick]);

  const totals = data?.totals;
  const period = data?.period ?? null;
  const councilsData = data?.councils ?? [];
  const upcomingEvents = data?.upcomingEvents ?? [];
  const recentProposals = data?.recentProposals ?? [];
  const periods: Period[] = [];

  const activeCouncil = isReadOnlyView ? viewedCouncil : ownCouncil;
  const showLsgView = !isUsg || isReadOnlyView;

  const handleRefresh = () => {
    void load();
    pushToast("Overview refreshed", "Showing the latest data.", "info");
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-16 bg-white rounded-[16px] hairline-border animate-pulse" />
        <div className="h-32 bg-white rounded-[16px] hairline-border animate-pulse" />
        <div className="h-64 bg-white rounded-[16px] hairline-border animate-pulse" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white rounded-[16px] hairline-border p-8 text-center">
        <p className="text-[13px] text-[#A64545]">{error}</p>
        <button
          type="button"
          onClick={handleRefresh}
          className="mt-3 px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#16324F]"
        >
          Try again
        </button>
      </div>
    );
  }

  const announcement = announcements[0] ?? null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">
              Overview
            </h1>
            {showLsgView && activeCouncil && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#E7D3A1]/35 text-[#A8822F]">
                {activeCouncil.shortName}
              </span>
            )}
          </div>
          <p className="text-[13px] text-[#4A6580] mt-1">
            {showLsgView
              ? `${activeCouncil?.name ?? "Local Student Government"} · A.Y. 2026–2027`
              : "University-wide dashboard for the USG office."}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#4A6580] hover:bg-[#F4F2EA] cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Refresh</span>
          </button>
          {can.createDraft && !showLsgView ? null : can.createDraft && (
            <button
              type="button"
              onClick={() => navigate("/app/submissions/new")}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] text-[#0D2135] text-[13px] font-semibold cursor-pointer"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>New submission</span>
            </button>
          )}
        </div>
      </div>

      {announcement && (
        <div className="bg-white rounded-[16px] hairline-border px-4 py-3 flex items-start justify-between gap-3 border-l-4 border-l-[#16324F]">
          <div className="flex items-start gap-2.5">
            <Megaphone className="w-4 h-4 text-[#A8822F] mt-0.5 shrink-0" />
            <div>
              <p className="text-[13px] font-semibold text-[#0D2135]">USG Advisory: {announcement.title}</p>
              <p className="text-[12px] text-[#4A6580] mt-0.5">{announcement.message}</p>
            </div>
          </div>
          <span className="text-[11px] text-[#7D8EA1] shrink-0">
            {formatShortDate(announcement.createdAt)}
          </span>
        </div>
      )}

      {totals && (
        <SummaryStrip
          items={[
            {
              label: "Proposals",
              value: totals.proposals,
              sublabel: `${totals.approved} approved · ${totals.pending} pending`,
              accent: "default",
            },
            {
              label: "Budget",
              value: formatPhp(totals.spent),
              sublabel: `${formatPhp(totals.allocated)} allocated · ${totals.utilization}% used`,
              accent: "brass",
              progressPct: totals.utilization,
            },
            {
              label: "Events",
              value: totals.events,
              sublabel: `${totals.upcomingEvents} upcoming`,
              accent: "default",
            },
            {
              label: "Alerts",
              value: totals.unreadNotifications,
              sublabel: "Unread notifications",
              accent: totals.unreadNotifications > 0 ? "danger" : "success",
            },
          ]}
          caption={
            period ? `${period.label}` : ""
          }
        />
      )}

      {isUsg && !isReadOnlyView && totals ? (
        <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
          <div className="px-5 py-3.5 hairline-b flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[#0D2135]">Council status</h2>
              <p className="text-[11px] text-[#7D8EA1]">All LSG councils under your umbrella.</p>
            </div>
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
                  <th className="text-right font-semibold px-3 py-2.5">Spent</th>
                  <th className="text-right font-semibold px-3 py-2.5">Remaining</th>
                  <th className="text-right font-semibold px-5 py-2.5">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(22,50,79,0.06)]">
                {councilsData.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-5 py-8 text-center text-[#7D8EA1]">
                      No council data available for this period.
                    </td>
                  </tr>
                ) : (
                  councilsData.map((council) => (
                    <tr key={council.unitId} className="hover:bg-[#FAFAF7] transition-colors">
                      <td className="px-5 py-3">
                        <p className="font-semibold text-[#0D2135]">{council.unitName}</p>
                        <p className="text-[11px] text-[#7D8EA1]">
                          {[council.campusName, council.unitType].filter(Boolean).join(" · ") || "—"}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums">{council.proposals}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-[#4F7A5A]">{council.approved}</td>
                      <td className="px-3 py-3 text-right tabular-nums text-[#A8822F]">{council.pending}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{formatPhp(council.allocated)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{formatPhp(council.spent)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{formatPhp(council.remaining)}</td>
                      <td className="px-5 py-3 text-right">
                        <Link
                          to="/app/budget"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-white hairline-border text-[11px] font-semibold text-[#16324F] hover:bg-[#F4F2EA]"
                        >
                          <Wallet className="w-3 h-3" />
                          View
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : showLsgView && totals ? (
        <section className="bg-white rounded-[16px] hairline-border p-5">
          <h2 className="text-[15px] font-semibold text-[#0D2135]">Your council this period</h2>
          <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              { label: "Proposals", value: String(totals.proposals) },
              { label: "Approved", value: String(totals.approved) },
              { label: "Pending", value: String(totals.pending) },
              { label: "Alerts", value: String(totals.unreadNotifications) },
            ].map((item) => (
              <div key={item.label} className="rounded-[10px] bg-[#FAFAF7] hairline-border px-3 py-2.5">
                <p className="text-[10px] uppercase tracking-wider text-[#7D8EA1] font-semibold">
                  {item.label}
                </p>
                <p className="text-[15px] font-semibold text-[#0D2135] tabular-nums mt-0.5">{item.value}</p>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
          <div className="px-5 py-3.5 flex items-center gap-2 border-b border-[rgba(22,50,79,0.08)]">
            <Calendar className="w-4 h-4 text-[#16324F]" />
            <h2 className="text-[14px] font-semibold text-[#0D2135]">Upcoming events</h2>
          </div>
          {upcomingEvents.length === 0 ? (
            <p className="px-5 py-8 text-center text-[12px] text-[#7D8EA1]">No upcoming events.</p>
          ) : (
            <ul className="divide-y divide-[rgba(22,50,79,0.06)]">
              {upcomingEvents.map((event) => (
                <li key={event.id} className="px-5 py-3">
                  <p className="text-[12px] font-semibold text-[#0D2135]">{event.title}</p>
                  <p className="text-[11px] text-[#7D8EA1]">{formatShortDate(event.eventDate)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
          <div className="px-5 py-3.5 flex items-center gap-2 border-b border-[rgba(22,50,79,0.08)]">
            <ClipboardList className="w-4 h-4 text-[#16324F]" />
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
                    <p className="text-[11px] text-[#7D8EA1]">{formatShortDate(proposal.createdAt ?? "")}</p>
                  </div>
                  <StatusPill status={proposalPill(proposal.status)} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
