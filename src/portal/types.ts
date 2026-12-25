/** Minimal source-portal contracts used by the adapted USG/LSG dashboard. */

export type UserRole = "usg_president" | "lsg_president";
export type GovernanceModel = "federated" | "unitary" | "";
export type CouncilType = "usg" | "lsg";
export type SubmissionStatus =
  | "Draft"
  | "Received"
  | "In Verification"
  | "Revision Requested"
  | "Approved"
  | "Rejected";
export type DocumentType =
  | "Resolution"
  | "Endorsement"
  | "Activity Proposal"
  | "Budget Release Request"
  | "Liquidation Report"
  | "General Requirement";

export interface Council {
  id: string;
  slug: string;
  name: string;
  shortName: string;
  campus: string;
  type: CouncilType;
  description: string;
  email?: string;
}

/**
 * The whole-organization lock shown while a USG account deletion is counting
 * down. Everyone in the organization sees the countdown; only the owner can
 * request the emailed undo link.
 */
export interface AccountLock {
  organizationName: string;
  requestedAt: string;
  scheduledFor: string;
  undoDeadline: string;
  canUndo: boolean;
  isOwner: boolean;
}

export interface PublicUser {
  id: string;
  councilId: string;
  name: string;
  email: string;
  role: UserRole;
  title: string;
  governanceModel: GovernanceModel;
  accountKind: string;
  active: boolean;
  verificationStatus?: "pending" | "verified" | "rejected";
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  profilePicture?: string | null;
  avatarPath?: string | null;
  themeColor?: string;
  themeMode?: "light" | "dark" | "system";
}

export interface Submission {
  id: string;
  councilId: string;
  refCode: string;
  title: string;
  docType: DocumentType;
  status: SubmissionStatus;
  reviewerComment: string;
  submittedAt?: string;
  updatedAt: string;
  createdAt: string;
  enteredVerificationAt?: string;
  decidedAt?: string;
  reviewStep?: 1 | 2 | 3 | 4;
}

export interface Budget {
  id: string;
  councilId: string;
  allocated: number;
  released: number;
  spent: number;
  liquidationOverdueDays: number;
}

export interface BudgetPool {
  id: string;
  academicYear: string;
  periodType: "annual" | "monthly";
  periodLabel: string;
  totalPool: number;
  updatedBy: string;
  updatedAt: string;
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

export interface BudgetRequest {
  id: string;
  councilId: string;
  amount: number;
  purpose: string;
  status: "Pending" | "In Review" | "Approved" | "Declined";
}

export interface GovEvent {
  id: string;
  title: string;
  date: string;
  venue: string;
  scope: "university-wide" | "council";
  isDeadline: boolean;
}

export interface Announcement {
  id: string;
  title: string;
  message: string;
  priority: "Notice" | "Advisory" | "Urgent";
  createdAt: string;
}

export interface RequirementTile {
  id: string;
  label: string;
  required: boolean;
  acceptedExts: string[];
  maxSizeMb: number;
}

export interface RequirementCouncilStatus {
  councilId: string;
  status: SubmissionStatus | "Not Submitted" | "Overdue";
  submissionId?: string;
}

export interface RequirementAssignment {
  id: string;
  title: string;
  deadline: string;
  tiles: RequirementTile[];
  councilsStatus: RequirementCouncilStatus[];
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

export interface NotificationItem {
  id: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface PortalPermissions {
  reviewSubmissions: boolean;
  bulkReview: boolean;
  allocateBudget: boolean;
  approveReleases: boolean;
  reviewBudgetReleases: boolean;
  flagOverdueLiquidation: boolean;
  manageUsers: boolean;
  broadcastAnnouncement: boolean;
  exportUniversityReport: boolean;
  viewAdminPages: boolean;
  createDraft: boolean;
  submitFinal: boolean;
  requestBudgetRelease: boolean;
  /** Raw module grants for permission-scoped central officers. */
  moduleGrants: string[];
}
