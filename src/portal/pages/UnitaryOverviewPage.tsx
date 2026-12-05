import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Calendar, ClipboardList, RefreshCw } from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import { SummaryStrip } from "../components/ui/SummaryStrip";
import { StatusPill, type PillVariant } from "../components/ui/StatusPill";
import { Reveal } from "../../components/fx/Reveal";

type Period = {
  id: string;
  label: string;
  startsOn: string;
  endsOn: string;
  status: string;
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
  period: Period | null;
  periods: Period[];
  totals: {
    proposals: number;
    approved: number;
    pending: number;
    events: number;
    upcomingEvents: number;
    budgetTotal: number;
    allocated: number;
    spent: number;
    requests: number;
    unreadNotifications: number;
  };
  upcomingEvents: EventItem[];
  recentProposals: ProposalItem[];
};

function php(value: number | null | undefined): string {
  return `₱${Number(value ?? 0).toLocaleString("en-PH", { maximumFractionDigits: 2 })}`;
}

function shortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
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

function pill(status: string): PillVariant {
  if (status === "approved") return "Approved";
  if (status === "rejected" || status === "declined") return "Rejected";
  if (status === "returned") return "Revision Requested";
  if (status === "draft") return "Draft";
  if (status === "submitted" || status === "under_review") return "In Review";
  return "Received";
}

export const UnitaryOverviewPage: React.FC = () => {
  const { pushToast, triggerRefresh } = useAuth();
  const portal = usePortal();
  const { scopeLabel } = useScope();
  const [data, setData] = useState<OverviewData | null>(null);
  const [periodId, setPeriodId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (nextPeriodId?: string) => {
    setLoading(true);
    setError(null);
    try {
      const query = nextPeriodId ? `?periodId=${encodeURIComponent(nextPeriodId)}` : "";
      const res = await fetch(`/api/overview${query}`, { cache: "no-store" });
      const payload = (await res.json().catch(() => ({}))) as OverviewData & { message?: string };
      if (!res.ok || !payload.ok) throw new Error(payload.message ?? "Unable to load the council overview.");
      setData(payload);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the council overview.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(periodId || undefined);
  }, [load, periodId, portal.pollTick]);

  if (loading && !data) {
    return (
      <div className="grid gap-4">
        <div className="h-28 animate-pulse rounded-[16px] bg-[var(--color-canvas-sunk)]" />
        <div className="h-64 animate-pulse rounded-[16px] bg-[var(--color-canvas-sunk)]" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-[16px] bg-white hairline-border p-6 text-center">
        <p className="text-[13px] text-[#A64545]">{error}</p>
        <button
          type="button"
          onClick={() => void load(periodId || undefined)}
          className="mt-3 rounded-[8px] bg-[var(--color-ink)] px-4 py-2 text-[12px] font-semibold text-white cursor-pointer"
        >
          Try again
        </button>
      </div>
    );
  }

  const totals = data?.totals;
  const remaining = Math.max(0, Number(totals?.allocated ?? 0) - Number(totals?.spent ?? 0));
  const utilization = totals && Number(totals.allocated) > 0
    ? Math.min(100, Math.round((Number(totals.spent) / Number(totals.allocated)) * 100))
    : 0;

  return (
    <div className="flex flex-col gap-5">
      <Reveal className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">Unitary dashboard</p>
          <h1 className="font-serif-title mt-1 text-[28px] leading-[36px] font-semibold text-[var(--color-ink-deep)]">
            Student Council overview
          </h1>
          <p className="mt-1 text-[13px] text-[var(--color-ink-soft)]">
            One council, one shared budget, and no local approval queue.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            triggerRefresh();
            void load(periodId || undefined);
            pushToast("Overview refreshed", "Council figures are current.", "success");
          }}
          className="inline-flex h-11 items-center gap-2 self-start rounded-[8px] bg-white hairline-border px-3 text-[12px] font-semibold text-[var(--color-ink)] hover:bg-[var(--color-canvas-sunk)] cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refresh
        </button>
      </Reveal>

      {data && data.periods.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {data.periods.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setPeriodId(item.id);
                void load(item.id);
              }}
              aria-pressed={data.period?.id === item.id}
              className={`rounded-full px-3 py-1.5 text-[11px] font-semibold cursor-pointer transition-colors ${
                data.period?.id === item.id
                  ? "bg-[var(--color-ink)] text-white"
                  : "bg-white hairline-border text-[var(--color-ink-soft)] hover:bg-[var(--color-canvas-sunk)]"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      <section className="rounded-[16px] bg-white hairline-border p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[13px] font-semibold text-[var(--color-ink-deep)]">Student Council</p>
            <p className="mt-0.5 text-[11px] text-[var(--color-ink-soft)]">
              Central authority for {scopeLabel || "your institution"}
            </p>
          </div>
          <Link
            to="/app/government-structure"
            className="text-[11px] font-semibold text-[var(--color-brass-deep)] hover:underline"
          >
            View structure
          </Link>
        </div>
      </section>

      {totals ? (
        <div data-tour="overview-budget">
          <Reveal delay={0.08}>
          <SummaryStrip
            items={[
              { label: "Proposals", value: totals.proposals, sublabel: `All time · ${totals.approved} approved`, accent: "default" },
              { label: "Allocated budget", value: php(totals.allocated), sublabel: `Period · ${php(totals.budgetTotal)} pool total`, accent: "brass" },
              { label: "Spent / Remaining", value: php(totals.spent), sublabel: `${php(remaining)} remaining · ${utilization}% used`, accent: "default", progressPct: utilization },
              { label: "Events", value: totals.events, sublabel: `${totals.upcomingEvents} upcoming`, accent: "default" },
              {
                label: "Alerts",
                value: totals.unreadNotifications,
                sublabel: "Unread notifications",
                accent: totals.unreadNotifications > 0 ? "danger" : "success",
              },
            ]}
            caption={`Proposal and event counts are all time · budget is ${data?.period?.label ?? "current period"}`}
          />
          </Reveal>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section data-tour="overview-events" className="rounded-[16px] bg-white hairline-border overflow-hidden">
          <div className="flex items-center gap-2 border-b border-[rgba(22,50,79,0.08)] px-5 py-3.5">
            <Calendar className="w-4 h-4 text-[var(--color-ink)]" />
            <h2 className="text-[13px] font-semibold text-[var(--color-ink-deep)]">Council calendar</h2>
          </div>
          <div className="divide-y divide-[rgba(22,50,79,0.08)]">
            {(data?.upcomingEvents ?? []).length === 0 ? (
              <p className="px-5 py-8 text-center text-[12px] text-[var(--color-ink-muted)]">
                No upcoming council events yet.
              </p>
            ) : (
              (data?.upcomingEvents ?? []).map((event) => (
                <div key={event.id} className="px-5 py-3">
                  <p className="text-[12px] font-semibold text-[var(--color-ink-deep)]">{event.title}</p>
                  <p className="mt-0.5 text-[11px] text-[var(--color-ink-soft)]">{shortDate(event.eventDate)}</p>
                </div>
              ))
            )}
          </div>
          <div className="border-t border-[rgba(22,50,79,0.08)] px-5 py-3">
            <Link to="/app/events" className="text-[11px] font-semibold text-[var(--color-brass-deep)] hover:underline">
              Open events →
            </Link>
          </div>
        </section>

        <section className="rounded-[16px] bg-white hairline-border overflow-hidden">
          <div className="flex items-center gap-2 border-b border-[rgba(22,50,79,0.08)] px-5 py-3.5">
            <ClipboardList className="w-4 h-4 text-[var(--color-ink)]" />
            <h2 className="text-[13px] font-semibold text-[var(--color-ink-deep)]">Recent work</h2>
          </div>
          <div className="divide-y divide-[rgba(22,50,79,0.08)]">
            {(data?.recentProposals ?? []).length === 0 ? (
              <p className="px-5 py-8 text-center text-[12px] text-[var(--color-ink-muted)]">
                No submissions yet.
              </p>
            ) : (
              (data?.recentProposals ?? []).map((item) => (
                <Link
                  key={item.id}
                  to={`/app/submissions/${item.id}`}
                  className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-[var(--color-canvas)]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-semibold text-[var(--color-ink-deep)]">{item.title}</p>
                    <p className="mt-0.5 text-[11px] text-[var(--color-ink-soft)]">
                      {shortDate(item.createdAt ?? undefined)}
                    </p>
                  </div>
                  <StatusPill status={pill(item.status)} />
                </Link>
              ))
            )}
          </div>
          <div className="border-t border-[rgba(22,50,79,0.08)] px-5 py-3">
            <Link to="/app/submissions" className="text-[11px] font-semibold text-[var(--color-brass-deep)] hover:underline">
              Open submissions →
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
};
