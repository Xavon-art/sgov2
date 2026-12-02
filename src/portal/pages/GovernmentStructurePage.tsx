import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Camera,
  Check,
  Clock,
  Download,
  Eye,
  FileText,
  Network,
  Plus,
  RotateCcw,
  Send,
  ShieldAlert,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { api, ApiError } from '../api';
import { useRealtimeSignals } from '@/lib/realtime';
import { useAuth, usePortal, useScope } from '../PortalContext';
import { SubmissionTracker, type TrackerData } from '../components/SubmissionTracker';

import {
  type DocumentRecord,
  type GovernmentStructure,
  type GovStructureNode,
  type GovStructureStatus,
} from '../sourceDomain';
import { DataTable, type ColumnDef } from '../components/ui/DataTable';
import { SummaryStrip } from '../components/ui/SummaryStrip';
import { StatusPill } from '../components/ui/StatusPill';

import { FileUploader } from '../components/ui/FileUploader';
import { DocumentPreviewModal } from '../components/ui/DocumentPreviewModal';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { EmptyState } from '../components/ui/EmptyState';
import { OfficerPhoto, OrgChartTree } from '../components/structures/OrgChartTree';

function countNodes(node: GovStructureNode): number {
  return 1 + node.children.reduce((acc, c) => acc + countNodes(c), 0);
}

function formatDuration(startIso?: string, endIso?: string): string {
  if (!startIso) return '—';
  const start = new Date(startIso).getTime();
  const end = endIso ? new Date(endIso).getTime() : Date.now();
  const diffMin = Math.max(0, Math.floor((end - start) / 60000));
  const days = Math.floor(diffMin / (60 * 24));
  const hours = Math.floor((diffMin % (60 * 24)) / 60);
  const mins = diffMin % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${Math.max(1, mins)}m`;
}

function updateNodeInTree(
  node: GovStructureNode,
  targetId: string,
  updater: (n: GovStructureNode) => GovStructureNode
): GovStructureNode {
  if (node.id === targetId) {
    return updater(node);
  }
  return {
    ...node,
    children: node.children.map((c) => updateNodeInTree(c, targetId, updater)),
  };
}

function removeNodeInTree(node: GovStructureNode, targetId: string): GovStructureNode {
  return {
    ...node,
    children: node.children
      .filter((c) => c.id !== targetId)
      .map((c) => removeNodeInTree(c, targetId)),
  };
}

function createEmptyNode(defaultPosition = 'Committee Officer'): GovStructureNode {
  return {
    id: `node-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    courseYearSection: '',
    studentNumber: '',
    position: defaultPosition,
    dateAppointed: new Date().toISOString().slice(0, 10),
    termEndDate: `${new Date().getFullYear() + 1}-05-31`,
    children: [],
  };
}

function trackerDataFor(structure: GovernmentStructure): TrackerData {
  const status = structure.status;
  const decided =
    status === 'Approved' || status === 'Rejected' || status === 'Revision Requested';
  const inReview = status === 'In Verification' || decided;
  return {
    status:
      status === 'Approved'
        ? 'approved'
        : status === 'Rejected'
          ? 'denied'
          : status === 'Revision Requested'
            ? 'under_decision'
            : status === 'In Verification'
              ? 'under_review'
              : status === 'Received'
                ? 'submitted'
                : 'pending',
    postedAt: structure.createdAt,
    submittedAt: structure.submittedAt,
    // `Received` means USG has not started the review yet. Do not claim a
    // review/decision timestamp from the submission time.
    reviewStartedAt: inReview
      ? structure.reviewStartedAt || structure.submittedAt
      : undefined,
    decisionStartedAt: decided
      ? structure.decidedAt || structure.reviewStartedAt || structure.submittedAt
      : undefined,
    decisionAt: decided ? structure.decidedAt : undefined,
    closed: false,
    note: structure.reviewerComment,
  };
}

export const GovernmentStructurePage: React.FC = () => {
  const id = useParams<{ id: string }>().id!;
  const location = useLocation();
  const navigate = useNavigate();
  const { user, pushToast } = useAuth();
  const portal = usePortal();
  const councils = portal.councils;
  const { isUsg, isLsg, isReadOnlyView, effectiveCouncilId } = useScope();

  const isCreateMode = location.pathname.endsWith('/new');
  const isEditMode = location.pathname.endsWith('/edit');
  const isChartBoardView = location.pathname.includes('/chart-board');
  const isEditorView = isCreateMode || isEditMode;
  const isDetailView = Boolean(id) && !isEditMode && !isChartBoardView;

  const [structures, setStructures] = useState<GovernmentStructure[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [councilFilter, setCouncilFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('All');
  const [trackedStructureId, setTrackedStructureId] = useState('');
  const [requestUpdateTarget, setRequestUpdateTarget] = useState<string | null>(null);
  const [requestUpdateReason, setRequestUpdateReason] = useState('');

  // Editor State
  const [structId, setStructId] = useState(() => id || `str-${Date.now()}`);
  const [title, setTitle] = useState('');
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [summary, setSummary] = useState('');
  const [rootNode, setRootNode] = useState<GovStructureNode>(() =>
    createEmptyNode('LSG President')
  );
  const [supportingDocs, setSupportingDocs] = useState<DocumentRecord[]>([]);
  const [editingStatus, setEditingStatus] = useState<GovStructureStatus>('Draft');
  const [updateNote, setUpdateNote] = useState('');
  const [savingEditor, setSavingEditor] = useState(false);

  // Officer Box Editor Modal State
  const [modalNode, setModalNode] = useState<GovStructureNode | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const photoInputRef = useRef<HTMLInputElement>(null);

  // Detail / Review State
  const [detail, setDetail] = useState<GovernmentStructure | null>(null);
  const [detailDocs, setDetailDocs] = useState<DocumentRecord[]>([]);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);
  const [reviewComment, setReviewComment] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);
  const [undoOpen, setUndoOpen] = useState(false);
  const [undoReason, setUndoReason] = useState('');
  const [deleteDraftId, setDeleteDraftId] = useState<string | null>(null);
  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      // Only narrow to one council when the USG is explicitly viewing it.
      // `effectiveCouncilId` is a placeholder for USG accounts, and filtering by
      // it hid every real structure.
      const sRes = await api.structures.list(isReadOnlyView ? effectiveCouncilId : undefined);
      setStructures(sRes.structures);
    } catch (err) {
      pushToast(
        err instanceof ApiError ? err.message : 'Unable to load structures.',
        undefined,
        'error'
      );
    } finally {
      setLoadingList(false);
    }
  }, [isReadOnlyView, effectiveCouncilId, pushToast]);

  const loadDetail = useCallback(
    async (targetId: string) => {
      setLoadingDetail(true);
      try {
        const sRes = await api.structures.get(targetId);
        setDetail(sRes.structure);
        setDetailDocs(sRes.documents);
        setReviewComment(sRes.structure.reviewerComment || '');
      } catch (err) {
        pushToast(
          err instanceof ApiError ? err.message : 'Unable to load government structure.',
          undefined,
          'error'
        );
        navigate('/app/government-structure');
      } finally {
        setLoadingDetail(false);
      }
    },
    [navigate, pushToast]
  );

  // Editor initialization is deliberately separate from background refresh:
  // reloading a draft on a tick/signal would discard unsaved edits.
  useEffect(() => {
    if (!isEditorView) return;
    const timer = setTimeout(() => {
      if (isEditMode && id) {
        api.structures
          .get(id)
          .then((res) => {
            setStructId(res.structure.id);
            setTitle(res.structure.title);
            setAcademicYear(res.structure.academicYear);
            setSummary(res.structure.summary);
            setRootNode(res.structure.rootNode);
            setSupportingDocs(res.documents);
            setEditingStatus(res.structure.status);
          })
          .catch((err) => {
            pushToast(
              err instanceof ApiError ? err.message : 'Unable to load draft.',
              undefined,
              'error'
            );
            navigate('/app/government-structure');
          });
      } else {
        setStructId(`str-${Date.now()}`);
        setTitle('');
        setAcademicYear('2026-2027');
        setSummary('');
        setUpdateNote('');
        setRootNode(createEmptyNode(isUsg ? 'USG President' : 'LSG President'));
        setSupportingDocs([]);
        setEditingStatus('Draft');
      }
    }, 0);
    return () => clearTimeout(timer);
  }, [isEditorView, isEditMode, id, isUsg, navigate, pushToast]);

  // List and detail views reload on a structure signal.
  useEffect(() => {
    if (isEditorView) return;
    const timer = setTimeout(() => {
      if ((isDetailView || isChartBoardView) && id) loadDetail(id);
      else loadList();
    }, 0);
    return () => clearTimeout(timer);
  }, [isEditorView, isDetailView, isChartBoardView, id, loadDetail, loadList]);

  // Realtime: a "structure" signal means the USG advanced or decided a review
  // (or an LSG submitted one). Reload the visible record so the tracker and
  // the status pill reflect the new state without a manual refresh.
  useRealtimeSignals(
    user?.id || null,
    ['structure'],
    () => {
      if (isEditorView) return;
      if ((isDetailView || isChartBoardView) && id) void loadDetail(id);
      else void loadList();
    }
  );

  const councilNameMap = useMemo(() => {
    const map = new Map<string, string>();
    councils.forEach((c) => map.set(c.id, c.shortName));
    return map;
  }, [councils]);

  const usgOfficialStructure = useMemo(() => {
    return structures.find(
      (s) =>
        Boolean(s.isUsgStructure) ||
        s.councilId === 'usg-sumacab' ||
        s.authorKind === 'usg' ||
        s.unitType === 'usg'
    );
  }, [structures]);

  const myCouncilStructure = useMemo(() => {
    if (isUsg) return null;
    // Try matching by councilId first
    const byCouncil = structures.find((s) => s.councilId === user?.councilId);
    if (byCouncil) return byCouncil;
    // Fall back to LSG structures (isUsgStructure === false means it's an LSG structure)
    // and match by authorKind === 'lsg'
    const byAuthor = structures.find((s) => s.authorKind === 'lsg' && !s.isUsgStructure);
    if (byAuthor) return byAuthor;
    // Fall back to any structure with councilId starting with 'lsg-'
    return structures.find((s) => s.councilId?.startsWith('lsg-'));
  }, [structures, isUsg, user?.councilId]);

  // The USG side sees its own official chart in the same "your structure" slot
  // the LSG side uses. The difference is the USG account can edit it in place.
  const myUsgStructure = isUsg ? usgOfficialStructure ?? null : null;
  const myStructure = isUsg ? myUsgStructure : myCouncilStructure;

  // One open structure per account. Creating another is only possible after the
  // existing one is deleted, which is the rule the page has to enforce.
  const hasOpenStructure = Boolean(myStructure);

  // USG overview: keep the 4-step tracker on this page instead of forcing a
  // trip to the detail page. Pending reviews come first, then recent decisions.
  const approvalStructures = useMemo(() => {
    if (!isUsg) return [];
    const rank = (s: GovernmentStructure) =>
      s.status === 'Received' ? 0 : s.status === 'In Verification' ? 1 : s.status === 'Revision Requested' ? 2 : 3;
    return structures
      .filter((s) => !s.isUsgStructure && s.authorKind !== 'usg')
      .sort((a, b) => rank(a) - rank(b) || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  }, [structures, isUsg]);

  const trackedStructure = useMemo(() => {
    if (!isUsg) return null;
    return (
      approvalStructures.find((s) => s.id === trackedStructureId) ||
      approvalStructures[0] ||
      null
    );
  }, [approvalStructures, trackedStructureId, isUsg]);

  // ========== EDITOR HANDLERS ==========
  const handleAddBranch = (parentId: string) => {
    const child = createEmptyNode('Committee Head');
    setRootNode((prev) =>
      updateNodeInTree(prev, parentId, (parent) => ({
        ...parent,
        children: [...parent.children, child],
      }))
    );
    setModalNode(child);
  };

  const handleEditBox = (node: GovStructureNode) => {
    setModalNode({ ...node });
  };

  const handleRemoveBox = (nodeId: string) => {
    setRootNode((prev) => removeNodeInTree(prev, nodeId));
  };

  const handleSaveBoxModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!modalNode) return;
    if (!modalNode.name.trim() || !modalNode.position.trim()) {
      pushToast('Officer full name and position are required.', undefined, 'error');
      return;
    }
    setRootNode((prev) =>
      updateNodeInTree(prev, modalNode.id, (existing) => ({
        ...existing,
        name: modalNode.name.trim(),
        courseYearSection: modalNode.courseYearSection.trim(),
        studentNumber: modalNode.studentNumber.trim(),
        position: modalNode.position.trim(),
        dateAppointed: modalNode.dateAppointed,
        termEndDate: modalNode.termEndDate,
        photoDocId: modalNode.photoDocId,
      }))
    );
    setModalNode(null);
  };

  const handleUploadOfficerPhoto = async (file: File | undefined) => {
    if (!file || !modalNode) return;
    const ext = file.name.split('.').pop()?.toLowerCase() || '';
    if (!['jpg', 'jpeg', 'png'].includes(ext)) {
      pushToast('Officer photo must be a JPG or PNG image.', undefined, 'error');
      return;
    }
    setUploadingPhoto(true);
    try {
      const uploaded = await api.documents.upload(file, {
        submissionId: structId,
        slotKey: `officer_photo_${modalNode.id}`,
      });
      setModalNode((prev) => (prev ? { ...prev, photoDocId: uploaded.id } : null));
      setRootNode((prev) =>
        updateNodeInTree(prev, modalNode.id, (n) => ({ ...n, photoDocId: uploaded.id }))
      );
      pushToast('Officer portrait uploaded.', undefined, 'success');
    } catch (err) {
      pushToast(
        err instanceof ApiError ? err.message : 'Photo upload failed.',
        undefined,
        'error'
      );
    } finally {
      setUploadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleSaveStructure = async (submitNow: boolean) => {
    if (!title.trim()) {
      pushToast('Structure title is required.', undefined, 'error');
      return;
    }
    setSavingEditor(true);
    try {
      const docIds = supportingDocs.map((d) => d.id);
      if (isEditMode && id) {
        const isLiveUpdate = !isUsg && editingStatus !== 'Draft' && editingStatus !== 'Revision Requested';
        const res = await api.structures.update(id, {
          title: title.trim(),
          academicYear: academicYear.trim(),
          summary: summary.trim(),
          rootNode,
          supportingDocIds: docIds,
          updateNote: updateNote.trim() || undefined,
          // USG publishes directly: saving must immediately re-approve the
          // structure so it never sits as a draft the LSG side cannot see.
          submitUpdate: isUsg ? true : submitNow && isLiveUpdate,
        });
        if (isUsg) {
          pushToast(
            'USG Government Structure published.',
            'Updated executive structure is live immediately (no verification needed).',
            'success'
          );
          navigate(`/app/government-structure/${res.structure.id}`);
        } else if (submitNow) {
          if (editingStatus === 'Revision Requested') {
            await api.structures.resubmit(res.structure.id);
            pushToast('Government Structure resubmitted to USG.', undefined, 'success');
          } else if (editingStatus === 'Draft') {
            await api.structures.submit(res.structure.id);
            pushToast(
              'Government Structure submitted to USG for review.',
              undefined,
              'success'
            );
          } else {
            pushToast(
              'Structure update sent to USG',
              'USG has been notified to review and approve your updated structure.',
              'success'
            );
          }
          navigate(`/app/government-structure/${res.structure.id}`);
        } else {
          pushToast('Government Structure changes saved.', undefined, 'success');
          navigate('/app/government-structure');
        }
      } else {
        const res = await api.structures.create({
          id: structId,
          title: title.trim(),
          academicYear: academicYear.trim(),
          summary: summary.trim(),
          rootNode,
          supportingDocIds: docIds,
          submitNow: isUsg ? true : submitNow,
        });
        pushToast(
          isUsg
            ? 'USG Government Structure published directly.'
            : submitNow
            ? 'Government Structure submitted to USG for review.'
            : 'Government Structure saved as draft.',
          undefined,
          'success'
        );
        navigate(
          isUsg || submitNow
            ? `/app/government-structure/${res.structure.id}`
            : '/app/government-structure'
        );
      }
    } catch (err) {
      pushToast(
        err instanceof ApiError ? err.message : 'Unable to save structure.',
        undefined,
        'error'
      );
    } finally {
      setSavingEditor(false);
    }
  };

  // ========== USG REVIEW HANDLERS ==========
  const refreshStructures = async () => {
    const sRes = await api.structures.list(isReadOnlyView ? effectiveCouncilId : undefined);
    setStructures(sRes.structures);
    return sRes.structures;
  };

  const performDecision = async (
    target: GovernmentStructure,
    decision: 'Approved' | 'Rejected'
  ) => {
    if (decision === 'Rejected' && !reviewComment.trim()) {
      pushToast('Please enter a reason before denying this structure.', undefined, 'error');
      return false;
    }
    setSubmittingAction(true);
    try {
      const res = await api.structures.review(target.id, {
        decision,
        comment: reviewComment.trim(),
        checklist: target.checklist,
      });
      setDetail((current) => (current && current.id === res.structure.id ? res.structure : current));
      await refreshStructures();
      setReviewComment('');
      pushToast(
        `Government Structure ${decision === 'Approved' ? 'approved' : 'denied'}.`,
        undefined,
        'success'
      );
      return true;
    } catch (err) {
      pushToast(
        err instanceof ApiError ? err.message : 'Unable to record decision.',
        undefined,
        'error'
      );
      return false;
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleDecision = async (decision: 'Approved' | 'Rejected') => {
    if (!detail) return;
    await performDecision(detail, decision);
  };

  const handleOverviewDecision = async (decision: 'Approved' | 'Rejected') => {
    if (!trackedStructure) return;
    await performDecision(trackedStructure, decision);
  };

  const handleRequestUpdate = async () => {
    if (!requestUpdateTarget) return;
    const reason = requestUpdateReason.trim();
    if (!reason) {
      pushToast('Please explain what needs to be updated.', undefined, 'error');
      return;
    }
    setSubmittingAction(true);
    try {
      const res = await api.structures.requestUpdate(requestUpdateTarget, reason);
      setDetail((current) => (current && current.id === res.structure.id ? res.structure : current));
      await refreshStructures();
      setRequestUpdateTarget(null);
      setRequestUpdateReason('');
      pushToast(
        'Update requested',
        'The council will see your reason and can resubmit the structure.',
        'success'
      );
    } catch (err) {
      pushToast(
        err instanceof ApiError ? err.message : 'Unable to request an update.',
        undefined,
        'error'
      );
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleUndoDecision = async () => {
    if (!detail) return;
    if (!undoReason.trim()) {
      pushToast(
        'Please specify a reason for undoing this decision.',
        undefined,
        'error'
      );
      return;
    }
    setSubmittingAction(true);
    try {
      const res = await api.structures.undoDecision(detail.id, undoReason.trim());
      setDetail(res.structure);
      setReviewComment('');
      setUndoReason('');
      setUndoOpen(false);
      // Refresh the structures list so LSG sees the updated status (draft)
      const sRes = await api.structures.list(effectiveCouncilId);
      setStructures(sRes.structures);
      pushToast('Decision reverted to In Verification.', undefined, 'info');
    } catch (err) {
      pushToast(
        err instanceof ApiError ? err.message : 'Unable to undo decision.',
        undefined,
        'error'
      );
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleDeleteDraft = async () => {
    if (!deleteDraftId) return;
    const target = deleteDraftId;
    setDeleteDraftId(null);
    try {
      await api.structures.deleteDraft(target);
      setStructures((prev) => prev.filter((s) => s.id !== target));
      pushToast('Structure deleted.', undefined, 'info');
    } catch (err) {
      pushToast(
        err instanceof ApiError ? err.message : 'Unable to delete draft.',
        undefined,
        'error'
      );
    }
  };

  const handleDownloadDoc = async (doc: DocumentRecord) => {
    try {
      const url = await api.documents.fetchBlobUrl(doc.id, 'download');
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      pushToast('Unable to download file.', undefined, 'error');
    }
  };

  // ========== CHART BOARD VIEW ==========
  if (isChartBoardView) {
    if (loadingDetail) {
      return (
        <div className="flex flex-col gap-5 p-5 min-h-screen bg-[#FAFAF7]">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => navigate(-1)}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#4A6580] hover:text-[#0D2135] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
            <h2 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">
              Loading chart...
            </h2>
            <div className="w-[80px]" />
          </div>
          <div className="flex-1 bg-white rounded-[16px] hairline-border p-8 overflow-auto flex items-center justify-center">
            <div className="text-center text-[#7D8EA1]">Loading government structure record...</div>
          </div>
        </div>
      );
    }

    if (!detail) {
      return (
        <div className="flex flex-col gap-5 p-5 min-h-screen bg-[#FAFAF7]">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => navigate('/app/government-structure')}
              className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#4A6580] hover:text-[#0D2135] cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
            <h2 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">
              Chart not found
            </h2>
            <div className="w-[80px]" />
          </div>
          <div className="flex-1 bg-white rounded-[16px] hairline-border p-8 overflow-auto flex items-center justify-center">
            <div className="text-center text-[#7D8EA1]">Government structure record could not be loaded.</div>
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-5 p-5 min-h-screen bg-[#FAFAF7]">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#4A6580] hover:text-[#0D2135] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <h2 className="font-serif-title text-[20px] font-semibold text-[#0D2135]">
            {detail.title} - Official Chart
          </h2>
          <div className="w-[80px]" />
        </div>
        <div className="flex-1 bg-white rounded-[16px] hairline-border p-8 overflow-auto">
          <OrgChartTree rootNode={detail.rootNode} editable={false} />
        </div>
      </div>
    );
  }

  // ========== EDITOR VIEW ==========
  if (isEditorView) {
    if ((!isLsg && !isUsg) || isReadOnlyView) {
      return (
        <div className="bg-white rounded-[16px] hairline-border">
          <EmptyState
            icon={Network}
            title="Read-Only Inspection Mode"
            description="Exit read-only inspection mode to create or edit your council's Government Structure."
            actionLabel="Back to Government Structures"
            onAction={() => navigate('/app/government-structure')}
          />
        </div>
      );
    }

    const isEditingLiveLsg =
      isLsg &&
      isEditMode &&
      editingStatus !== 'Draft' &&
      editingStatus !== 'Revision Requested';

    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <button
              type="button"
              onClick={() => navigate('/app/government-structure')}
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#4A6580] hover:text-[#0D2135] mb-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Government Structures</span>
            </button>
            <h2 className="font-serif-title text-[22px] font-semibold text-[#0D2135]">
              {isUsg
                ? isEditMode
                  ? 'Edit USG Official Government Structure'
                  : 'Create USG Official Government Structure'
                : isEditMode
                ? 'Edit & Update Government Structure'
                : 'Create Government Structure'}
            </h2>
            <p className="text-[13px] text-[#4A6580]">
              {isUsg
                ? 'Build or update the central USG executive hierarchy. Changes publish immediately with no verification needed.'
                : isEditingLiveLsg
                ? 'Editing a submitted or approved LSG structure sends an immediate update notification to USG for re-approval.'
                : 'Set up your council’s hierarchical officer boxes, add branch branches, attach officer portraits, and upload supporting documents.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {!isUsg && editingStatus === 'Draft' && (
              <button
                type="button"
                disabled={savingEditor}
                onClick={() => handleSaveStructure(false)}
                className="px-4 py-2 rounded-[8px] bg-white hairline-border text-[#16324F] text-[13px] font-medium hover:bg-[#F4F2EA] disabled:opacity-50 cursor-pointer"
              >
                Save Draft
              </button>
            )}
            <button
              type="button"
              disabled={savingEditor}
              onClick={() => handleSaveStructure(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[13px] font-medium hover:bg-[#0D2135] disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-4 h-4" />
              <span>
                {isUsg
                  ? 'Publish USG Structure'
                  : isEditingLiveLsg
                  ? 'Update & Submit for USG Approval'
                  : 'Submit to USG'}
              </span>
            </button>
          </div>
        </div>

        {/* Metadata Card */}
        <section className="bg-white rounded-[16px] hairline-border p-5 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="md:col-span-2">
            <label className="block text-[12px] font-semibold text-[#0D2135] mb-1.5">
              Structure Title *
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Atate Campus LSG Organizational Chart (A.Y. 2026–2027)"
              className="w-full h-10 px-3.5 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] text-[#0D2135] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/50"
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[#0D2135] mb-1.5">
              Academic Year *
            </label>
            <input
              type="text"
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              placeholder="2026-2027"
              className="w-full h-10 px-3.5 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] text-[#0D2135] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/50"
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-[12px] font-semibold text-[#0D2135] mb-1.5">
              Council Term Notes / Description
            </label>
            <textarea
              rows={2}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Optional summary of appointed executive officers and committee structure..."
              className="w-full px-3.5 py-2.5 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] text-[#0D2135] focus:outline-none focus:ring-2 focus:ring-[#C9A24B]/50"
            />
          </div>
          {(isEditingLiveLsg || isUsg) && isEditMode && (
            <div className="md:col-span-3">
              <label className="block text-[12px] font-semibold text-[#0D2135] mb-1.5">
                Summary of Changes ({isUsg ? 'Timeline Log' : 'USG Approval Notification'})
              </label>
              <input
                type="text"
                value={updateNote}
                onChange={(e) => setUpdateNote(e.target.value)}
                placeholder={isUsg ? 'e.g., Appointed new Committee Head on Student Welfare and updated term end date.' : 'e.g., Appointed new Committee Head on Student Welfare and updated term end date.'}
                className="w-full h-10 px-3.5 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] text-[#0D2135]"
              />
            </div>
          )}
        </section>

        {/* Interactive Visual Org Chart Builder */}
        <section className="bg-white rounded-[16px] hairline-border p-5 flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="font-serif-title text-[17px] font-semibold text-[#0D2135]">
                Organizational Chart Builder
              </h3>
              <p className="text-[12px] text-[#4A6580]">
                Click the edit icon on any box to enter Name, Course/Year &amp; Section (e.g. BSIT 4A), Student Number, Position, Date Appointed, Term End Date, and Portrait Photo. Click{' '}
                <span className="font-semibold text-[#0D2135]">+ Add Branch</span> to add subordinate officer boxes underneath.
              </p>
            </div>
          </div>

          <OrgChartTree
            rootNode={rootNode}
            editable
            onEditNode={handleEditBox}
            onAddChild={handleAddBranch}
            onRemoveNode={handleRemoveBox}
          />
        </section>

        {/* Supporting Documents */}
        <section className="bg-white rounded-[16px] hairline-border p-5 flex flex-col gap-3">
          <div>
            <h3 className="font-serif-title text-[17px] font-semibold text-[#0D2135]">
              Supporting Documents
            </h3>
            <p className="text-[12px] text-[#4A6580]">
              Upload signed appointment orders, oath certificates, or adviser endorsements (PDF, DOCX, XLSX, JPG, PNG).
            </p>
          </div>
          <FileUploader
            submissionId={structId}
            slotKey="supporting_docs"
            documents={supportingDocs}
            onUploaded={(doc) =>
              setSupportingDocs((prev) =>
                prev.some((d) => d.id === doc.id) ? prev : [...prev, doc as any]
              )
            }
            onPreview={(doc) => setPreviewDoc(doc as any)}
          />
        </section>

        {/* Box Editor Modal */}
        {modalNode && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D2135]/45 p-4">
            <form
              onSubmit={handleSaveBoxModal}
              className="bg-white rounded-[16px] hairline-border max-w-lg w-full p-5 flex flex-col gap-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-serif-title text-[18px] font-semibold text-[#0D2135]">
                  Officer Box Details
                </h3>
                <button
                  type="button"
                  onClick={() => setModalNode(null)}
                  className="p-1.5 rounded-[8px] text-[#4A6580] hover:bg-[#F4F2EA] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Officer Photo Upload */}
              <div className="flex items-center gap-4 p-3.5 rounded-[12px] bg-[#FAFAF7] hairline-border">
                <OfficerPhoto
                  docId={modalNode.photoDocId}
                  name={modalNode.name}
                  sizeClass="w-16 h-16"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-[13px] font-semibold text-[#0D2135]">
                    Officer Portrait Picture
                  </p>
                  <p className="text-[11px] text-[#4A6580] mt-0.5">
                    JPG or PNG portrait shown inside this structure box.
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={uploadingPhoto}
                      onClick={() => photoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#16324F] text-white text-[12px] font-medium hover:bg-[#0D2135] disabled:opacity-50 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      <span>
                        {uploadingPhoto
                          ? 'Uploading...'
                          : modalNode.photoDocId
                          ? 'Replace Photo'
                          : 'Upload Picture'}
                      </span>
                    </button>
                    {modalNode.photoDocId && (
                      <button
                        type="button"
                        onClick={() =>
                          setModalNode((prev) => (prev ? { ...prev, photoDocId: undefined } : null))
                        }
                        className="text-[12px] text-[#A64545] hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <input
                    ref={photoInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png"
                    className="hidden"
                    onChange={(e) => handleUploadOfficerPhoto(e.target.files?.[0])}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="sm:col-span-2">
                  <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={modalNode.name}
                    onChange={(e) =>
                      setModalNode((p) => (p ? { ...p, name: e.target.value } : null))
                    }
                    placeholder="e.g., Juan Dela Cruz"
                    className="w-full h-9 px-3 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] text-[#0D2135]"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                    Course, Year &amp; Section *
                  </label>
                  <input
                    type="text"
                    required
                    value={modalNode.courseYearSection}
                    onChange={(e) =>
                      setModalNode((p) =>
                        p ? { ...p, courseYearSection: e.target.value } : null
                      )
                    }
                    placeholder="e.g., BSIT 4A"
                    className="w-full h-9 px-3 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] text-[#0D2135]"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                    Student Number *
                  </label>
                  <input
                    type="text"
                    required
                    value={modalNode.studentNumber}
                    onChange={(e) =>
                      setModalNode((p) => (p ? { ...p, studentNumber: e.target.value } : null))
                    }
                    placeholder="e.g., 2023-100421"
                    className="w-full h-9 px-3 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] text-[#0D2135]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                    Position *
                  </label>
                  <input
                    type="text"
                    required
                    value={modalNode.position}
                    onChange={(e) =>
                      setModalNode((p) => (p ? { ...p, position: e.target.value } : null))
                    }
                    placeholder="e.g., LSG President / Committee Head"
                    className="w-full h-9 px-3 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] text-[#0D2135]"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                    Date Appointed *
                  </label>
                  <input
                    type="date"
                    required
                    value={modalNode.dateAppointed}
                    onChange={(e) =>
                      setModalNode((p) => (p ? { ...p, dateAppointed: e.target.value } : null))
                    }
                    className="w-full h-9 px-3 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] text-[#0D2135]"
                  />
                </div>

                <div>
                  <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                    Term End Date (Panunungkulan) *
                  </label>
                  <input
                    type="date"
                    required
                    value={modalNode.termEndDate}
                    onChange={(e) =>
                      setModalNode((p) => (p ? { ...p, termEndDate: e.target.value } : null))
                    }
                    className="w-full h-9 px-3 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] text-[#0D2135]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[rgba(22,50,79,0.08)]">
                <button
                  type="button"
                  onClick={() => setModalNode(null)}
                  className="px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[#16324F] text-[13px] font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[13px] font-medium hover:bg-[#0D2135] cursor-pointer"
                >
                  Save Box
                </button>
              </div>
            </form>
          </div>
        )}

        <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
      </div>
    );
  }

  // ========== DETAIL & STEP PROGRESS / USG REVIEW VIEW ==========
  if (isDetailView) {
    if (loadingDetail) {
      return (
        <div className="bg-white rounded-[16px] hairline-border p-10 text-center text-[13px] text-[#7D8EA1]">
          Loading government structure record...
        </div>
      );
    }

    if (!detail) return null;

    const isDecided =
      detail.status === 'Approved' ||
      detail.status === 'Rejected' ||
      detail.status === 'Revision Requested';
    const elapsedDuration =
      detail.status === 'Draft'
        ? 'Draft'
        : formatDuration(
            detail.reviewStartedAt || detail.submittedAt || detail.createdAt,
            detail.decidedAt
          );
    const councilLabel = councilNameMap.get(detail.councilId) || detail.councilId;
    const isUsgOwnStructure =
      Boolean(detail.isUsgStructure) || detail.councilId === 'usg-sumacab';
    const isOwnLsg =
      isLsg &&
      !isReadOnlyView &&
      !isUsgOwnStructure &&
      Boolean(detail.createdBy) &&
      detail.createdBy === user?.id &&
      (detail.status === 'Draft' || detail.status === 'Revision Requested');
    const isOwnUsgEditable = isUsg && !isReadOnlyView && isUsgOwnStructure;

    // Header for Detail View
    return (
      <div className="flex flex-col gap-5">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
          <div>
            <button
              type="button"
              onClick={() => navigate('/app/government-structure')}
              className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#4A6580] hover:text-[#0D2135] mb-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Government Structures</span>
            </button>
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="font-mono text-[12px] font-semibold px-2.5 py-0.5 rounded bg-[#F4F2EA] text-[#16324F]">
                {detail.refCode}
              </span>
              <StatusPill status={detail.status} />
              {isUsgOwnStructure ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#EAF2EC] text-[#4F7A5A] text-[11px] font-semibold">
                  Direct Publish · No Verification Needed
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#EAEFF5] text-[#16324F] text-[11px] font-semibold tabular-nums">
                  <Clock className="w-3 h-3" />
                  <span>
                    {isDecided
                      ? `Review completed in ${elapsedDuration}`
                      : `Under review: ${elapsedDuration}`}
                  </span>
                </span>
              )}
              {(detail.updateCount || 0) > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-[#E7D3A1]/30 text-[#A8822F] text-[11px] font-semibold">
                  Rev #{detail.updateCount}
                </span>
              )}
            </div>
            <h2 className="font-serif-title text-[22px] font-semibold text-[#0D2135] mt-2">
              {detail.title}
            </h2>
            <p className="text-[13px] text-[#4A6580] mt-0.5">
              {councilLabel} · A.Y. {detail.academicYear} · Submitted by {detail.submitterName} ·{' '}
              {countNodes(detail.rootNode)} officer boxes
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {isOwnLsg && (
              <Link
                to={`/app/government-structure/${detail.id}/edit`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[13px] font-medium hover:bg-[#0D2135]"
              >
                <span>
                  {detail.status === 'Revision Requested'
                    ? 'Edit & Resubmit'
                    : detail.status === 'Draft'
                    ? 'Edit Draft'
                    : 'Edit & Update Structure'}
                </span>
              </Link>
            )}
            {isOwnUsgEditable && (
              <Link
                to={`/app/government-structure/${detail.id}/edit`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[13px] font-medium hover:bg-[#0D2135]"
              >
                <span>Edit USG Structure</span>
              </Link>
            )}
            {/* View Chart Board button - available for both LSG and USG when structure exists */}
            {detail.status !== 'Draft' && (
              <Link
                to={`/app/government-structure/${detail.id}/chart-board`}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] bg-white hairline-border text-[#16324F] text-[13px] font-medium hover:bg-[#F4F2EA] cursor-pointer"
              >
                <Eye className="w-4 h-4" />
                <span>View Chart Board</span>
              </Link>
            )}
          </div>
        </div>

        {/* Shipment-style live tracking (mirrors the Submission tracker) */}
        {!isUsgOwnStructure && (
          <div className="bg-white rounded-[16px] hairline-border p-4 sm:p-5">
            <h3 className="text-[13px] font-semibold text-[#0D2135] mb-3">Live review tracking</h3>
            <SubmissionTracker
              data={trackerDataFor(detail)}
              perspective={isUsg && !isReadOnlyView ? 'usg' : 'lsg'}
            />
          </div>
        )}

        {detail.reviewerComment && (
          <div
            className={`rounded-[14px] p-4 hairline-border ${
              detail.status === 'Rejected'
                ? 'bg-[#FBEAEA]'
                : detail.status === 'Revision Requested'
                ? 'bg-[#F9EFE9]'
                : detail.status === 'Approved'
                ? 'bg-[#EAF2EC]'
                : 'bg-[#F4F2EA]'
            }`}
          >
            <p className="text-[12px] font-semibold text-[#0D2135]">
              USG Reviewer Note{detail.decidedByName ? ` · ${detail.decidedByName}` : ''}
            </p>
            <p className="text-[13px] text-[#16324F] mt-1">{detail.reviewerComment}</p>
          </div>
        )}

        {/* Full Organizational Chart Inspection */}
        <section className="bg-white rounded-[16px] hairline-border p-5 flex flex-col gap-3">
          <div>
            <h3 className="font-serif-title text-[17px] font-semibold text-[#0D2135]">
              {isUsg || isUsgOwnStructure ? 'USG Organizational Structure' : 'Council Organizational Structure'}
            </h3>
            {detail.summary && (
              <p className="text-[12px] text-[#4A6580] mt-0.5">{detail.summary}</p>
            )}
          </div>
          <div className="bg-[#FAFAF7] rounded-[12px] p-4 hairline-border overflow-x-auto">
            <OrgChartTree rootNode={detail.rootNode} editable={false} />
          </div>
        </section>

        {/* Review Controls & Timeline */}
        <div className={`grid grid-cols-1 ${isUsgOwnStructure ? '' : 'lg:grid-cols-2'} gap-5`}>
          {/* Left: USG decision panel (only for LSG structures) */}
          {!isUsgOwnStructure && (
            <section className="bg-white rounded-[16px] hairline-border p-5 flex flex-col gap-4">
              <h3 className="font-serif-title text-[17px] font-semibold text-[#0D2135]">
                USG Decision
              </h3>

              {isUsg && !isReadOnlyView ? (
                isDecided ? (
                  <div className="flex flex-col gap-3">
                    <div className="bg-[#F4F2EA] rounded-[10px] p-3.5">
                      <p className="text-[12px] text-[#4A6580]">
                        Decision recorded as{' '}
                        <strong className="text-[#0D2135]">{detail.status}</strong>
                        {detail.decidedByName ? ` by ${detail.decidedByName}` : ''}.
                      </p>
                      {detail.reviewerComment && (
                        <p className="text-[12px] text-[#16324F] mt-1">{detail.reviewerComment}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {detail.status === 'Approved' && (
                        <button
                          type="button"
                          onClick={() => {
                            setRequestUpdateTarget(detail.id);
                            setRequestUpdateReason('');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#F9EFE9] text-[#B8693A] text-[12px] font-semibold hover:bg-[#f2dfd3] cursor-pointer"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Request Update</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setUndoOpen(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-white hairline-border text-[#0D2135] text-[12px] font-medium hover:bg-[#FAFAF7] cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Undo Decision</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="text-[12px] text-[#4A6580]">
                      Approving publishes this chart. Denying requires a reason the council will see.
                    </p>
                    <div>
                      <label className="block text-[12px] font-semibold text-[#0D2135] mb-1">
                        Reason (required to deny)
                      </label>
                      <textarea
                        rows={3}
                        value={reviewComment}
                        onChange={(e) => setReviewComment(e.target.value)}
                        placeholder="Explain what is missing or wrong with this chart..."
                        className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] text-[#0D2135]"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2 flex-wrap">
                      <button
                        type="button"
                        disabled={submittingAction || !reviewComment.trim()}
                        onClick={() => handleDecision('Rejected')}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-[8px] bg-[#FBEAEA] text-[#A64545] text-[12px] font-semibold hover:bg-[#f6d5d5] disabled:opacity-50 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Deny</span>
                      </button>
                      <button
                        type="button"
                        disabled={submittingAction}
                        onClick={() => handleDecision('Approved')}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 rounded-[8px] bg-[#4F7A5A] text-white text-[12px] font-semibold hover:bg-[#3f6448] disabled:opacity-50 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Approve</span>
                      </button>
                    </div>
                  </>
                )
              ) : (
                <p className="text-[12px] text-[#4A6580]">
                  {isDecided
                    ? `USG recorded this structure as ${detail.status}.`
                    : 'Waiting for the USG office to approve or deny this structure.'}
                </p>
              )}
            </section>
          )}

          {/* Right: Supporting Documents & Step Timeline */}
          <div className="flex flex-col gap-5">
            <section className="bg-white rounded-[16px] hairline-border p-5 flex flex-col gap-3">
              <h3 className="font-serif-title text-[17px] font-semibold text-[#0D2135]">
                Supporting Documents ({detailDocs.length})
              </h3>
              {detailDocs.length === 0 ? (
                <p className="text-[12px] text-[#7D8EA1]">
                  No supporting files attached to this structure.
                </p>
              ) : (
                <div className="space-y-2">
                  {detailDocs.map((doc) => (
                    <div
                      key={doc.id}
                      className="bg-[#FAFAF7] hairline-border rounded-[10px] px-3.5 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="w-4 h-4 text-[#16324F] shrink-0" />
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-[#0D2135] truncate">
                            {doc.name}
                          </p>
                          <p className="text-[11px] text-[#7D8EA1]">
                            v{doc.currentVersion} · Uploaded by {doc.uploadedByName}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPreviewDoc(doc)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] text-[12px] font-medium text-[#16324F] hover:bg-white cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Preview</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadDoc(doc)}
                          aria-label={`Download ${doc.name}`}
                          className="p-1.5 rounded-[8px] text-[#4A6580] hover:text-[#16324F] hover:bg-white cursor-pointer"
                        >
                          <Download className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>


          </div>
        </div>

        {/* Undo Decision Modal */}
        {undoOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D2135]/45 p-4">
            <div className="bg-white rounded-[16px] hairline-border max-w-md w-full p-5 flex flex-col gap-4">
              <h3 className="font-serif-title text-[18px] font-semibold text-[#0D2135]">
                Undo USG Decision
              </h3>
              <p className="text-[13px] text-[#4A6580]">
                Provide a reason to reopen this Government Structure back to In Verification status.
              </p>
              <textarea
                rows={3}
                value={undoReason}
                onChange={(e) => setUndoReason(e.target.value)}
                placeholder="Reason for reopening decision..."
                className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] text-[#0D2135]"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setUndoOpen(false)}
                  className="px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[#16324F] text-[13px] font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submittingAction || !undoReason.trim()}
                  onClick={handleUndoDecision}
                  className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[13px] font-medium hover:bg-[#0D2135] disabled:opacity-50 cursor-pointer"
                >
                  Confirm Undo
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Request Update Modal */}
        {requestUpdateTarget && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D2135]/45 p-4">
            <div className="bg-white rounded-[16px] hairline-border max-w-md w-full p-5 flex flex-col gap-4">
              <h3 className="font-serif-title text-[18px] font-semibold text-[#0D2135]">
                Request an Update
              </h3>
              <p className="text-[13px] text-[#4A6580]">
                The council will see this reason and can edit and resubmit the approved structure.
              </p>
              <textarea
                rows={3}
                value={requestUpdateReason}
                onChange={(e) => setRequestUpdateReason(e.target.value)}
                placeholder="What needs to be updated?"
                className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] text-[#0D2135]"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRequestUpdateTarget(null)}
                  className="px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[#16324F] text-[13px] font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submittingAction || !requestUpdateReason.trim()}
                  onClick={handleRequestUpdate}
                  className="px-4 py-2 rounded-[8px] bg-[#B8693A] text-white text-[13px] font-medium hover:bg-[#9d572f] disabled:opacity-50 cursor-pointer"
                >
                  Send Request
                </button>
              </div>
            </div>
          </div>
        )}

        <DocumentPreviewModal doc={previewDoc} onClose={() => setPreviewDoc(null)} />
      </div>
    );
  }

  // ========== LIST / OVERVIEW VIEW ==========
  const visibleStructures = structures.filter((s) => {
    if (isUsg && councilFilter !== 'all' && s.councilId !== councilFilter) return false;
    if (statusFilter !== 'All' && s.status !== statusFilter) return false;
    return true;
  });

  const summaryItems = [
    {
      label: 'Total Structures',
      value: String(structures.length),
      hint: isUsg ? 'Submitted campus charts' : 'Council org charts',
    },
    {
      label: 'In Verification',
      value: String(
        structures.filter((s) => s.status === 'In Verification' || s.status === 'Received').length
      ),
      hint: 'Active USG step queue',
    },
    {
      label: 'Approved',
      value: String(structures.filter((s) => s.status === 'Approved').length),
      hint: 'Certified officer rosters',
    },
    {
      label: isUsg ? 'Needs Revision' : 'Drafts & Revision',
      value: String(
        structures.filter((s) => s.status === 'Revision Requested' || s.status === 'Draft').length
      ),
      hint: isUsg ? 'Returned to LSG' : 'Editable by council',
    },
  ];

  const columns: ColumnDef<GovernmentStructure>[] = [
    {
      key: 'refCode',
      header: 'Reference',
      render: (row) => (
        <span className="font-mono text-[12px] font-semibold text-[#16324F]">
          {row.refCode}
        </span>
      ),
    },
    {
      key: 'title',
      header: 'Government Structure',
      render: (row) => (
        <div className="flex flex-col">
          <span className="font-medium text-[#0D2135]">{row.title}</span>
          <span className="text-[11px] text-[#7D8EA1]">
            A.Y. {row.academicYear} · {countNodes(row.rootNode)} officer boxes
          </span>
        </div>
      ),
    },
    {
      key: 'council',
      header: 'Council',
      render: (row) => (
        <span className="text-[12px] text-[#4A6580]">
          {councilNameMap.get(row.councilId) || row.councilId}
        </span>
      ),
    },
    {
      key: 'step',
      header: 'Timeline',
      render: (row) => {
        const isUsgOwn = Boolean(row.isUsgStructure) || row.councilId === 'usg-sumacab';
        if (isUsgOwn) {
          return (
            <div className="flex flex-col">
              <span className="text-[12px] font-semibold text-[#4F7A5A]">
                Direct Publish (No Verification)
              </span>
              <span className="text-[11px] text-[#7D8EA1]">Official USG Hierarchy</span>
            </div>
          );
        }
        return (
          <div className="flex flex-col">
            <span className="text-[12px] font-semibold text-[#0D2135]">
              {row.status === 'Draft' ? 'Not submitted' : row.status}
            </span>
            <span className="text-[11px] text-[#7D8EA1] tabular-nums">
              {row.status === 'Draft'
                ? 'Draft'
                : row.decidedAt
                  ? `Decided in ${formatDuration(
                      row.reviewStartedAt || row.submittedAt || row.createdAt,
                      row.decidedAt
                    )}`
                  : `Submitted ${formatDuration(
                      row.submittedAt || row.createdAt,
                      new Date().toISOString()
                    )} ago`}
            </span>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <StatusPill status={row.status} />,
    },
    {
      key: 'actions',
      header: 'Action',
      align: 'right',
      render: (row) => {
        const isUsgOwn = Boolean(row.isUsgStructure) || row.councilId === 'usg-sumacab';
        const isOwnDraft = Boolean(row.createdBy) && row.createdBy === user?.id && !isUsgOwn;
        const canEditRow =
          (isUsg && !isReadOnlyView && isUsgOwn) ||
          (isLsg &&
            !isReadOnlyView &&
            isOwnDraft &&
            (row.status === 'Draft' || row.status === 'Revision Requested'));
        return (
          <div className="flex items-center justify-end gap-2">
            {canEditRow && (
              <Link
                to={`/app/government-structure/${row.id}/edit`}
                onClick={(e) => e.stopPropagation()}
                className="px-2.5 py-1 rounded-[8px] bg-[#F4F2EA] text-[#16324F] text-[12px] font-medium hover:bg-[#E7D3A1]/50"
              >
                {row.status === 'Draft' ? 'Edit' : 'Edit & Update'}
              </Link>
            )}
            {isLsg && !isReadOnlyView && isOwnDraft && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setDeleteDraftId(row.id);
                }}
                className="px-2.5 py-1 rounded-[8px] bg-[#FBEAEA] text-[#A64545] text-[12px] font-medium cursor-pointer"
              >
                Delete
              </button>
            )}
            {isUsg && !isReadOnlyView && (
              <button
                type="button"
                onClick={() => setDeleteDraftId(row.id)}
                className="px-2.5 py-1 rounded-[8px] bg-[#FBEAEA] text-[#A64545] text-[12px] font-medium cursor-pointer"
              >
                Delete
              </button>
            )}
            <Link
              to={`/app/government-structure/${row.id}`}
              onClick={(e) => e.stopPropagation()}
              className="px-3 py-1 rounded-[8px] bg-[#16324F] text-white text-[12px] font-medium hover:bg-[#0D2135]"
            >
              {isUsg && !isUsgOwn ? 'Review' : isUsgOwn ? 'View Chart' : 'Track Progress'}
            </Link>
          </div>
        );
      },
    },
  ];

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-serif-title text-[22px] font-semibold text-[#0D2135]">
            Government Structure &amp; Officer Tree
          </h2>
          <p className="text-[13px] text-[#4A6580]">
            {isUsg
              ? 'Publish USG’s own executive structure directly, then review LSG charts with approve or deny.'
              : 'Build or update your council’s hierarchical officer boxes (with branch branches & portraits) and track live USG approval steps.'}
          </p>
        </div>
        {(isLsg || isUsg) && !isReadOnlyView && (
          <Link
            to="/app/government-structure/new"
            className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-[8px] text-white text-[13px] font-medium hover:bg-[#0D2135] shrink-0 ${
              hasOpenStructure ? 'bg-[#CED6E0] cursor-not-allowed' : 'bg-[#16324F]'
            }`}
            onClick={(e) => {
              if (hasOpenStructure) {
                e.preventDefault();
                pushToast(
                  'You already have a structure',
                  isUsg
                    ? 'Edit your USG structure instead. Delete it first if you want to start over.'
                    : 'Delete your existing submission first before creating a new one.',
                  'error'
                );
              }
            }}
          >
            <Plus className="w-4 h-4" />
            <span>
              {isUsg ? 'Create USG Government Structure' : 'Create Government Structure'}
            </span>
          </Link>
        )}
      </div>

      {isUsg && <SummaryStrip items={summaryItems} />}

      {isUsg && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* USG's own structure: same card as LSG's, but editable. */}
          <section className="bg-white rounded-[16px] hairline-border p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#A8822F]" />
                <h3 className="font-serif-title text-[18px] font-semibold text-[#0D2135]">
                  Your USG Structure
                </h3>
              </div>
              {myUsgStructure ? (
                <StatusPill status={myUsgStructure.status} />
              ) : (
                <span className="px-2.5 py-0.5 rounded-full bg-[#EAF2EC] text-[#4F7A5A] text-[11px] font-semibold">
                  Official
                </span>
              )}
            </div>

            {myUsgStructure ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-[#0D2135]">
                    {myUsgStructure.title}
                  </span>
                  <div className="flex items-center gap-2">
                    <Link
                      to={`/app/government-structure/${myUsgStructure.id}/chart-board`}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-white hairline-border text-[#16324F] text-[12px] font-medium hover:bg-[#F4F2EA]"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>View Board</span>
                    </Link>
                    {!isReadOnlyView && (
                      <Link
                        to={`/app/government-structure/${myUsgStructure.id}/edit`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#16324F] text-white text-[12px] font-medium hover:bg-[#0D2135]"
                      >
                        <span>Edit Structure</span>
                      </Link>
                    )}
                  </div>
                </div>
                <div className="bg-[#FAFAF7] rounded-[12px] p-4 hairline-border overflow-hidden">
                  <OrgChartTree
                    rootNode={myUsgStructure.rootNode}
                    editable={false}
                    fit
                    fitHeight={240}
                  />
                </div>
                <p className="text-[11px] text-[#7D8EA1]">
                  Published directly — no verification needed. Edits go live immediately.
                </p>
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#FAFAF7] rounded-[12px] hairline-border border-dashed">
                <Network className="w-10 h-10 text-[#CED6E0] mb-3" />
                <p className="text-[13px] text-[#4A6580] mb-4">No USG government structure yet.</p>
                {!isReadOnlyView && (
                  <Link
                    to="/app/government-structure/new"
                    className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[13px] font-medium hover:bg-[#0D2135]"
                  >
                    Build USG Structure
                  </Link>
                )}
              </div>
            )}
          </section>
          {/* LSG submission review: chart + tracker + approve/deny inline. */}
          <section className="bg-white rounded-[16px] hairline-border p-5 flex flex-col gap-4">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-5 h-5 text-[#16324F]" />
              <h3 className="font-serif-title text-[18px] font-semibold text-[#0D2135]">
                LSG Submission Review
              </h3>
            </div>
            {approvalStructures.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#FAFAF7] rounded-[12px] hairline-border border-dashed">
                <Network className="w-10 h-10 text-[#CED6E0] mb-3" />
                <p className="text-[13px] text-[#4A6580]">No LSG submissions to review yet.</p>
              </div>
            ) : (
              <>
                <select
                  value={trackedStructure?.id ?? ''}
                  onChange={(e) => setTrackedStructureId(e.target.value)}
                  className="h-9 px-3 rounded-[8px] bg-white hairline-border text-[13px] text-[#0D2135] w-full"
                  aria-label="Choose an LSG submission to review"
                >
                  {approvalStructures.map((s) => (
                    <option key={s.id} value={s.id}>
                      {councilNameMap.get(s.councilId) || s.title} — {s.status}
                    </option>
                  ))}
                </select>
                {trackedStructure && (
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[13px] font-medium text-[#0D2135]">
                          {trackedStructure.title}
                        </span>
                        <StatusPill status={trackedStructure.status} />
                        <span className="text-[11px] text-[#7D8EA1]">
                          {councilNameMap.get(trackedStructure.councilId) ||
                            trackedStructure.councilId}
                        </span>
                      </div>
                      <Link
                        to={`/app/government-structure/${trackedStructure.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#16324F] text-white text-[12px] font-medium hover:bg-[#0D2135]"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>Open review</span>
                      </Link>
                    </div>
                    <div className="bg-[#FAFAF7] rounded-[12px] p-4 hairline-border overflow-hidden">
                      <OrgChartTree
                        rootNode={trackedStructure.rootNode}
                        editable={false}
                        fit
                        fitHeight={200}
                      />
                    </div>
                    <SubmissionTracker
                      data={trackerDataFor(trackedStructure)}
                      perspective="usg"
                    />
                    {trackedStructure.status === 'Received' ||
                    trackedStructure.status === 'In Verification' ? (
                      <div className="flex flex-col gap-2 pt-3 border-t border-[rgba(22,50,79,0.08)]">
                        <textarea
                          rows={2}
                          value={reviewComment}
                          onChange={(e) => setReviewComment(e.target.value)}
                          placeholder="Reason (required to deny)..."
                          className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] text-[#0D2135]"
                        />
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={submittingAction || !reviewComment.trim()}
                            onClick={() => handleOverviewDecision('Rejected')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[8px] bg-[#FBEAEA] text-[#A64545] text-[12px] font-semibold hover:bg-[#f6d5d5] disabled:opacity-50 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Deny</span>
                          </button>
                          <button
                            type="button"
                            disabled={submittingAction}
                            onClick={() => handleOverviewDecision('Approved')}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[8px] bg-[#4F7A5A] text-white text-[12px] font-semibold hover:bg-[#3f6448] disabled:opacity-50 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                        </div>
                      </div>
                    ) : trackedStructure.status === 'Approved' ? (
                      <div className="flex flex-col gap-2 pt-3 border-t border-[rgba(22,50,79,0.08)]">
                        <p className="text-[12px] text-[#4A6580]">
                          Need changes after approval? Send the council a reason and they can resubmit.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setRequestUpdateTarget(trackedStructure.id);
                            setRequestUpdateReason('');
                          }}
                          className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#F9EFE9] text-[#B8693A] text-[12px] font-semibold hover:bg-[#f2dfd3] cursor-pointer"
                        >
                          <ShieldAlert className="w-3.5 h-3.5" />
                          <span>Request Update</span>
                        </button>
                      </div>
                    ) : (
                      <div className="pt-3 border-t border-[rgba(22,50,79,0.08)]">
                        <p className="text-[12px] text-[#4A6580]">
                          {trackedStructure.status === 'Revision Requested'
                            ? 'Waiting for the council to edit and resubmit.'
                            : 'This submission was denied.'}
                        </p>
                        {trackedStructure.reviewerComment && (
                          <p className="text-[12px] text-[#16324F] mt-1">
                            {trackedStructure.reviewerComment}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}

      {isLsg && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* USG Official View (ReadOnly for LSG) */}
          <section className="bg-white rounded-[16px] hairline-border p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Network className="w-5 h-5 text-[#16324F]" />
                <h3 className="font-serif-title text-[18px] font-semibold text-[#0D2135]">
                  USG University Structure
                </h3>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-[#EAF2EC] text-[#4F7A5A] text-[11px] font-semibold">
                Official
              </span>
            </div>
            {usgOfficialStructure ? (
              <>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[12px] text-[#4A6580]">
                    View the latest central University Student Government executive hierarchy.
                  </p>
                  <Link
                    to={`/app/government-structure/${usgOfficialStructure.id}`}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#16324F] text-white text-[12px] font-medium hover:bg-[#0D2135] shrink-0"
                  >
                    <span>View USG Gov Structure</span>
                  </Link>
                </div>
                <div className="bg-[#FAFAF7] rounded-[12px] p-4 hairline-border overflow-hidden max-h-[380px] relative group">
                  <OrgChartTree
                    rootNode={usgOfficialStructure.rootNode}
                    editable={false}
                    fit
                    fitHeight={260}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-white via-transparent to-transparent opacity-60 pointer-events-none" />
                  <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none">
                    <button
                      type="button"
                      onClick={() => navigate(`/app/government-structure/${usgOfficialStructure.id}`)}
                      className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[13px] font-medium shadow-lg pointer-events-auto cursor-pointer"
                    >
                      View Board Style Chart
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <div className="p-10 text-center bg-[#FAFAF7] rounded-[12px] hairline-border">
                <p className="text-[13px] text-[#7D8EA1]">No official USG structure published yet.</p>
              </div>
            )}
          </section>

          {/* LSG's Own Structure & Tracking */}
          <section className="bg-white rounded-[16px] hairline-border p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#A8822F]" />
                <h3 className="font-serif-title text-[18px] font-semibold text-[#0D2135]">
                  Your Council Structure
                </h3>
              </div>
              {myCouncilStructure && <StatusPill status={myCouncilStructure.status} />}
            </div>

            {myCouncilStructure ? (
              <>
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-medium text-[#0D2135]">{myCouncilStructure.title}</span>
                    <div className="flex items-center gap-2">
                      {myCouncilStructure.status !== 'Draft' && (
                        <Link
                          to={`/app/government-structure/${myCouncilStructure.id}/chart-board`}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-white hairline-border text-[#16324F] text-[12px] font-medium hover:bg-[#F4F2EA] cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>View Chart Board</span>
                        </Link>
                      )}
                      {(myCouncilStructure.status === 'Draft' ||
                        myCouncilStructure.status === 'Revision Requested') &&
                        !isReadOnlyView && (
                          <Link
                            to={`/app/government-structure/${myCouncilStructure.id}/edit`}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[#16324F] text-white text-[12px] font-medium hover:bg-[#0D2135] cursor-pointer"
                          >
                            <span>
                              {myCouncilStructure.status === 'Revision Requested'
                                ? 'Edit & Resubmit'
                                : 'Edit Draft'}
                            </span>
                          </Link>
                        )}
                      <button
                        type="button"
                        onClick={() => navigate(`/app/government-structure/${myCouncilStructure.id}`)}
                        className="text-[12px] font-semibold text-[#16324F] hover:underline cursor-pointer"
                      >
                        Track Progress
                      </button>
                    </div>
                  </div>
                  <SubmissionTracker data={trackerDataFor(myCouncilStructure)} />
                  {myCouncilStructure.status === 'Revision Requested' && (
                    <div className="rounded-[10px] bg-[#F9EFE9] p-3">
                      <p className="text-[12px] font-semibold text-[#0D2135]">
                        USG requested an update
                      </p>
                      {myCouncilStructure.reviewerComment && (
                        <p className="text-[12px] text-[#16324F] mt-0.5">
                          {myCouncilStructure.reviewerComment}
                        </p>
                      )}
                    </div>
                  )}
                  {myCouncilStructure.status === 'Rejected' && (
                    <div className="rounded-[10px] bg-[#FBEAEA] p-3">
                      <p className="text-[12px] font-semibold text-[#0D2135]">USG denied this structure</p>
                      {myCouncilStructure.reviewerComment && (
                        <p className="text-[12px] text-[#16324F] mt-0.5">
                          {myCouncilStructure.reviewerComment}
                        </p>
                      )}
                      <p className="text-[11px] text-[#7D8EA1] mt-1">
                        Delete this structure to start a new submission.
                      </p>
                    </div>
                  )}
                </div>
                {!isReadOnlyView && (
                  <div className="pt-3 border-t border-[rgba(22,50,79,0.08)]">
                    <button
                      type="button"
                      onClick={() => setDeleteDraftId(myCouncilStructure.id)}
                      className="w-full px-4 py-2 rounded-[8px] bg-[#FBEAEA] text-[#A64545] text-[13px] font-medium hover:bg-[#f6d5d5] cursor-pointer flex items-center justify-center gap-2"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Delete Structure (to create new)</span>
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-[#FAFAF7] rounded-[12px] hairline-border border-dashed">
                <Network className="w-10 h-10 text-[#CED6E0] mb-3" />
                <p className="text-[13px] text-[#4A6580] mb-4">
                  You haven't submitted an organizational chart yet.
                </p>
                {!isReadOnlyView && (
                  <Link
                    to="/app/government-structure/new"
                    className="px-4 py-2 rounded-[8px] bg-[#16324F] text-white text-[13px] font-medium hover:bg-[#0D2135]"
                  >
                    Build Structure Now
                  </Link>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {isUsg && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(['All', 'Received', 'In Verification', 'Approved', 'Revision Requested', 'Rejected', 'Draft'] as const).map(
                (st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-3 py-1.5 rounded-full text-[12px] font-medium cursor-pointer transition-colors ${
                      statusFilter === st
                        ? 'bg-[#16324F] text-white'
                        : 'bg-white hairline-border text-[#4A6580] hover:text-[#0D2135]'
                    }`}
                  >
                    {st}
                  </button>
                )
              )}
            </div>

            <select
              value={councilFilter}
              onChange={(e) => setCouncilFilter(e.target.value)}
              className="h-9 px-3 rounded-[8px] bg-white hairline-border text-[13px] text-[#0D2135]"
            >
              <option value="all">All Local Councils</option>
              {councils
                .filter((c) => c.type === 'lsg')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.shortName}
                  </option>
                ))}
            </select>
          </div>

          <DataTable
            columns={columns}
            rows={visibleStructures}
            loading={loadingList}
            onRowClick={(row) => navigate(`/app/government-structure/${row.id}`)}
            emptyIcon={Network}
            emptyTitle="No government structures found"
            emptyDescription="No local councils match the current filter."
          />
        </>
      )}

      {requestUpdateTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D2135]/45 p-4">
          <div className="bg-white rounded-[16px] hairline-border max-w-md w-full p-5 flex flex-col gap-4">
            <h3 className="font-serif-title text-[18px] font-semibold text-[#0D2135]">
              Request an Update
            </h3>
            <p className="text-[13px] text-[#4A6580]">
              The council will see this reason and can edit and resubmit the approved structure.
            </p>
            <textarea
              rows={3}
              value={requestUpdateReason}
              onChange={(e) => setRequestUpdateReason(e.target.value)}
              placeholder="What needs to be updated?"
              className="w-full px-3 py-2 rounded-[8px] bg-[#FAFAF7] hairline-border text-[13px] text-[#0D2135]"
            />
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRequestUpdateTarget(null)}
                className="px-4 py-2 rounded-[8px] bg-[#F4F2EA] text-[#16324F] text-[13px] font-medium cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingAction || !requestUpdateReason.trim()}
                onClick={handleRequestUpdate}
                className="px-4 py-2 rounded-[8px] bg-[#B8693A] text-white text-[13px] font-medium hover:bg-[#9d572f] disabled:opacity-50 cursor-pointer"
              >
                Send Request
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteDraftId)}
        title="Delete this structure?"
        message="This organizational chart will be permanently removed. You can create a new one afterwards."
        confirmLabel="Delete structure"
        destructive
        onConfirm={handleDeleteDraft}
        onCancel={() => setDeleteDraftId(null)}
      />
    </div>
  );
};
