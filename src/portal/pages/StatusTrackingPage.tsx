import React, { useCallback, useMemo, useState } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { AlertTriangle, ArrowRight, ChevronRight, Clock, ShieldCheck } from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import type { AppOutletContext } from "../AppLayout";
import type { Submission, SubmissionStatus } from "../types";
import { StatusPill } from "../components/ui/StatusPill";
import { ProgressSteps } from "../components/ui/ProgressSteps";
import { Timeline } from "../components/ui/Timeline";
import { AiBadge } from "../components/ui/AiBadge";

const PIPELINE_STAGES: SubmissionStatus[] = ["Received", "In Verification", "Revision Requested", "Approved"];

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
  const nowMs = Date.now();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      // Data already loaded via PortalContext
    } finally {
      setLoading(false);
    }
  }, []);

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

  const stageGroups = PIPELINE_STAGES.map((stage) => ({
    stage,
    items: filteredSubmissions.filter((s: any) => s.status === stage),
  }));

  const selectedSub = filteredSubmissions.find((s) => s.id === selectedId) || null;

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
                        onClick={() => setSelectedId(s.id)}
                        className={`w-full flex items-start gap-3 p-3 transition-colors ${selectedId === s.id ? "bg-[#E7D3A1]/20" : "hover:bg-[#FAFAF7]"}`}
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

      {selectedSub && (
        <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
          <div className="px-5 py-4 hairline-b flex items-start justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <h2 className="text-[15px] font-serif-title font-semibold text-[#0D2135]">{selectedSub.title}</h2>
              <StatusPill status={selectedSub.status} />
              <span className="px-2 py-0.5 rounded-[8px] bg-[#F4F2EA] text-[12px] font-mono text-[#0D2135]">
                {selectedSub.refCode}
              </span>
            </div>
            <nav className="flex items-center gap-1.5 text-[12px] text-[#4A6580]">
              <span>{councils.find((c: any) => c.id === selectedSub.councilId)?.shortName || selectedSub.councilId}</span>
              <ChevronRight className="w-3 h-3" />
              <span className="text-[#0D2135] font-medium">Status Tracking</span>
            </nav>
          </div>

          <div className="px-5 py-4 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-[#FAFAF7] rounded-[12px] hairline-border p-4">
              <p className="text-[11px] text-[#7D8EA1] uppercase font-semibold mb-1">Filed</p>
              <p className="text-[13px] text-[#0D2135]">{formatElapsed(selectedSub.submittedAt || selectedSub.createdAt, nowMs)} ago</p>
            </div>
            <div className="bg-[#FAFAF7] rounded-[12px] hairline-border p-4">
              <p className="text-[11px] text-[#7D8EA1] uppercase font-semibold mb-1">Current Step</p>
              <p className="text-[13px] font-semibold text-[#A8822F]">Step {selectedSub.reviewStep || 1}/4</p>
            </div>
            <div className="bg-[#FAFAF7] rounded-[12px] hairline-border p-4">
              <p className="text-[11px] text-[#7D8EA1] uppercase font-semibold mb-1">Stage Duration</p>
              <p className="text-[13px] text-[#0D2135]">
                {formatElapsed(selectedSub.stepEnteredAt || selectedSub.updatedAt || selectedSub.createdAt, nowMs)}
              </p>
            </div>
          </div>

          <section className="px-5 py-4 border-t border-[rgba(22,50,79,0.08)]">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[14px] font-serif-title font-semibold text-[#0D2135]">Review Pipeline</h2>
              <AiBadge label="SLA: 3 days per step" compact />
            </div>
            <ProgressSteps
              steps={["Received", "Verification", "Requirements", "Decision"]}
              currentStep={selectedSub.reviewStep || 1}
              onSelectStep={() => pushToast("Review steps are managed in Verification & Feedback", "", "info")}
            />
          </section>

          <section className="px-5 py-4 border-t border-[rgba(22,50,79,0.08)]">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[14px] font-serif-title font-semibold text-[#0D2135]">Timeline</h2>
            </div>
            <Timeline
              entries={(selectedSub.timeline || []).map((t: any) => ({
                id: t.id,
                status: t.status,
                step: t.step,
                stepLabel: t.stepLabel,
                action: t.action,
                actorId: t.actorId,
                actorName: t.actorName,
                note: t.note,
                timestamp: t.timestamp,
              }))}
            />
          </section>
        </section>
      )}
    </div>
  );
};