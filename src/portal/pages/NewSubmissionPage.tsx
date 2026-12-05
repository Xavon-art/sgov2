import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  AlertCircle,
  ArrowLeft,
  Bookmark,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Edit2,
  Send,
  ShieldAlert,
  X,
} from "lucide-react";
import { useAuth, usePortal, useScope } from "../PortalContext";
import type { DocumentType } from "../types";
import { DateSelects } from "../components/ui/DateSelects";
import type {
  RequiredSlot,
  Submission as SourceSubmission,
} from "../sourceDomain";
import { ProgressSteps } from "../components/ui/ProgressSteps";
import { FileUploader } from "../components/ui/FileUploader";
import { DocumentPreviewModal } from "../components/ui/DocumentPreviewModal";
import { AiBadge } from "../components/ui/AiBadge";

const DOC_TYPE_OPTIONS: DocumentType[] = [
  "Resolution",
  "Endorsement",
  "Activity Proposal",
  "Budget Release Request",
  "Liquidation Report",
  "General Requirement",
];

// USG only posts the assignment here. Supporting files are reference material,
// so there is a single optional slot that accepts any file type and multiple files.
const SUPPORTING_SLOT: RequiredSlot = {
  key: "supporting_docs",
  label: "Supporting Attachments",
  acceptedExts: [],
  required: false,
  multiple: true,
};

const DOCUMENT_REQUIREMENTS: Record<DocumentType, RequiredSlot[]> = {
  Resolution: [SUPPORTING_SLOT],
  Endorsement: [SUPPORTING_SLOT],
  "Activity Proposal": [SUPPORTING_SLOT],
  "Budget Release Request": [SUPPORTING_SLOT],
  "Liquidation Report": [SUPPORTING_SLOT],
  "General Requirement": [SUPPORTING_SLOT],
};

export const NewSubmissionPage: React.FC = () => {
  const { id: editId } = useParams();
  const [searchParams] = useSearchParams();
  const reqIdParam = searchParams.get("requirementId") || "";
  const navigate = useNavigate();
  const { pushToast } = useAuth();
  const portal = usePortal();
  const { ownCouncil, can, isUsg } = useScope();

  const requirements = portal.requirements;
  const submissions = portal.submissions as any[];

  const [submissionId, setSubmissionId] = useState<string>(() => editId || `sub-${Date.now()}`);
  const [step, setStep] = useState<number>(1);
  const [title, setTitle] = useState("");
  const [docType, setDocType] = useState<DocumentType>("Budget Release Request");
  const [relatedEvent, setRelatedEvent] = useState("");
  const [eventId, setEventId] = useState("");
  const [assignedRequirement, setAssignedRequirement] = useState<any>(null);
  const [customSlots, setCustomSlots] = useState<RequiredSlot[] | undefined>(undefined);
  const [linkedResolutionRef, setLinkedResolutionRef] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [description, setDescription] = useState("");
  const [documents, setDocuments] = useState<Array<{
    id: string;
    name: string;
    slotKey?: string;
    size: number;
    mime: string;
    uploadedByName: string;
    uploadedAt: string;
  }>>([]);
  const [previewDoc, setPreviewDoc] = useState<{ id: string; name: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [targetMode, setTargetMode] = useState<"all" | "selected">("all");
  const [selectedUnits, setSelectedUnits] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [existsInDb, setExistsInDb] = useState<boolean>(Boolean(editId));

  useEffect(() => {
    if (!reqIdParam || editId) return;
    const found = requirements.find((r) => r.id === reqIdParam) as any;
    if (!found) return;
    setAssignedRequirement(found);
    setTitle(found.title);
    setDocType(found.docType as DocumentType);
    setRelatedEvent(found.relatedEventTitle || "");
    setEventId(found.relatedEventId || "");
    setDescription(found.description);
    setCustomSlots(
      found.tiles.map((t: any) => ({
        key: `tile_${t.id}`,
        label: t.label,
        acceptedExts: t.acceptedExts,
        required: t.required,
        multiple: false,
      }))
    );
  }, [reqIdParam, editId, requirements]);

  useEffect(() => {
    if (!editId) return;
    const existing = submissions.find((s: any) => s.id === editId);
    if (!existing) return;
    setSubmissionId(existing.id);
    setTitle(existing.title);
    setDocType(existing.docType);
    setRelatedEvent(existing.relatedEvent || "");
    setEventId(existing.eventId || "");
    setLinkedResolutionRef(existing.linkedResolutionRef || "");
    setDescription(existing.description);
    setExistsInDb(true);
  }, [editId, submissions]);

  const requiredSlots = useMemo(() => {
    if (customSlots && customSlots.length > 0) return customSlots;
    return DOCUMENT_REQUIREMENTS[docType] || [];
  }, [customSlots, docType]);

  const lsgCouncils = useMemo(
    () => portal.councils.filter((c) => c.type !== "usg"),
    [portal.councils],
  );

  const targetUnitIds = useMemo(() => {
    if (!isUsg) return ownCouncil?.id ? [ownCouncil.id] : [];
    if (targetMode === "all") return lsgCouncils.map((c) => c.id);
    return selectedUnits;
  }, [isUsg, ownCouncil, targetMode, lsgCouncils, selectedUnits]);

  const missingRequiredSlots = useMemo(() => {
    return requiredSlots.filter(
      (slot) => slot.required && !documents.some((d) => d.slotKey === slot.key)
    );
  }, [requiredSlots, documents]);

  const canSubmitAttachments = missingRequiredSlots.length === 0;

  const linkUploadedFiles = useCallback(async (taskId: string, docs: Array<{ id: string; name: string; mime: string; size: number }>) => {
    if (docs.length === 0) return;
    // USG uploads are reference files on the post. An LSG upload is the
    // council's response and must be attached to the assignment, otherwise it
    // exists in storage but the submission looks empty to USG.
    const endpoint = isUsg ? "post-files" : "files";
    await Promise.all(
      docs.map(async (d) => {
        const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/${endpoint}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            storagePath: d.id,
            originalName: d.name,
            mimeType: d.mime,
            sizeBytes: d.size,
          }),
        });
        if (!res.ok) {
          const payload = (await res.json().catch(() => ({}))) as { message?: string };
          throw new Error(payload.message || `Could not attach ${d.name}.`);
        }
      }),
    );
  }, [isUsg]);

  const turnInTask = useCallback(async (taskId: string) => {
    if (isUsg) return;
    const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/submit`, { method: "POST" });
    if (!res.ok) {
      const payload = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(payload.message || "Could not submit to USG.");
    }
  }, [isUsg]);

  const ensureDraftSaved = useCallback(async (): Promise<string> => {
    const cleanTitle = title.trim() || `Untitled ${docType}`;
    if (existsInDb) {
      await fetch(`/api/tasks/${encodeURIComponent(submissionId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: cleanTitle,
          details: description,
          dueDate: dueDate || null,
        }),
      });
      await linkUploadedFiles(submissionId, documents);
      return submissionId;
    }

    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: cleanTitle,
        details: description,
        dueDate: dueDate || null,
        unitIds: targetUnitIds,
        requirements: [],
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.message || "Failed to create draft.");
    }
    const data = await res.json();
    const newId = (data as { taskId?: string }).taskId || submissionId;
    setSubmissionId(newId);
    setExistsInDb(true);
    await linkUploadedFiles(newId, documents);
    return newId;
  }, [title, docType, description, dueDate, existsInDb, submissionId, targetUnitIds, documents, linkUploadedFiles]);

  const handleSaveDraft = useCallback(async () => {
    if (!title.trim()) {
      setFormError("Please enter a submission title before saving.");
      setStep(1);
      return;
    }
    if (targetUnitIds.length === 0) {
      setFormError(
        isUsg
          ? "Choose at least one LSG council that must submit this."
          : "Your account is not seated in a council yet, so it cannot submit.",
      );
      setStep(1);
      return;
    }
    setFormError(null);
    setSaving(true);
    try {
      await ensureDraftSaved();
      pushToast('Draft saved', `"${title.trim()}" is saved under Drafts.`, "success");
      navigate("/app/submissions");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Failed to save draft.");
    } finally {
      setSaving(false);
    }
  }, [title, ensureDraftSaved, pushToast, navigate, targetUnitIds, isUsg]);

  const handleSubmitFinal = useCallback(async () => {
    setFormError(null);
    if (!title.trim()) {
      setFormError("Submission title is required.");
      setStep(1);
      return;
    }
    if (targetUnitIds.length === 0) {
      setFormError(
        isUsg
          ? "Choose at least one LSG council that must submit this."
          : "Your account is not seated in a council yet, so it cannot submit.",
      );
      setStep(1);
      return;
    }
    if (!canSubmitAttachments) {
      setFormError(
        `Missing required attachment(s): ${missingRequiredSlots.map((s) => s.label).join(", ")}`
      );
      setStep(2);
      return;
    }
    if (!can.submitFinal) {
      setFormError("Your account role does not permit direct submission to USG.");
      return;
    }

    setSaving(true);
    try {
      if (existsInDb) {
        await linkUploadedFiles(submissionId, documents);
        await turnInTask(submissionId);
      } else {
        const res = await fetch("/api/tasks", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: title.trim(),
            details: description,
            dueDate: dueDate || null,
            unitIds: targetUnitIds,
            requirements: [],
          }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.message || "Submission failed.");
        }
        const data = await res.json().catch(() => ({}));
        const newId = (data as { taskId?: string }).taskId || submissionId;
        await linkUploadedFiles(newId, documents);
        await turnInTask(newId);
      }
      pushToast("Submitted to USG", "Your submission is now in the USG Central queue.", "success");
      navigate("/app/submissions");
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Submission failed.");
    } finally {
      setSaving(false);
    }
  }, [title, description, dueDate, canSubmitAttachments, missingRequiredSlots, can, existsInDb, submissionId, pushToast, navigate, targetUnitIds, isUsg, documents, linkUploadedFiles, turnInTask]);

  const handleUploadedDoc = useCallback((doc: {
    id: string;
    name: string;
    slotKey?: string;
    size: number;
    mime: string;
    uploadedByName: string;
    uploadedAt: string;
  }) => {
    setDocuments((prev) => {
      const idx = prev.findIndex((d) => d.id === doc.id);
      if (idx !== -1) {
        const next = [...prev];
        next[idx] = doc;
        return next;
      }
      return [...prev, doc];
    });
    pushToast("File attached", `${doc.name} uploaded.`, "success");
  }, [pushToast]);

  if (!isUsg && !editId && !reqIdParam) {
    return (
      <div className="max-w-[560px] mx-auto flex flex-col items-center gap-3 py-20 text-center">
        <ShieldAlert className="w-8 h-8 text-[#A8822F]" />
        <h1 className="font-serif-title text-[24px] font-semibold text-[#0D2135]">
          Submissions are assigned by USG
        </h1>
        <p className="text-[13px] text-[#4A6580]">
          You can submit only the requirements USG sent to your council. Open one from your
          Submissions list to fill it in.
        </p>
        <Link
          to="/app/submissions"
          className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[12px] font-semibold hover:bg-[#0D2135]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Go to Submissions</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="max-w-[740px] mx-auto flex flex-col gap-6 pb-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold text-[#4A6580] uppercase tracking-wider mb-1">
            Legislative & Fiscal Action · Form LSG-02A
          </p>
          <h1 className="font-serif-title text-[28px] leading-[36px] font-semibold text-[#0D2135]">
            {editId ? "Edit draft submission" : "New submission"}
          </h1>
          <p className="text-[13px] text-[#4A6580] mt-0.5">
            {ownCouncil?.name || "Local Student Government"}
          </p>
        </div>
        <Link
          to="/app/submissions"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#F4F2EA] text-[12px] font-medium text-[#16324F] hover:bg-[#EAE7DC] self-start sm:self-auto"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Submissions</span>
        </Link>
      </div>

      <ProgressSteps
        steps={["Details", "Attachments", "Review & submit"]}
        currentStep={step}
        onSelectStep={(s) => {
          if (s > 1 && !title.trim()) {
            setFormError("Enter a submission title before moving to Attachments.");
            return;
          }
          setFormError(null);
          setStep(s);
        }}
      />

      {assignedRequirement && (
        <div className="rounded-[14px] bg-[#E7D3A1]/25 border border-[#C9A24B]/40 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ClipboardList className="w-5 h-5 text-[#A8822F] shrink-0 mt-0.5" />
            <div>
              <p className="text-[13px] font-semibold text-[#0D2135]">
                Fulfilling USG Assigned Requirement: {assignedRequirement.title}
              </p>
              <p className="text-[12px] text-[#4A6580] mt-0.5">
                {assignedRequirement.tiles.length} custom file tile(s) configured by USG · Max 25 MB per file
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white hairline-border text-[11px] font-semibold text-[#A8822F] shrink-0">
            <Calendar className="w-3.5 h-3.5" />
            Due {assignedRequirement.deadline}
          </span>
        </div>
      )}

      {formError && (
        <div
          role="alert"
          className="rounded-[12px] bg-[#FBEAEA] border border-[#A64545]/25 px-4 py-3 flex items-start gap-2.5 text-[13px] text-[#A64545] font-medium"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{formError}</span>
        </div>
      )}

      {step === 1 && (
        <section className="bg-white rounded-[16px] hairline-border p-6 space-y-4">
          <h2 className="text-[16px] font-semibold text-[#0D2135]">Step 1: Submission Details</h2>

          <div>
            <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
              Submission Title *
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Resolution No. 14: Agri-Tech Seminar Fund Release"
              className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
            />
          </div>

          <div>
            <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
              Deadline
            </label>
            <DateSelects label="Submission deadline" value={dueDate} onChange={setDueDate} />
            <p className="text-[11px] text-[#7D8EA1] mt-1">
              LSG councils see this deadline on the assignment. Leave blank if none.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                Document Type *
              </label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as DocumentType)}
                className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
              >
                {DOC_TYPE_OPTIONS.map((dt) => (
                  <option key={dt} value={dt}>
                    {dt}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                Related Event or Activity
              </label>
              {portal.events.length > 0 && (
                <select
                  value={eventId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setEventId(id);
                    const matched = portal.events.find((ev) => ev.id === id);
                    if (matched) setRelatedEvent(matched.title);
                  }}
                  className="w-full mb-1.5 px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
                >
                  <option value="">Link an activity / event (optional)</option>
                  {portal.events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title} ({ev.date})
                    </option>
                  ))}
                </select>
              )}
              <input
                type="text"
                value={relatedEvent}
                onChange={(e) => setRelatedEvent(e.target.value)}
                placeholder="e.g., Agri-Week 2026"
                className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
              />
            </div>
          </div>

          {isUsg && (
            <div>
              <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                Who must submit this? *
              </label>
              <div className="flex flex-wrap gap-2 mb-2">
                <button
                  type="button"
                  onClick={() => setTargetMode("all")}
                  className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold cursor-pointer ${
                    targetMode === "all"
                      ? "bg-[#16324F] text-white"
                      : "bg-[#F4F2EA] text-[#16324F] hover:bg-[#EAE7DC]"
                  }`}
                >
                  All LSG councils
                </button>
                <button
                  type="button"
                  onClick={() => setTargetMode("selected")}
                  className={`px-3 py-1.5 rounded-[8px] text-[12px] font-semibold cursor-pointer ${
                    targetMode === "selected"
                      ? "bg-[#16324F] text-white"
                      : "bg-[#F4F2EA] text-[#16324F] hover:bg-[#EAE7DC]"
                  }`}
                >
                  Choose specific councils
                </button>
              </div>
              {targetMode === "selected" &&
                (lsgCouncils.length === 0 ? (
                  <p className="text-[12px] text-[#7D8EA1]">
                    No LSG councils yet. Invite one from Council Management first.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {lsgCouncils.map((c) => (
                      <label
                        key={c.id}
                        className="flex items-center gap-2 px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[12px] text-[#0D2135] cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={selectedUnits.includes(c.id)}
                          onChange={(e) =>
                            setSelectedUnits((prev) =>
                              e.target.checked
                                ? [...prev, c.id]
                                : prev.filter((id) => id !== c.id),
                            )
                          }
                        />
                        <span>{c.campus || c.name}</span>
                      </label>
                    ))}
                  </div>
                ))}
              <p className="text-[11px] text-[#7D8EA1] mt-1">
                Only the selected councils see this in Submissions, and only they can submit it.
              </p>
            </div>
          )}

          <div>
            <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
              Linked Resolution Reference (Optional)
            </label>
            <input
              type="text"
              value={linkedResolutionRef}
              onChange={(e) => setLinkedResolutionRef(e.target.value)}
              placeholder="e.g., ATA-RES-2026-012"
              className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-1">
              <label className="block text-[12px] font-semibold text-[#0D2135]">
                Purpose & Administrative Summary
              </label>
            </div>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Briefly describe the purpose, beneficiaries, and compliance notes..."
              className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px]"
            />
          </div>

          <div className="pt-2 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[#16324F] text-[12px] font-semibold hover:bg-[#EAE7DC] cursor-pointer"
            >
              <Bookmark className="w-4 h-4" />
              <span>Save as draft</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (!title.trim()) {
                  setFormError("Please enter a submission title.");
                  return;
                }
                setFormError(null);
                setStep(2);
              }}
              className="px-5 py-2 rounded-[8px] bg-[#16324F] hover:bg-[#0D2135] text-white text-[13px] font-semibold cursor-pointer"
            >
              Continue to Attachments →
            </button>
          </div>
        </section>
      )}

      {step >= 2 && (
        <>
          <section className="bg-[#F4F2EA] rounded-[16px] hairline-border p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-[11px] font-semibold text-[#16324F] uppercase tracking-wider">
                Step 1 Completed
              </span>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#A8822F] hover:underline cursor-pointer"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>Edit details</span>
              </button>
            </div>
            <div className="bg-white rounded-[12px] hairline-border p-4">
              <p className="text-[11px] text-[#7D8EA1] uppercase font-semibold">Record / Title</p>
              <p className="font-serif-title text-[18px] font-semibold text-[#0D2135] mt-0.5">
                {title || "Untitled submission"}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3 pt-3 hairline-t text-[12px]">
                <div>
                  <span className="text-[#7D8EA1] block">Document Type</span>
                  <span className="font-semibold text-[#0D2135]">{docType}</span>
                </div>
                <div>
                  <span className="text-[#7D8EA1] block">Deadline</span>
                  <span className="font-semibold text-[#0D2135]">{dueDate || "None"}</span>
                </div>
                <div>
                  <span className="text-[#7D8EA1] block">Related Event</span>
                  <span className="font-semibold text-[#0D2135]">{relatedEvent || "Council Activity"}</span>
                </div>
              </div>
            </div>
          </section>

          {step === 2 && (
            <section className="bg-white rounded-[16px] hairline-border p-6 space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-[16px] font-semibold text-[#0D2135]">
                    Supporting Attachments
                  </h2>
                  <p className="text-[12px] text-[#4A6580] mt-0.5">
                    Optional reference files for <strong>{docType}</strong>. Add any file type,
                    up to 25 MB each. You can attach more than one file.
                  </p>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                    canSubmitAttachments
                      ? "bg-[#EAF2EC] text-[#4F7A5A]"
                      : "bg-[#F9EFE9] text-[#B8693A]"
                  }`}
                >
                  {canSubmitAttachments ? "Attachments optional" : `${missingRequiredSlots.length} required missing`}
                </span>
              </div>

              <div className="space-y-5">
                {requiredSlots.map((slot) => {
                  const slotDocs = documents.filter((d) => d.slotKey === slot.key);
                  return (
                    <div
                      key={slot.key}
                      className="rounded-[12px] bg-[#FAFAF7] hairline-border p-4 space-y-3"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          {slotDocs.length > 0 ? (
                            <CheckCircle2 className="w-4 h-4 text-[#4F7A5A]" />
                          ) : (
                            <span className="w-2 h-2 rounded-full bg-[#C9A24B]" />
                          )}
                          <span className="text-[13px] font-semibold text-[#0D2135]">
                            {slot.label}
                          </span>
                        </div>
                        <span className="text-[11px] font-semibold text-[#4A6580]">
                          {slot.required ? "Required" : "Optional"}
                        </span>
                      </div>

                      <FileUploader
                        submissionId={submissionId}
                        slotKey={slot.key}
                        acceptExts={slot.acceptedExts}
                        hint={
                          slot.acceptedExts.length > 0
                            ? `${slot.acceptedExts.join(", ")}. Max 25 MB per file.`
                            : "Any file type. Max 25 MB per file. You can add more files."
                        }
                        multiple={slot.multiple}
                        documents={slotDocs}
                        onUploaded={handleUploadedDoc}
                        onPreview={(d) => setPreviewDoc(d)}
                      />
                    </div>
                  );
                })}
              </div>

              <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={saving}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[#16324F] text-[12px] font-semibold hover:bg-[#EAE7DC] cursor-pointer"
                >
                  <Bookmark className="w-4 h-4" />
                  <span>Save as draft</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="w-full sm:w-auto px-5 py-2 rounded-[8px] bg-[#16324F] hover:bg-[#0D2135] text-white text-[13px] font-semibold cursor-pointer"
                >
                  Continue to Review & submit →
                </button>
              </div>
            </section>
          )}
        </>
      )}

      {step === 3 && (
        <section className="bg-white rounded-[16px] hairline-border p-6 space-y-5">
          <h2 className="text-[16px] font-semibold text-[#0D2135]">
            {isUsg ? "Step 3: Review & Post submission" : "Step 3: Review & Submit to USG"}
          </h2>

          <div className="bg-[#FAFAF7] rounded-[12px] hairline-border p-4 space-y-2 text-[13px]">
            <p className="font-semibold text-[#0D2135]">Attached Files ({documents.length})</p>
            {documents.length === 0 ? (
              <p className="text-[#A64545] text-[12px]">No files uploaded yet.</p>
            ) : (
              <ul className="space-y-1">
                {documents.map((d) => (
                  <li key={d.id} className="flex items-center justify-between text-[12px]">
                    <span className="text-[#0D2135] font-medium">{d.name}</span>
                    <button
                      type="button"
                      onClick={() => setPreviewDoc({ id: d.id, name: d.name })}
                      className="text-[#A8822F] font-semibold hover:underline cursor-pointer"
                    >
                      Preview
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {!can.submitFinal && (
            <div className="rounded-[10px] bg-[#F4F2EA] hairline-border p-3.5 flex items-start gap-2.5 text-[12px] text-[#4A6580]">
              <ShieldAlert className="w-4 h-4 text-[#A8822F] shrink-0 mt-0.5" />
              <span>
                Only the Council General Account (President) may perform final submission to USG.
              </span>
            </div>
          )}

          {!canSubmitAttachments && (
            <div className="rounded-[10px] bg-[#F9EFE9] border border-[#B8693A]/25 p-3.5 text-[12px] text-[#B8693A] font-medium">
              Required attachment(s) missing: {missingRequiredSlots.map((s) => s.label).join(", ")}.
              Go back to Step 2 to upload them or save as a draft.
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={handleSaveDraft}
              disabled={saving}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-[8px] bg-[#F4F2EA] text-[#16324F] text-[13px] font-semibold hover:bg-[#EAE7DC] cursor-pointer"
            >
              <Bookmark className="w-4 h-4" />
              <span>Save as draft</span>
            </button>

            <button
              type="button"
              disabled={saving || !canSubmitAttachments || !can.submitFinal}
              onClick={handleSubmitFinal}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-[8px] bg-[#E7D3A1] hover:bg-[#DFC484] text-[#0D2135] text-[13px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Send className="w-4 h-4" />
              <span>
                {saving
                  ? isUsg ? "Posting…" : "Submitting…"
                  : isUsg ? "Post submission" : "Submit to USG"}
              </span>
            </button>
          </div>
          <p className="text-[11px] text-[#7D8EA1] text-center">
            {isUsg
              ? "Posted to the selected councils → they submit their requirements → you review the results"
              : "Submitted by LSG → appears in USG queue → decision and feedback return to LSG"}
          </p>
        </section>
      )}

      <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
};