export type UserRole = 'usg_president' | 'lsg_president';

export type CouncilType = 'usg' | 'lsg';

export type SubmissionStatus =
  | 'Draft'
  | 'Received'
  | 'In Verification'
  | 'Revision Requested'
  | 'Approved'
  | 'Rejected';

export type DocumentType =
  | 'Resolution'
  | 'Endorsement'
  | 'Activity Proposal'
  | 'Budget Release Request'
  | 'Liquidation Report'
  | 'General Requirement';

export interface BaseRecord {
  id: string;
  councilId: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface Council extends BaseRecord {
  slug: string;
  name: string;
  shortName: string;
  campus: string;
  type: CouncilType;
  description: string;
}

export interface User extends BaseRecord {
  authUserId?: string;
  name: string;
  email: string;
  role: UserRole;
  title: string;
  active: boolean;
  verificationStatus?: 'pending' | 'verified' | 'rejected';
  verifiedBy?: string;
  verifiedAt?: string;
  rejectionReason?: string;
  passwordHash?: string; // Never sent to client
}

export interface PublicUser {
  id: string;
  authUserId?: string;
  councilId: string;
  name: string;
  email: string;
  role: UserRole;
  title: string;
  active: boolean;
  verificationStatus?: 'pending' | 'verified' | 'rejected';
  verifiedBy?: string;
  verifiedAt?: string;
  rejectionReason?: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentVersion {
  version: number;
  fileName: string;
  storedPath: string;
  size: number;
  mime: string;
  uploadedBy: string;
  uploadedByName: string;
  uploadedAt: string;
}

export interface DocumentRecord extends BaseRecord {
  submissionId: string;
  slotKey?: string;
  name: string;
  size: number;
  mime: string;
  uploadedBy: string;
  uploadedByName: string;
  currentVersion: number;
  versions: DocumentVersion[];
  tags?: string[];
  classificationLabel?: string;
}

export interface ChecklistItem {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
}

export interface TimelineEntry {
  id: string;
  status: SubmissionStatus;
  step?: 1 | 2 | 3 | 4;
  stepLabel?: string;
  action?: string;
  actorId: string;
  actorName: string;
  note: string;
  timestamp: string;
}

export const SUBMISSION_REVIEW_STEPS: Array<{
  step: 1 | 2 | 3 | 4;
  label: string;
  description: string;
}> = [
  {
    step: 1,
    label: 'Intake & Details',
    description: 'Confirm council origin, target event, amount, and submission metadata.',
  },
  {
    step: 2,
    label: 'Document Verification',
    description: 'Inspect attached files, signatures, and uploaded versions.',
  },
  {
    step: 3,
    label: 'Requirements Checklist',
    description: 'Verify compliance criteria and enter official USG remarks.',
  },
  {
    step: 4,
    label: 'Final Decision',
    description: 'Approve submission, request revision, or decline/reject with an official reason.',
  },
];

export interface Submission extends BaseRecord {
  refCode: string;
  title: string;
  docType: DocumentType;
  status: SubmissionStatus;
  submitterName: string;
  relatedEvent: string;
  eventId?: string;
  requirementId?: string;
  customSlots?: RequiredSlot[];
  amountRequested: number;
  linkedResolutionRef?: string;
  description: string;
  assignedReviewerId?: string;
  assignedReviewerName?: string;
  reviewerComment: string;
  enteredVerificationAt?: string;
  submittedAt?: string;
  reviewStep?: 1 | 2 | 3 | 4;
  reviewStartedAt?: string;
  stepEnteredAt?: string;
  declinedAtStep?: 1 | 2 | 3 | 4;
  decidedByName?: string;
  decidedAt?: string;
  checklist: ChecklistItem[];
  timeline: TimelineEntry[];
}

export interface Budget extends BaseRecord {
  academicYear: string;
  allocated: number;
  released: number;
  spent: number;
  liquidationOverdueDays: number;
  lastLiquidationDate?: string;
}

export interface BudgetPool {
  id: string;
  academicYear: string;
  periodType: 'annual' | 'monthly';
  periodLabel: string;
  totalPool: number;
  updatedBy: string;
  updatedAt: string;
}

export interface LiquidationRecord extends BaseRecord {
  amount: number;
  note: string;
  eventId?: string;
  eventTitle?: string;
  documentIds: string[];
  loggedByName: string;
}

export interface EventBudgetRollup {
  eventId: string;
  title: string;
  councilId: string;
  date: string;
  scope: 'university-wide' | 'council';
  allocatedBudget: number;
  pendingRelease: number;
  released: number;
  spent: number;
  remaining: number;
}

export interface BudgetSummaryMetrics {
  totalPool: number;
  totalCouncilAllocated: number;
  totalEventAllocated: number;
  unallocatedPool: number;
  totalReleased: number;
  totalSpent: number;
  totalRemaining: number;
  overAllocated: boolean;
}

export interface BudgetRequestHistoryEntry {
  id: string;
  step: 1 | 2 | 3 | 4;
  stepLabel: string;
  action: string;
  actorId: string;
  actorName: string;
  note: string;
  timestamp: string;
}

export interface BudgetRequestChecklist {
  detailsVerified: boolean;
  documentsVerified: boolean;
  budgetVerified: boolean;
}

export const BUDGET_REVIEW_STEPS: Array<{
  step: 1 | 2 | 3 | 4;
  label: string;
  description: string;
}> = [
  {
    step: 1,
    label: 'Intake & Details',
    description: 'Review submitted purpose, amount requested, and council standing.',
  },
  {
    step: 2,
    label: 'Document Verification',
    description: 'Inspect attached resolutions, breakdowns, and official signatures.',
  },
  {
    step: 3,
    label: 'Budget Assessment',
    description: 'Confirm remaining council allocation and liquidation clearance.',
  },
  {
    step: 4,
    label: 'Final Decision',
    description: 'Approve fund disbursement or decline with an official reason.',
  },
];

export interface BudgetRequest extends BaseRecord {
  submissionId?: string;
  eventId?: string;
  eventTitle?: string;
  linkedResolutionRef?: string;
  amount: number;
  purpose: string;
  requestedByName: string;
  status: 'Pending' | 'In Review' | 'Approved' | 'Declined';
  reviewStep: 1 | 2 | 3 | 4;
  reviewStartedAt?: string;
  stepEnteredAt?: string;
  declinedAtStep?: 1 | 2 | 3 | 4;
  reviewChecklist?: BudgetRequestChecklist;
  decisionReason?: string;
  decidedByName?: string;
  decidedAt?: string;
  documentIds: string[];
  history: BudgetRequestHistoryEntry[];
}

export interface GovEvent extends BaseRecord {
  title: string;
  description: string;
  date: string; // YYYY-MM-DD
  venue: string;
  scope: 'university-wide' | 'council';
  isDeadline: boolean;
  allocatedBudget?: number;
}

export interface AppNotification extends BaseRecord {
  targetRole?: 'usg' | 'lsg' | 'all';
  title: string;
  message: string;
  linkPath?: string;
  readBy: string[];
}

export interface AuditLogEntry extends BaseRecord {
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  actorLabel?: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
}

export interface Announcement extends BaseRecord {
  title: string;
  message: string;
  authorName: string;
  priority: 'Notice' | 'Advisory' | 'Urgent';
}

export interface AlertSettings {
  verificationStuckDays: number;
  liquidationOverdueDays: number;
  upcomingDeadlineDays: number;
}

export interface RequiredSlot {
  key: string;
  label: string;
  acceptedExts: string[];
  required: boolean;
  multiple?: boolean;
}

export const DOCUMENT_REQUIREMENTS: Record<DocumentType, RequiredSlot[]> = {
  Resolution: [
    { key: 'signed_resolution', label: 'Signed Resolution (PDF)', acceptedExts: ['PDF'], required: true },
    { key: 'supporting_docs', label: 'Supporting Documents (Optional)', acceptedExts: ['PDF', 'DOCX', 'XLSX', 'JPG', 'PNG'], required: false, multiple: true },
  ],
  Endorsement: [
    { key: 'endorsement_letter', label: 'Endorsement Letter (PDF or DOCX)', acceptedExts: ['PDF', 'DOCX'], required: true },
  ],
  'Activity Proposal': [
    { key: 'proposal_doc', label: 'Activity Proposal (PDF or DOCX)', acceptedExts: ['PDF', 'DOCX'], required: true },
    { key: 'budget_breakdown', label: 'Budget Breakdown (XLSX or PDF, Optional)', acceptedExts: ['XLSX', 'PDF'], required: false },
  ],
  'Budget Release Request': [
    { key: 'budget_breakdown', label: 'Budget Breakdown (XLSX or PDF)', acceptedExts: ['XLSX', 'PDF'], required: true },
    { key: 'supporting_pdf', label: 'Signed Resolution / Request Letter (PDF)', acceptedExts: ['PDF'], required: true },
  ],
  'Liquidation Report': [
    { key: 'liquidation_form', label: 'Liquidation Form (PDF)', acceptedExts: ['PDF'], required: true },
    { key: 'receipts', label: 'Official Receipts (Images or PDFs)', acceptedExts: ['PDF', 'JPG', 'PNG'], required: true, multiple: true },
  ],
  'General Requirement': [
    { key: 'requirement_file', label: 'Requirement Document', acceptedExts: ['PDF', 'DOCX', 'XLSX', 'JPG', 'PNG'], required: true },
  ],
};

export interface DocumentClassification {
  tags: string[];
  category: string;
  confidence: number;
}

export interface SubmissionSummary {
  submissionId: string;
  refCode: string;
  title: string;
  summary: string;
  keyPoints: string[];
  fiscalImpact: string;
  recommendedFocus: string;
}

export interface StatusPrediction {
  submissionId: string;
  likelyStatus: 'Approved' | 'Revision Requested' | 'Rejected';
  probabilities: {
    Approved: number;
    'Revision Requested': number;
    Rejected: number;
  };
  factors: string[];
}

export interface RequirementTile {
  id: string;
  label: string;
  required: boolean;
  acceptedExts: string[];
  maxSizeMb: number;
}

export interface RequirementAssignment extends BaseRecord {
  title: string;
  docType: DocumentType;
  description: string;
  deadline: string; // YYYY-MM-DD
  assignedCouncilIds: string[];
  tiles: RequirementTile[];
  relatedEventId?: string;
  relatedEventTitle?: string;
  issuedByName: string;
}

export interface RequirementCouncilStatus {
  councilId: string;
  councilName: string;
  shortName: string;
  submissionId?: string;
  refCode?: string;
  status: SubmissionStatus | 'Not Submitted' | 'Overdue';
  reviewStep?: 1 | 2 | 3 | 4;
  submittedAt?: string;
}

export interface ComplianceRow {
  councilId: string;
  councilName: string;
  shortName: string;
  campus: string;
  reqAssigned: number;
  reqApproved: number;
  reqInProgress: number;
  reqPendingOrOverdue: number;
  subTotal: number;
  subApproved: number;
  subRevisions: number;
  structureId?: string;
  structureTitle?: string;
  structureStatus: GovStructureStatus | 'Not Filed';
  budgetAllocated: number;
  budgetReleased: number;
  budgetSpent: number;
  overdueDays: number;
  score: number;
  standing: 'On track' | 'Needs follow-up' | 'At risk';
}

export interface SentimentItem {
  id: string;
  source: string;
  councilId: string;
  sentiment: 'Positive' | 'Neutral' | 'Negative';
  snippet: string;
  actionItem: string;
  linkPath?: string;
}

export interface SentimentReport {
  overall: 'Positive' | 'Neutral' | 'Negative';
  score: number;
  breakdown: {
    Positive: number;
    Neutral: number;
    Negative: number;
  };
  actionItems: string[];
  items: SentimentItem[];
}

export interface AutocompleteSuggestion {
  field: 'title' | 'description' | 'linkedResolutionRef' | 'relatedEvent';
  label: string;
  value: string;
  category: string;
}

export interface BudgetAnomaly {
  id: string;
  requestId: string;
  councilId: string;
  councilName: string;
  purpose: string;
  amount: number;
  baselineAverage: number;
  spikePct: number;
  severity: 'high' | 'medium';
  reasons: string[];
}

export interface MeetingMinute extends BaseRecord {
  title: string;
  sessionDate: string;
  venue: string;
  attendees: string[];
  agenda: string[];
  keyDecisions: string[];
  actionItems: string[];
  sourceType: 'transcript' | 'audio';
  sourceFileName?: string;
  formattedText: string;
}

// ==================== INBOX MESSENGER ====================
export const INBOX_REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '👏'] as const;

export interface InboxReaction {
  emoji: string;
  userId: string;
  userName: string;
}

export interface InboxMessage {
  id: string;
  threadKey: string; // 'channel:usg-umbrella' or 'dm:<sortedUserIdA>__<sortedUserIdB>'
  senderId: string;
  senderName: string;
  senderRole?: UserRole;
  senderCouncilId: string;
  recipientId?: string; // present for DM
  text: string;
  reactions: InboxReaction[];
  readBy: string[];
  unsent: boolean;
  unsentAt?: string;
  createdAt: string;
  updatedAt?: string;
}

export interface InboxThreadSummary {
  threadKey: string;
  kind: 'channel' | 'dm';
  title: string;
  subtitle: string;
  peerUserId?: string;
  councilId?: string;
  peerRole?: UserRole;
  lastMessage?: InboxMessage | null;
  unreadCount: number;
  online: boolean;
}

// ==================== GOVERNMENT STRUCTURE ====================
export type GovStructureStatus =
  | 'Draft'
  | 'Received'
  | 'In Verification'
  | 'Revision Requested'
  | 'Approved'
  | 'Rejected';

export interface GovStructureNode {
  id: string;
  name: string;
  courseYearSection: string; // e.g., "BSIT 4A"
  studentNumber: string; // e.g., "2023-100421"
  position: string; // e.g., "LSG President"
  dateAppointed: string; // YYYY-MM-DD
  termEndDate: string; // YYYY-MM-DD
  photoDocId?: string;
  children: GovStructureNode[];
}

export interface GovStructureChecklistItem {
  id: string;
  label: string;
  hint: string;
  checked: boolean;
}

export interface GovStructureTimelineEntry {
  id: string;
  status: GovStructureStatus;
  step?: 1 | 2 | 3 | 4;
  stepLabel?: string;
  action?: string;
  actorId: string;
  actorName: string;
  note: string;
  timestamp: string;
}

export const STRUCTURE_REVIEW_STEPS = [
  'Intake & Hierarchy',
  'Officer Credentials & Photos',
  'Supporting Documents',
  'Final Decision',
] as const;

export interface GovernmentStructure extends BaseRecord {
  createdBy: string;
  refCode: string;
  title: string;
  academicYear: string;
  summary: string;
  isUsgStructure?: boolean;
  authorKind?: string;
  unitType?: string;
  updateCount?: number;
  lastUpdatedNote?: string;
  status: GovStructureStatus;
  submitterName: string;
  submittedAt?: string;
  reviewStep?: 1 | 2 | 3 | 4;
  reviewStartedAt?: string;
  stepEnteredAt?: string;
  declinedAtStep?: 1 | 2 | 3 | 4;
  reviewerComment: string;
  assignedReviewerId?: string;
  assignedReviewerName?: string;
  decidedByName?: string;
  decidedAt?: string;
  rootNode: GovStructureNode;
  supportingDocIds: string[];
  checklist: GovStructureChecklistItem[];
  timeline: GovStructureTimelineEntry[];
}
