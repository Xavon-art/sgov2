import React, { useEffect, useEffectEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  ClipboardList,
  FilePlus2,
  RefreshCw,
} from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import { SummaryStrip } from "../components/ui/SummaryStrip";
import { StatusPill, type PillVariant } from "../components/ui/StatusPill";
import { Reveal } from "../../components/fx/Reveal";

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
  periods: Period[];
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
  const { pushToast, triggerRefresh } = useAuth();
  const portal = usePortal();
  const { isUsg, isReadOnlyView, ownCouncil, viewedCouncil, can } = useScope();

  const [data, setData] = useState<OverviewData | null>(null);
  const [periodId, setPeriodId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useEffectEvent(async (nextPeriodId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const query = nextPeriodId ? `?periodId=${encodeURIComponent(nextPeriodId)}` : "";
      const res = await fetch(`/api/overview${query}`, { cache: "no-store" });
      const payload = (await res.json().catch(() => ({}))) as OverviewData & { message?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.message || "Unable to load the overview.");
      setData(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load the overview.");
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
  const period = data?.period ?? null;
  const periods = data?.periods ?? [];
  const councilsData = data?.councils ?? [];
  const upcomingEvents = data?.upcomingEvents ?? [];
  const recentProposals = data?.recentProposals ?? [];
  const remainingBudget = Math.max(0, Number(totals?.allocated ?? 0) - Number(totals?.spent ?? 0));

  // A USG account previewing a council gets an organization-scoped payload:
  // there is no councilId API parameter in this slice, so never present those
  // university totals as if they belonged to the council.
  const readOnlyCouncilView = Boolean(
    portal.viewingCouncilId && isReadOnlyView && data?.scope !== "unit",
  );
  const showLsgView = !isUsg || (isReadOnlyView && !readOnlyCouncilView);
  const activeCouncil = showLsgView ? (isReadOnlyView ? viewedCouncil : ownCouncil) : null;
  const budgetLabel = period?.label ?? "Current budget period";

  const handleRefresh = () => {
    // Session-derived announcements and permissions live outside this fetch.
    triggerRefresh();
    pushToast("Overview refreshed", "Showing the latest data.", "info");
  };

  if (loading && !data) {
    return (
      <div className="space-y-4" aria-busy="true">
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
          className="mt-3 px-3 py-2 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer"
        >
          Try again
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <Reveal className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">
              Overview
            </h1>
            {showLsgView && activeCouncil && (
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--color-brass-soft)]/35 text-[var(--color-brass)]">
                {activeCouncil.shortName}
              </span>
            )}
          </div>
          <p className="text-[13px] text-[#4A6580] mt-1">
            {showLsgView
              ? `${activeCouncil?.name ?? "Local Student Government"} · ${budgetLabel}`
              : "University-wide dashboard for the USG office."}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap no-print">
          <button
            type="button"
            onClick={handleRefresh}
            className="inline-flex items-center gap-2 px-3 py-2 rounded-[8px] bg-[var(--color-canvas)] hairline-border text-[12px] font-semibold text-[var(--color-ink-soft)] hover:bg-[var(--color-canvas-sunk)] cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" />
            <span>Refresh</span>
          </button>
          {showLsgView && can.createDraft && (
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
      </Reveal>

      {readOnlyCouncilView && (
        <div className="bg-white rounded-[16px] hairline-border px-4 py-3 flex items-start gap-2.5 border-l-4 border-l-[#C9A24B]">
          <AlertCircle className="w-4 h-4 text-[#A8822F] mt-0.5 shrink-0" />
          <p className="text-[12px] text-[#4A6580]">
            Read-only council view · the figures below are university-wide. Open the report scorecard for
            council-level detail.
          </p>
        </div>
      )}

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
              aria-pressed={period?.id === item.id}
              className={`px-3 py-1.5 rounded-full text-[11px] font-semibold cursor-pointer transition-colors ${
                period?.id === item.id
                  ? "bg-[#16324F] text-white"
                  : "bg-white hairline-border text-[#4A6580] hover:bg-[#F4F2EA]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {totals && (
        <div data-tour="overview-budget">
        <Reveal delay={0.08}>
        <SummaryStrip
          items={[
            {
              label: "Proposals",
              value: totals.proposals,
              sublabel: `All time · ${totals.approved} approved · ${totals.pending} pending`,
              accent: "default",
            },
            {
              label: "Budget spent",
              value: formatPhp(totals.spent),
              sublabel: `${budgetLabel} · ${formatPhp(totals.allocated)} allocated · ${formatPhp(remainingBudget)} remaining · ${totals.utilization}% used`,
              accent: "brass",
              progressPct: totals.utilization,
            },
            {
              label: "Events",
              value: totals.events,
              sublabel: `All time · ${totals.upcomingEvents} upcoming`,
              accent: "default",
            },
            {
              label: "Alerts",
              value: totals.unreadNotifications,
              sublabel: "Unread notifications",
              accent: totals.unreadNotifications > 0 ? "danger" : "success",
            },
          ]}
          caption={`Proposal and event counts are all time · budget is ${budgetLabel}`}
        />
        </Reveal>
        </div>
      )}

      {isUsg && !isReadOnlyView && councilsData.length > 0 && (
        <section className="bg-white rounded-[16px] hairline-border p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Council scorecard</h2>
            <p className="text-[11px] text-[#7D8EA1] mt-1">
              {councilsData.length} councils · proposal and event counts all time · budget for {budgetLabel}.
            </p>
          </div>
          <Link
            to="/app/reports"
            className="inline-flex items-center justify-center gap-2 px-3 py-2 rounded-[8px] hairline-border text-[12px] font-semibold text-[#16324F] hover:bg-[#F4F2EA] cursor-pointer no-print"
          >
            View full report
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section data-tour="overview-events" className="bg-white rounded-[16px] hairline-border overflow-hidden">
          <div className="px-5 py-3.5 flex items-center gap-2 border-b border-[rgba(22,50,79,0.08)]">
            <Calendar className="w-4 h-4 text-[#16324F]" />
            <h2 className="text-[14px] font-semibold text-[#0D2135]">Upcoming events</h2>
            <span className="ml-auto text-[11px] text-[#7D8EA1]">All time</span>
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
                    <p className="text-[11px] text-[#7D8EA1]">{formatShortDate(event.eventDate)}</p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section data-tour="overview-submissions" className="bg-white rounded-[16px] hairline-border overflow-hidden">
          <div className="px-5 py-3.5 flex items-center gap-2 border-b border-[rgba(22,50,79,0.08)]">
            <ClipboardList className="w-4 h-4 text-[#16324F]" />
            <h2 className="text-[14px] font-semibold text-[#0D2135]">Recent proposals</h2>
            <span className="ml-auto text-[11px] text-[#7D8EA1]">All time</span>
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
                      <p className="text-[11px] text-[#7D8EA1]">{formatShortDate(proposal.createdAt ?? "")}</p>
                    </div>
                    <StatusPill status={proposalPill(proposal.status)} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
