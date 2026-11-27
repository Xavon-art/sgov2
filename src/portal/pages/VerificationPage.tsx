import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Clock,
  Download,
  Eye,
  FileText,
  History,
  ListChecks,
  MessageSquare,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import type { AppOutletContext } from "../AppLayout";
import type { SubmissionStatus } from "../types";
import { StatusPill } from "../components/ui/StatusPill";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { DocumentPreviewModal } from "../components/ui/DocumentPreviewModal";
import { ProgressSteps } from "../components/ui/ProgressSteps";
import { Timeline } from "../components/ui/Timeline";
import { AiBadge } from "../components/ui/AiBadge";

const REVIEW_STEPS = [
  { step: 1, label: "Intake & Details" },
  { step: 2, label: "Document Verification" },
  { step: 3, label: "Requirements Checklist" },
  { step: 4, label: "Final Decision" },
];

function formatDateTime(iso?: string): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-PH", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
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

type Dossier = {
  id: string;
  councilId: string;
  refCode: string;
  title: string;
  docType: string;
  status: SubmissionStatus;
  submitterName: string;
  relatedEvent: string;
  amountRequested: number;
  description: string;
  submittedAt: string;
  updatedAt: string;
  createdAt: string;
  reviewStep: number;
  decidedAt?: string;
  reviewStartedAt?: string;
  stepEnteredAt?: string;
  declinedAtStep?: number;
  decidedByName?: string;
  reviewerComment: string;
  documents: Array<{
    id: string;
    name: string;
    mime: string;
    uploadedAt: string;
  }>;
  timeline: Array<{
    id: string;
    status: SubmissionStatus;
    step?: number;
    stepLabel?: string;
    action?: string;
    actorId: string;
    actorName: string;
    note: string;
    timestamp: string;
  }>;
};

export const VerificationPage: React.FC = () => {
  const { id: detailId } = useParams();
  const navigate = useNavigate();
  const { pushToast, triggerRefresh } = useAuth();
  const portal = usePortal();
  const { isUsg, isReadOnlyView, effectiveCouncilId, can, ownCouncil } = useScope();

  const submissions = portal.submissions as any[];
  const councils = portal.councils;

  // Queue state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkDecision, setBulkDecision] = useState<"Approved" | "Revision Requested" | null>(null);
  const [bulkComment, setBulkComment] = useState("");
  const [bulkWorking, setBulkWorking] = useState(false);

  // Detail dossier state
  const [dossier, setDossier] = useState<Dossier | null>(null);
  const [dossierError, setDossierError] = useState<string | null>(null);
  const [checklist, setChecklist] = useState<Array<{ id: string; label: string; hint: string; checked: boolean }>>([]);
  const [comment, setComment] = useState("");

  // Decision modals
  const [approveConfirmOpen, setApproveConfirmOpen] = useState(false);
  const [declineModalType, setDeclineModalType] = useState<"Revision Requested" | "Rejected" | null>(null);
  const [declineReason, setDeclineReason] = useState("");
  const [undoModalOpen, setUndoModalOpen] = useState(false);
  const [undoReason, setUndoReason] = useState("");
  const [submittingDecision, setSubmittingDecision] = useState(false);

  const [previewDoc, setPreviewDoc] = useState<{ id: string; name: string } | null>(null);

  const filteredSubmissions = useMemo(() => {
    return submissions.filter((s: any) => {
      const matchCouncil = !isUsg || isReadOnlyView ? s.councilId === effectiveCouncilId : true;
      return matchCouncil;
    });
  }, [submissions, isUsg, isReadOnlyView, effectiveCouncilId]);

  const awaitingQueue = filteredSubmissions.filter(
    (s: any) => s.status === "Received" || s.status === "In Verification"
  );

  const loadDossier = useCallback(async () => {
    if (!detailId) return;
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(detailId)}`);
      if (!res.ok) throw new Error("Unable to load submission.");
      const data = await res.json();
      const task = data.task || data;
      setDossier({
        id: task.id || detailId,
        councilId: task.unitId || task.councilId || "",
        refCode: `GS-${String(task.id || detailId).slice(0, 8).toUpperCase()}`,
        title: task.title || task.details || "Untitled",
        docType: "Resolution",
        status: (task.status as SubmissionStatus) || "Received",
        submitterName: task.submittedBy || "Unknown",
        relatedEvent: task.title || "",
        amountRequested: 0,
        description: task.details || "",
        submittedAt: task.createdAt || new Date().toISOString(),
        updatedAt: task.updatedAt || new Date().toISOString(),
        createdAt: task.createdAt || new Date().toISOString(),
        reviewStep: 1,
        timeline: [],
        documents: task.documents || [],
      } as unknown as Dossier);
      setDossierError(null);
    } catch (err) {
      setDossierError(err instanceof Error ? err.message : "Unable to load submission.");
    }
  }, [detailId]);

  useEffect(() => {
    if (detailId) {
      loadDossier();
    }
  }, [detailId, loadDossier]);

  const handleStartReview = async () => {
    if (!dossier) return;
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(dossier.id)}/start-review`, {
        method: "POST",
      });
      if (!res.ok) throw new Error("Unable to start review.");
      setDossier((prev) => (prev ? { ...prev, status: "In Verification" as const, reviewStep: 1 } : prev));
      triggerRefresh();
      pushToast("Review started", "Step 1 (Intake & Details) opened.", "success");
    } catch (err) {
      pushToast("Start review failed", err instanceof Error ? err.message : "Unable to start review.", "error");
    }
  };

  const handleAdvanceStep = async (nextStep: 1 | 2 | 3 | 4) => {
    if (!dossier) return;
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(dossier.id)}/step`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ step: nextStep, note: comment.trim() || undefined }),
      });
      if (!res.ok) throw new Error("Unable to advance step.");
      setDossier((prev) => (prev ? { ...prev, reviewStep: nextStep } : prev));
      triggerRefresh();
      pushToast(`Step ${nextStep}/4`, "Progress updated for LSG.", "success");
    } catch (err) {
      setDossierError(err instanceof Error ? err.message : "Unable to update step.");
    }
  };

  const handleApprove = async () => {
    if (!dossier) return;
    setSubmittingDecision(true);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(dossier.id)}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: "Approved", reason: comment.trim() }),
      });
      if (!res.ok) throw new Error("Approval failed.");
      setDossier((prev) => (prev ? { ...prev, status: "Approved" as const } : prev));
      setApproveConfirmOpen(false);
      triggerRefresh();
      pushToast("Submission approved", "Transmitted to LSG.", "success");
    } catch (err) {
      setDossierError(err instanceof Error ? err.message : "Approval failed.");
    } finally {
      setSubmittingDecision(false);
    }
  };

  const handleDecline = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dossier || !declineModalType || !declineReason.trim()) return;
    setSubmittingDecision(true);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(dossier.id)}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision: declineModalType, reason: declineReason.trim() }),
      });
      if (!res.ok) throw new Error("Review decision failed.");
      setDossier((prev) => (prev ? { ...prev, status: declineModalType } : prev));
      setDeclineModalType(null);
      setDeclineReason("");
      triggerRefresh();
      pushToast(
        declineModalType === "Rejected" ? "Submission declined" : "Revision requested",
        `Recorded decision.`,
        "info"
      );
    } catch (err) {
      setDossierError(err instanceof Error ? err.message : "Review decision failed.");
    } finally {
      setSubmittingDecision(false);
    }
  };

  const handleUndo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dossier || !undoReason.trim()) return;
    setSubmittingDecision(true);
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(dossier.id)}/undo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: undoReason.trim() }),
      });
      if (!res.ok) throw new Error("Undo failed.");
      setDossier((prev) => (prev ? { ...prev, status: "In Verification" as const } : prev));
      setUndoModalOpen(false);
      setUndoReason("");
      triggerRefresh();
      pushToast("Decision undone", "Reopened for continued review.", "success");
    } catch (err) {
      setDossierError(err instanceof Error ? err.message : "Undo failed.");
    } finally {
      setSubmittingDecision(false);
    }
  };

  const handleResubmit = async (sub: any, note: string) => {
    try {
      const res = await fetch(`/api/tasks/${encodeURIComponent(sub.id)}/submit`, {
        method: "POST",
      });
      if (!res.ok) throw new Error("Resubmit failed.");
      pushToast("Resubmitted", `${sub.refCode} returned to USG queue.`, "success");
      triggerRefresh();
    } catch (err) {
      pushToast("Resubmit failed", err instanceof Error ? err.message : "Unable to resubmit.", "error");
    }
  };

  const handleBulkSubmit = async () => {
    if (!bulkDecision) return;
    if (bulkDecision === "Revision Requested" && !bulkComment.trim()) {
      pushToast("Comment required", "Please enter feedback.", "warning");
      return;
    }
    setBulkWorking(true);
    try {
      for (const id of selectedIds) {
        await fetch(`/api/tasks/${encodeURIComponent(id)}/decision`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ decision: bulkDecision, reason: bulkComment.trim() }),
        });
      }
      pushToast("Bulk review applied", `Updated ${selectedIds.length} submission(s).`, "success");
      setSelectedIds([]);
      setBulkDecision(null);
      setBulkComment("");
      triggerRefresh();
    } catch (err) {
      pushToast("Bulk action failed", err instanceof Error ? err.message : "Error", "error");
    } finally {
      setBulkWorking(false);
    }
  };

  const handleDownloadDoc = (doc: { id: string; name: string }) => {
    const url = `/api/documents/${encodeURIComponent(doc.id)}/download`;
    const a = document.createElement("a");
    a.href = url;
    a.download = doc.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  // ==================== SHARED DETAIL DOSSIER VIEW ====================
  if (detailId) {
    if (!dossier) {
      if (dossierError) {
        return (
          <div className="p-6 bg-[#FBEAEA] border border-[#A64545]/25 rounded-[16px] text-[13px] text-[#A64545] flex items-center justify-center">
            {dossierError}
          </div>
        );
      }
      return (
        <div className="p-6 bg-white rounded-[16px] hairline-border flex items-center justify-center">
          <p className="text-[13px] text-[#4A6580]">Loading submission dossier…</p>
        </div>
      );
    }

    const council = councils.find((c: any) => c.id === dossier.councilId);
    const canReviewHere = isUsg && !isReadOnlyView && can.reviewSubmissions;
    const isDecided =
      dossier.status === "Approved" ||
      dossier.status === "Rejected" ||
      dossier.status === "Revision Requested";

    return (
      <div className="flex flex-col gap-5 pb-12">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div>
            <button
              type="button"
              onClick={() => navigate("/app/verification")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-white hairline-border text-[12px] font-semibold text-[#0D2135] hover:bg-[#F4F2EA] cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to queue</span>
            </button>
            <nav className="flex items-center gap-1.5 text-[12px] text-[#4A6580] mt-1">
              <Link to="/app/verification" className="hover:text-[#0D2135]">
                Verification Queue
              </Link>
              <ChevronRight className="w-3.5 h-3.5" />
              <span>{council?.shortName || dossier.councilId}</span>
              <ChevronRight className="w-3.5 h-3.5" />
              <span className="text-[#0D2135] font-semibold">{dossier.refCode}</span>
            </nav>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 mt-2">
            <h1 className="font-serif-title text-[26px] leading-[34px] font-semibold text-[#0D2135]">
              {dossier.title}
            </h1>
            <StatusPill status={dossier.status} />
            <span className="px-2.5 py-0.5 rounded-[8px] bg-[#F4F2EA] text-[12px] font-mono text-[#0D2135]">
              {dossier.refCode}
            </span>
          </div>
        </div>

        <p className="text-[12px] text-[#4A6580] mt-1">
          {dossier.submitterName} · {formatShortDate(dossier.submittedAt || dossier.createdAt)}
        </p>

        <section className="bg-white rounded-[16px] hairline-border p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-[15px] font-semibold text-[#0D2135]">Review details</h2>
              <p className="text-[12px] text-[#4A6580] mt-0.5">
                {REVIEW_STEPS.find((s) => s.step === (dossier.reviewStep || 1))?.label} •
                {formatShortDate(dossier.submittedAt || dossier.createdAt)}
              </p>
            </div>
            {canReviewHere && !isDecided && (
              <button
                type="button"
                onClick={handleStartReview}
                disabled={dossier.status === "In Verification"}
                className="px-3 py-1.5 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] text-[#0D2135] text-[12px] font-semibold cursor-pointer disabled:opacity-60"
              >
                Start Review
              </button>
            )}
          </div>

          {canReviewHere && !isDecided && (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              {REVIEW_STEPS.map((stepItem) => (
                <button
                  key={stepItem.step}
                  type="button"
                  onClick={() => handleAdvanceStep(stepItem.step as 1 | 2 | 3 | 4)}
                  disabled={isDecided}
                  className={`px-3 py-2 rounded-[8px] text-[12px] font-medium transition-colors ${
                    (dossier.reviewStep || 1) >= stepItem.step
                      ? "bg-[#EAF2EC] text-[#4F7A5A]"
                      : (dossier.reviewStep || 1) === stepItem.step
                        ? "bg-[#E7D3A1]/50 text-[#A8822F]"
                        : "bg-[#F4F2EA] text-[#7D8EA1]"
                  }`}
                >
                  {stepItem.label}
                </button>
              ))}
            </div>
          )}

          <div className="rounded-[12px] bg-[#FAFAF7] hairline-border p-4">
            <p className="text-[12px] text-[#4A6580] uppercase font-semibold mb-2">
              Administrative Summary
            </p>
            <p className="text-[13px] text-[#0D2135]">{dossier.description || "No summary provided."}</p>
          </div>

          {canReviewHere && !isDecided && (
            <>
              <div className="flex items-start gap-3">
                <ListChecks className="w-4 h-4 text-[#A8822F] shrink-0 mt-0.5" />
                <div>
                  <p className="text-[12px] font-semibold text-[#0D2135]">Reviewer checklist</p>
                  <p className="text-[11px] text-[#4A6580] mt-0.5">
                    Mark compliance items as you verify the submission.
                  </p>
                </div>
              </div>
              <div className="space-y-2 mt-3">
                {checklist.map((item) => (
                  <label key={item.id} className="flex items-center gap-2 p-3 rounded-[10px] bg-white hairline-border cursor-pointer hover:bg-[#F4F2EA]">
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={() =>
                        setChecklist(checklist.map((c) =>
                          c.id === item.id ? { ...c, checked: !c.checked } : c
                        ))
                      }
                      className="w-4 h-4 rounded border-[rgba(22,50,79,0.25)] accent-[#16324F]"
                    />
                    <div>
                      <span className="text-[12px] font-medium text-[#0D2135]">{item.label}</span>
                      <span className="text-[11px] text-[#7D8EA1] block mt-0.5">{item.hint}</span>
                    </div>
                  </label>
                ))}
              </div>
              <div className="mt-4">
                <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                  Reviewer comments
                </label>
                <textarea
                  rows={3}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Enter official USG remarks for this submission..."
                  className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-3 mt-5">
                {dossier.status !== "Approved" && (
                  <button
                    type="button"
                    onClick={() => setApproveConfirmOpen(true)}
                    disabled={submittingDecision}
                    className="flex-1 px-4 py-2 rounded-[8px] bg-[#EAF2EC] text-[#4F7A5A] text-[12px] font-semibold hover:bg-[#DFF0E8] cursor-pointer disabled:opacity-60"
                  >
                    Approve
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDeclineModalType("Revision Requested")}
                  disabled={submittingDecision}
                  className="flex-1 px-4 py-2 rounded-[8px] bg-[#F9EFE9] text-[#B8693A] text-[12px] font-semibold hover:bg-[#FDE9E4] cursor-pointer disabled:opacity-60"
                >
                  Request Revision
                </button>
                <button
                  type="button"
                  onClick={() => setDeclineModalType("Rejected")}
                  disabled={submittingDecision}
                  className="flex-1 px-4 py-2 rounded-[8px] bg-[#FBEAEA] text-[#A64545] text-[12px] font-semibold hover:bg-[#FDECEC] cursor-pointer disabled:opacity-60"
                >
                  Reject
                </button>
              </div>
            </>
          )}

          {!canReviewHere && !isDecided && (
            <div className="rounded-[10px] bg-[#F4F2EA] hairline-border p-3 flex items-start gap-2 text-[12px] text-[#4A6580]">
              <Eye className="w-4 h-4 text-[#A8822F] shrink-0 mt-0.5" />
              <span>Read-only view. Sign in as USG to review this submission.</span>
            </div>
          )}

          {isDecided && (
            <div className="rounded-[10px] bg-[#EAF2EC] border border-[#4F7A5A]/25 p-3 flex items-start gap-2 text-[12px] text-[#4F7A5A] font-medium">
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Decision: {dossier.status}. {dossier.decidedByName ? `by ${dossier.decidedByName}` : ""}
              </span>
            </div>
          )}
        </section>

        <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
          <div className="px-4 py-3 hairline-b flex items-center justify-between">
            <h2 className="text-[15px] font-semibold text-[#0D2135]">Documents & Files</h2>
            <span className="text-[11px] text-[#7D8EA1]">{dossier.documents?.length || 0} attached</span>
          </div>
          <div className="divide-y divide-[rgba(22,50,79,0.08)]">
            {(dossier.documents || []).length === 0 ? (
              <div className="px-4 py-6 text-center text-[#7D8EA1] text-[12px]">
                No documents attached yet.
              </div>
            ) : (
              (dossier.documents || []).map((doc: any) => (
                <div
                  key={doc.id}
                  className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FAFAF7] cursor-pointer"
                  onClick={() => setPreviewDoc({ id: doc.id, name: doc.name })}
                >
                  <div className="flex items-center gap-3">
                    <FileText className="w-4 h-4 text-[#7D8EA1]" />
                    <div>
                      <p className="text-[12px] font-medium text-[#0D2135]">{doc.name}</p>
                      <p className="text-[11px] text-[#4A6580]">
                        {doc.mime} · {formatShortDate(doc.uploadedAt)}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="text-[12px] font-semibold text-[#A8822F] hover:underline cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDownloadDoc(doc);
                    }}
                  >
                    Download
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="bg-white rounded-[16px] hairline-border p-5">
          <h2 className="text-[15px] font-semibold text-[#0D2135] mb-3">Review Timeline</h2>
          <Timeline entries={(dossier.timeline || []).map((t: any) => ({
            id: t.id,
            status: t.status,
            step: t.step,
            stepLabel: t.stepLabel,
            action: t.action,
            actorId: t.actorId,
            actorName: t.actorName,
            note: t.note,
            timestamp: t.timestamp,
          }))} />
        </section>
      </div>
    );
  }

  // ==================== QUEUE VIEW ====================
  const overdueCount = awaitingQueue.filter(
    (s: any) => s.status === "In Verification"
  ).length;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">
            Verification & Feedback
          </h1>
          <p className="text-[13px] text-[#4A6580] mt-1">
            USG Central review queue — manage submission decisions and feedback.
          </p>
        </div>
      </div>

      <section className="bg-[#F4F2EA] rounded-[16px] hairline-border border-l-4 border-l-[#C9A24B] p-4">
        <div className="flex items-center justify-between pb-2.5 hairline-b">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-[#A8822F]" />
            <h2 className="text-[15px] font-semibold text-[#0D2135]">
              Awaiting USG review
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-[#E7D3A1] text-[#0D2135] text-[11px] font-semibold tabular-nums">
              {awaitingQueue.length}
            </span>
          </div>
          <span className="text-[11px] text-[#4A6580] hidden sm:inline">
            Priority queue escalated to USG
          </span>
        </div>
        <div className="divide-y divide-[rgba(22,50,79,0.1)]">
          <div className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="w-2 h-2 rounded-full bg-[#A64545]" />
              <span className="text-[13px] font-medium text-[#0D2135]">
                {awaitingQueue.length} submission(s) waiting for verification
              </span>
              {overdueCount > 0 && (
                <span className="px-2 py-0.5 rounded bg-[#FBEAEA] text-[#A64545] text-[11px] font-semibold">
                  {overdueCount} older than SLA
                </span>
              )}
            </div>
            <Link
              to="/app/status-tracking"
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#16324F] hover:underline"
            >
              <span>Status tracking</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </section>

      <section className="bg-white rounded-[16px] hairline-border overflow-hidden">
        <div className="px-5 py-3.5 hairline-b flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-[15px] font-semibold text-[#0D2135]">
              Verification queue
            </h2>
            {selectedIds.length > 0 && (
              <span className="px-2 py-0.5 rounded bg-[#F4F2EA] text-[11px] font-medium text-[#0D2135]">
                {selectedIds.length} selected
              </span>
            )}
          </div>
          {selectedIds.length > 0 && can.bulkReview && (
            <div className="flex items-center gap-2">
              <select
                value={bulkDecision || ""}
                onChange={(e) => setBulkDecision(e.target.value as any)}
                className="px-3 py-1.5 rounded-[8px] bg-white hairline-border text-[12px] text-[#0D2135]"
              >
                <option value="">Bulk decision</option>
                <option value="Approved">Approve selected</option>
                <option value="Revision Requested">Request revision</option>
              </select>
              {bulkDecision === "Revision Requested" && (
                <input
                  value={bulkComment}
                  onChange={(e) => setBulkComment(e.target.value)}
                  placeholder="Feedback..."
                  className="px-3 py-1.5 rounded-[8px] bg-white hairline-border text-[12px] text-[#0D2135] w-[180px]"
                />
              )}
              <button
                type="button"
                disabled={bulkWorking || !bulkDecision || (bulkDecision === "Revision Requested" && !bulkComment.trim())}
                onClick={handleBulkSubmit}
                className="px-3 py-1.5 rounded-[8px] bg-[#16324F] hover:bg-[#0D2135] text-white text-[12px] font-semibold cursor-pointer disabled:opacity-60"
              >
                {bulkWorking ? "Applying…" : "Apply"}
              </button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F4F2EA]/70 text-[#4A6580] text-[11px] font-semibold uppercase tracking-wider hairline-b">
                <th className="py-2.5 px-4 text-center">
                  {selectedIds.length > 0 && can.bulkReview ? (
                    <input
                      type="checkbox"
                      checked={selectedIds.length === awaitingQueue.length && awaitingQueue.length > 0}
                      onChange={() => {
                        if (selectedIds.length === awaitingQueue.length && awaitingQueue.length > 0) {
                          setSelectedIds([]);
                        } else {
                          setSelectedIds(awaitingQueue.map((s: any) => s.id));
                        }
                      }}
                      className="w-4 h-4 rounded border-[rgba(22,50,79,0.25)] accent-[#16324F]"
                    />
                  ) : null}
                </th>
                <th className="py-2.5 px-4">Title & Reference</th>
                <th className="py-2.5 px-4">Council</th>
                <th className="py-2.5 px-4">Type</th>
                <th className="py-2.5 px-4 text-center">Status</th>
                <th className="py-2.5 px-4 text-center">Step</th>
                <th className="py-2.5 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(22,50,79,0.08)] text-[13px]">
              {awaitingQueue.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-[#7D8EA1] text-[13px]">
                    Verification queue is currently clear.
                  </td>
                </tr>
              ) : (
                awaitingQueue.map((sub: any) => {
                  const council = councils.find((c: any) => c.id === sub.councilId);
                  const isSelected = selectedIds.includes(sub.id);
                  return (
                    <tr
                      key={sub.id}
                      onClick={() => navigate(`/app/verification/${sub.id}`)}
                      className={`hover:bg-[#FAFAF7] cursor-pointer transition-colors ${isSelected ? "bg-[#E7D3A1]/15" : ""}`}
                    >
                      <td className="py-3 px-4 text-center">
                        {can.bulkReview && (
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => {
                              if (isSelected) {
                                setSelectedIds(selectedIds.filter((id: string) => id !== sub.id));
                              } else {
                                setSelectedIds([...selectedIds, sub.id]);
                              }
                            }}
                            className="w-4 h-4 rounded border-[rgba(22,50,79,0.25)] accent-[#16324F]"
                          />
                        )}
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-medium text-[#0D2135]">{sub.title}</p>
                        <p className="text-[11px] text-[#7D8EA1] font-mono">
                          Ref: {sub.refCode}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-[#4A6580]">
                        {council?.shortName || sub.councilId}
                      </td>
                      <td className="py-3 px-4 text-[#4A6580]">{sub.docType}</td>
                      <td className="py-3 px-4 text-center">
                        <StatusPill status={sub.status} />
                      </td>
                      <td className="py-3 px-4 text-center">
                        <span className="text-[11px] font-semibold text-[#A8822F]">
                          Step {sub.reviewStep || 1}/4
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/app/verification/${sub.id}`);
                          }}
                          className="px-3 py-1.5 rounded-[8px] bg-[#F4F2EA] hover:bg-[#EAE7DC] text-[12px] font-semibold text-[#16324F] cursor-pointer"
                        >
                          Review
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <ConfirmDialog
        open={approveConfirmOpen}
        title="Approve submission?"
        message={`Approve "${dossier?.title}" and transmit it to the LSG council.`}
        confirmLabel="Approve"
        onConfirm={handleApprove}
        onCancel={() => setApproveConfirmOpen(false)}
      />

      {declineModalType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#0D2135]/40"
            onClick={() => setDeclineModalType(null)}
          />
          <div className="relative z-10 w-full max-w-md bg-white rounded-[16px] hairline-border p-6">
            <h3 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">
              {declineModalType === "Rejected" ? "Decline submission" : "Request revision"}
            </h3>
            <p className="text-[13px] text-[#4A6580] mt-1">
              Provide a reason for this decision.
            </p>
            <form onSubmit={handleDecline} className="mt-4 space-y-3">
              <textarea
                rows={3}
                value={declineReason}
                onChange={(e) => setDeclineReason(e.target.value)}
                placeholder="Enter official reason..."
                className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
                required
              />
              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => setDeclineModalType(null)}
                  className="px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[12px] font-medium text-[#16324F] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingDecision || !declineReason.trim()}
                  className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135] cursor-pointer disabled:opacity-60"
                >
                  {submittingDecision ? "Processing…" : "Confirm decision"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};