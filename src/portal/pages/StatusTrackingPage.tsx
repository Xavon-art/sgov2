import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { ArrowRight, CalendarClock, CheckCircle2, X, XCircle } from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import type { AppOutletContext } from "../AppLayout";
import type { Submission, SubmissionStatus } from "../types";
import { StatusPill } from "../components/ui/StatusPill";

const PIPELINE_STAGES: SubmissionStatus[] = ["Received", "In Verification", "Revision Requested", "Approved"];

/** Same pending-claim rule as the Events page; honored or denied rows are done. */
function isPendingClaim(event: {
  honorStatus?: string;
  status?: string;
  cancelledAt?: string | null;
}): boolean {
  if (event.cancelledAt || event.status === "cancelled") return false;
  if (event.honorStatus === "honored" || event.status === "honored") return false;
  if (event.honorStatus === "not_honored" || event.status === "rejected") return false;
  return event.honorStatus === "pending" || event.status === "claimed";
}

function formatElapsed(fromIso: string, toMs: number): string {
  const diffMs = Math.max(0, toMs - new Date(fromIso).getTime());
  const totalMinutes = Math.floor(diffMs / 60000);
  if (totalMinutes < 1) return "under 1m";
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours < 24) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

export const StatusTrackingPage: React.FC = () => {
  const navigate = useNavigate();
  const { globalSearch } = useOutletContext<AppOutletContext>();
  const { pushToast } = useAuth();
  const portal = usePortal();
  const { councils, isUsg, isReadOnlyView, effectiveCouncilId } = useScope();

  const submissions = portal.submissions as any[];

  const [loading, setLoading] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [eventQueue, setEventQueue] = useState<Array<{
    id: string;
    title: string;
    eventDate: string;
    venue?: string | null;
    scope?: string;
    unitId?: string | null;
    honorStatus?: string;
    status?: string;
    source?: string;
    createdBy?: string;
    canDecide?: boolean;
    claimNote?: string | null;
    cancelledAt?: string | null;
  }>>([]);
  const [denyTarget, setDenyTarget] = useState<string | null>(null);
  const [denyReason, setDenyReason] = useState("");
  const [eventBusy, setEventBusy] = useState("");

  const loadEvents = useCallback(async () => {
    try {
      const res = await fetch("/api/events", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok || !Array.isArray(data.events)) return;
      setEventQueue(data.events);
    } catch {
      setEventQueue([]);
    }
  }, []);

  useEffect(() => {
    setNowMs(Date.now());
    void loadEvents();
  }, [loadEvents, portal.pollTick]);

  const decideEvent = async (id: string, decision: "honored" | "not_honored", note: string) => {
    if (decision === "not_honored" && note.trim().length < 3) {
      pushToast("Reason required", "Write why the event is denied.", "error");
      return;
    }
    setEventBusy(id);
    try {
      const res = await fetch(`/api/events/${encodeURIComponent(id)}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, note: note.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.message || "Could not save the decision.");
      setEventQueue((current) =>
        current.map((event) =>
          event.id === id
            ? { ...event, honorStatus: decision, status: decision === "honored" ? "honored" : "rejected", canDecide: false }
            : event,
        ),
      );
      setDenyTarget(null);
      setDenyReason("");
      pushToast(
        decision === "honored" ? "Event approved" : "Event denied",
        decision === "honored" ? "It is now on the calendar." : "The council sees your reason.",
        "success",
      );
    } catch (error) {
      pushToast("Decision failed", error instanceof Error ? error.message : "Try again.", "error");
    } finally {
      setEventBusy("");
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      await Promise.all([loadEvents(), Promise.resolve(portal.triggerRefresh())]);
    } finally {
      setLoading(false);
    }
  }, [loadEvents, portal]);

  const filteredSubmissions = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    return submissions.filter((s: any) => {
      const matchCouncil = !isUsg || isReadOnlyView ? s.councilId === effectiveCouncilId : true;
      const matchQuery =
        !q ||
        s.title.toLowerCase().includes(q) ||
        s.refCode.toLowerCase().includes(q) ||
        s.docType.toLowerCase().includes(q);
      return matchCouncil && matchQuery;
    });
  }, [submissions, globalSearch, isUsg, isReadOnlyView, effectiveCouncilId]);

  const pendingEvents = useMemo(
    () =>
      eventQueue.filter((event) => {
        if (!isPendingClaim(event)) return false;
        if (isUsg) return event.source !== "usg";
        return event.unitId === effectiveCouncilId || event.createdBy === portal.user.id;
      }),
    [eventQueue, isUsg, effectiveCouncilId, portal.user.id],
  );
  const pendingEventCount = pendingEvents.length;

  const stageGroups = PIPELINE_STAGES.map((stage) => ({
    stage,
    items: filteredSubmissions.filter((s: any) => s.status === stage),
  }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">Status Tracking</h1>
          <p className="text-[13px] text-[#4A6580] mt-1">End-to-end submission progress tracker for every council.</p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="px-4 py-2 rounded-[8px] bg-[#16324F] hover:bg-[#0D2135] text-white text-[12px] font-semibold cursor-pointer disabled:opacity-60"
        >
          {loading ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {(isUsg || pendingEventCount > 0) && (
        <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
          <div className="px-5 py-3.5 hairline-b flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#A8822F]" />
              <h2 className="text-[14px] font-semibold text-[#0D2135]">Event approvals</h2>
              <span className="px-2 py-0.5 rounded-full bg-[#F7EFD8] text-[#A8822F] text-[10px] font-semibold tabular-nums">
                {pendingEventCount}
              </span>
            </div>
            <button
              type="button"
              onClick={() => navigate("/app/events")}
              className="text-[11px] font-semibold text-[#16324F] hover:underline cursor-pointer"
            >
              Open events
            </button>
          </div>
          <div className="divide-y divide-[rgba(22,50,79,0.08)]">
            {pendingEventCount === 0 ? (
              <p className="px-5 py-5 text-[12px] text-[#7D8EA1]">
                {isUsg ? "No council events are waiting for a decision." : "No event is waiting for USG approval."}
              </p>
            ) : (
              pendingEvents.map((event) => {
                const council = councils.find((c: any) => c.id === event.unitId);
                return (
                  <div key={event.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[12px] font-semibold text-[#0D2135] truncate">{event.title}</p>
                      <p className="text-[11px] text-[#4A6580]">
                        {council?.shortName || "Council"} · {event.eventDate}
                        {event.venue ? ` · ${event.venue}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {event.canDecide ? (
                        <>
                          <button
                            type="button"
                            disabled={eventBusy === event.id}
                            onClick={() => decideEvent(event.id, "honored", "")}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-[#4F7A5A] text-white text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                          </button>
                          <button
                            type="button"
                            disabled={eventBusy === event.id}
                            onClick={() => { setDenyTarget(event.id); setDenyReason(""); }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-[8px] bg-[#A64545] text-white text-[11px] font-semibold disabled:opacity-50 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" /> Deny
                          </button>
                        </>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-[#F7EFD8] text-[#A8822F] text-[10px] font-semibold">
                          Waiting for USG
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
        {stageGroups.map((group) => {
          const color = group.stage === "Received" ? "#4A6580" : group.stage === "In Verification" ? "#A8822F" : group.stage === "Revision Requested" ? "#B8693A" : "#4F7A5A";
          return (
            <div key={group.stage} className="bg-white rounded-[16px] hairline-border overflow-hidden flex flex-col">
              <div className="px-4 py-3 hairline-b flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className={`w-8 h-8 rounded-full flex items-center justify-center ${color}`}>
                    <ArrowRight className="w-4 h-4 text-white" />
                  </div>
                  <span className="text-[11px] font-semibold text-[#0D2135] uppercase tracking-wider">
                    {group.stage}
                  </span>
                </div>
                <span className="text-[12px] font-semibold text-[#4A6580]">{group.items.length}</span>
              </div>
              <div className="divide-y divide-[rgba(22,50,79,0.08)] overflow-y-auto max-h-[60vh]">
                {group.items.length === 0 ? (
                  <div className="p-4 text-center text-[#7D8EA1] text-[12px]">None</div>
                ) : (
                  group.items.map((s: any) => {
                    const council = councils.find((c: any) => c.id === s.councilId);
                    const days = Math.max(0, Math.floor((nowMs - new Date(s.updatedAt).getTime()) / (1000 * 60 * 60 * 24)));
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => navigate(`/app/submissions/${s.id}`)}
                        className="w-full flex items-start gap-3 p-3 transition-colors hover:bg-[#FAFAF7]"
                      >
                        <div className="min-w-0">
                          <p className="text-[12px] font-medium text-[#0D2135] truncate">{s.title}</p>
                          <p className="text-[11px] text-[#7D8EA1] truncate">
                            Ref: {s.refCode} · {council?.shortName || s.councilId}
                          </p>
                          <p className="text-[11px] text-[#4A6580]">
                            {days === 0 ? "Just updated" : `${days} day${days !== 1 ? "s" : ""} ago`}
                          </p>
                        </div>
                        <StatusPill status={s.status} />
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>

      {denyTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(13,33,53,0.45)] p-4">
          <div className="w-full max-w-md bg-white rounded-[16px] shadow-xl hairline-border p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-semibold text-[#0D2135]">Deny event</h2>
                <p className="text-[12px] text-[#4A6580] mt-1">The council will see your reason.</p>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => { setDenyTarget(null); setDenyReason(""); }}
                className="text-[#7D8EA1] hover:text-[#0D2135] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <label className="block mt-4 text-[11px] font-semibold text-[#4A6580]" htmlFor="event-deny-reason">
              Reason
            </label>
            <textarea
              id="event-deny-reason"
              value={denyReason}
              onChange={(e) => setDenyReason(e.target.value)}
              rows={3}
              placeholder="Why is this event not honoured?"
              className="mt-1.5 w-full rounded-[8px] hairline-border px-3 py-2 text-[12px] text-[#0D2135] outline-none focus:border-[#16324F]"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => { setDenyTarget(null); setDenyReason(""); }}
                className="px-3 py-2 rounded-[8px] hairline-border text-[12px] font-semibold text-[#4A6580] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={eventBusy === denyTarget || denyReason.trim().length < 3}
                onClick={() => void decideEvent(denyTarget, "not_honored", denyReason)}
                className="px-3 py-2 rounded-[8px] bg-[#A64545] text-white text-[12px] font-semibold disabled:opacity-50 cursor-pointer"
              >
                {eventBusy === denyTarget ? "Saving…" : "Deny event"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
