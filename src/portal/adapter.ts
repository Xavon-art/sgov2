import type {
  AccountLock,
  Announcement,
  Budget,
  BudgetPool,
  BudgetRequest,
  BudgetSummaryMetrics,
  Council,
  GovEvent,
  GovernanceModel,
  NotificationItem,
  PortalPermissions,
  PublicUser,
  RequirementAssignment,
  Submission,
  SubmissionStatus,
  SubmissionSummary,
} from "./types";
import { isUnitarySession } from "./unitary";

type Json = Record<string, unknown>;

type SessionPayload = {
  ok: boolean;
  account?: Json;
  role?: Json;
  dashboard?: Json;
  units?: unknown;
  notifications?: unknown;
  unreadCount?: number;
  budget?: Json | null;
  serverNow?: string;
  governanceModel?: string;
  accountKind?: string;
  lock?: Json;
};

export type PortalSnapshot = {
  user: PublicUser;
  councils: Council[];
  submissions: Submission[];
  budgets: Budget[];
  pool: BudgetPool;
  budgetSummary: BudgetSummaryMetrics;
  requests: BudgetRequest[];
  events: GovEvent[];
  requirements: RequirementAssignment[];
  announcements: Announcement[];
  notifications: NotificationItem[];
  unreadCount: number;
  featuredSummary: SubmissionSummary | null;
  permissions: PortalPermissions;
  isUsg: boolean;
  isUnitary: boolean;
  governanceModel: GovernanceModel;
  accountKind: string;
  isAdmin: boolean;
  ownCouncilId: string;
  scopeLabel: string;
  roleBadge: string;
  serverNow: string;
  lock: AccountLock | null;
};

function record(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Json)
    : {};
}

function list(value: unknown): Json[] {
  return Array.isArray(value) ? value.map(record) : [];
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function num(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function timestamp(value: unknown): string {
  const raw = text(value);
  if (!raw) return new Date().toISOString();
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

function shortName(name: string): string {
  const cleaned = name.replace(/^(College|Campus|Department|Local Student Government)\s+of\s+/i, "").trim();
  return (cleaned || name).slice(0, 42);
}

function mapSubmissionStatus(value: unknown): SubmissionStatus {
  const status = text(value).toLowerCase();
  if (status === "returned") return "Revision Requested";
  if (status === "submitted" || status === "under_review") return "Received";
  if (status === "approved" || status === "done") return "Approved";
  if (status === "rejected" || status === "declined") return "Rejected";
  if (status === "draft" || status === "pending") return "Draft";
  return "Received";
}

function mapRequestStatus(value: unknown): BudgetRequest["status"] {
  const status = text(value).toLowerCase();
  if (status === "approved") return "Approved";
  if (status === "declined" || status === "rejected") return "Declined";
  if (status === "submitted") return "In Review";
  return "Pending";
}

function mapDocType(value: unknown) {
  const type = text(value).toLowerCase();
  if (type.includes("budget")) return "Budget Release Request" as const;
  if (type.includes("resolution")) return "Resolution" as const;
  if (type.includes("endorsement")) return "Endorsement" as const;
  if (type.includes("liquid")) return "Liquidation Report" as const;
  return "Activity Proposal" as const;
}

function findCouncilId(councils: Council[], name: string, fallback: string): string {
  if (!name) return fallback;
  return councils.find((council) => council.name === name || council.shortName === name)?.id ?? fallback;
}

/** Maps one authenticated local session into the source dashboard's contracts. */
export function buildPortalSnapshot(payload: SessionPayload): PortalSnapshot {
  const account = record(payload.account);
  const role = record(payload.role);
  const dashboard = record(payload.dashboard);
  const budget = payload.budget ? record(payload.budget) : null;

  const isUsg = text(role.side) === "usg";
  const governanceRaw = text(account.governanceModel) || text(payload.governanceModel);
  const governanceModel: GovernanceModel =
    governanceRaw === "federated" || governanceRaw === "unitary" ? governanceRaw : "";
  const accountKind = text(account.accountKind) || text(payload.accountKind) || text(role.accountKind);
  const isUnitary =
    isUnitarySession({ governanceModel, accountKind }) || Boolean(role.isCentral);
  const isAdmin = Boolean(role.isAdmin);
  const unitId = typeof role.unitId === "string" ? role.unitId : null;
  const unitName = text(role.unitName);
  const campus = text(account.campusName, "Sumacab Campus");
  const university = text(account.universityName, "NEUST");

  const rawUnits = list(payload.units);
  const unitNameById = new Map<string, string>(
    rawUnits.map((unit) => [text(unit.id), text(unit.name)]),
  );

  const councils: Council[] = rawUnits.map((unit) => {
    const name = text(unit.name, "Local Council");
    const seats = Array.isArray(unit.seats) ? unit.seats : [];
    const accountEmails = Array.isArray(unit.emails)
      ? unit.emails.map((value) => text(value)).filter(Boolean)
      : [];
    const seatEmail = seats.find((s: any) => s && s.email)?.email || "";
    // A seat-less LSG invite has no row in `seats`, so the council's accounts are
    // the reliable source; fall back to a seated officer's email when absent.
    const email = accountEmails.length > 0 ? accountEmails.join(", ") : seatEmail;
    const type = text(unit.unitType).toLowerCase() === "usg" ? "usg" : "lsg";
    // A local council is invited under the campus/department location it serves,
    // and that location is the name it was created with. A nested unit reports
    // the unit it sits in; only the university-wide council uses the campus the
    // signed-in account belongs to.
    const parentId = text(unit.parentId);
    const parentName = parentId ? unitNameById.get(parentId) ?? "" : "";
    const location = text(unit.campusName);
    const unitCampus = type === "usg" ? campus : parentName || location || name || campus;
    return {
      id: text(unit.id),
      slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "local-council",
      name,
      shortName: shortName(name),
      campus: unitCampus,
      type,
      description: "",
      email,
    };
  });

  if (councils.length === 0 && unitId) {
    councils.push({
      id: unitId,
      slug: "local-council",
      name: unitName || "Local Council",
      shortName: shortName(unitName || "Local Council"),
      campus,
      type: isUsg ? "usg" : "lsg",
      description: "",
    });
  }

  const ownCouncilId = unitId ?? (isUsg ? "usg-sumacab" : (councils[0]?.id ?? "local-council"));
  const now = text(payload.serverNow) || new Date().toISOString();

  const themeModeRaw = text(account.themeMode);
  const themeMode: PublicUser["themeMode"] =
    themeModeRaw === "dark" || themeModeRaw === "system" ? themeModeRaw : "light";
  const themeColorRaw = text(account.themeColor).trim();
  const themeColor = /^#[0-9A-Fa-f]{6}$/.test(themeColorRaw) ? themeColorRaw.toLowerCase() : "#16324f";

  const user: PublicUser = {
    id: text(account.id, "local-account"),
    councilId: ownCouncilId,
    name: text(account.displayName, "SmartGov Officer"),
    email: text(account.email),
    role: isUsg ? "usg_president" : "lsg_president",
    title: isUnitary
      ? "Central Student Government"
      : isUsg
        ? "University Student Government"
        : "Local Student Government",
    governanceModel,
    accountKind,
    active: true,
    verificationStatus: "verified",
    createdBy: text(account.id, "local-account"),
    createdAt: now,
    updatedAt: now,
    profilePicture: (account.profilePicture as string | null | undefined) ?? (account.avatarPath as string | null | undefined) ?? null,
    avatarPath: (account.avatarPath as string | null | undefined) ?? (account.profilePicture as string | null | undefined) ?? null,
    themeColor,
    themeMode,
  };

  const proposals = list(dashboard.proposals);
  const budgetsRaw = list(dashboard.budgets);
  const tasks = list(dashboard.tasks);
  const notifications = list(payload.notifications).map<NotificationItem>((item) => ({
    id: text(item.id),
    title: text(item.title, "Notification"),
    body: typeof item.body === "string" ? item.body : null,
    href: typeof item.link === "string" && item.link ? item.link : null,
    readAt: item.readAt === null || typeof item.readAt === "string" ? item.readAt : null,
    createdAt: timestamp(item.createdAt),
  }));

  const submissions: Submission[] = proposals.map((proposal) => {
    const id = text(proposal.id);
    const createdAt = timestamp(proposal.createdAt);
    return {
      id,
      councilId: findCouncilId(councils, text(proposal.unitName), ownCouncilId),
      refCode: `SG-${id.slice(0, 8).toUpperCase() || "DRAFT"}`,
      title: text(proposal.title, "Untitled submission"),
      docType: mapDocType(proposal.activityType),
      status: mapSubmissionStatus(proposal.status),
      reviewerComment: "",
      submittedAt: createdAt,
      updatedAt: createdAt,
      createdAt,
      reviewStep: 1,
    };
  });

  // A USG assignment is stored as a task. Show the council's assignments in the
  // same list so the officer who must submit can open and complete one.
  if (!isUsg) {
    for (const task of tasks) {
      const id = text(task.id);
      if (!id || submissions.some((existing) => existing.id === id)) continue;
      const createdAt = timestamp(task.dueDate ?? now);
      submissions.push({
        id,
        councilId: ownCouncilId,
        refCode: `SG-${id.slice(0, 8).toUpperCase()}`,
        title: text(task.title, "Assigned submission"),
        docType: "General Requirement",
        status: mapSubmissionStatus(task.mineStatus ?? "pending"),
        reviewerComment: "",
        submittedAt: createdAt,
        updatedAt: createdAt,
        createdAt,
        reviewStep: 1,
      });
    }
  }

  const budgets: Budget[] = budgetsRaw.map((item) => {
    const id = text(item.id);
    return {
      id,
      councilId: findCouncilId(councils, text(item.unitName), ownCouncilId),
      allocated: num(item.requestedTotal),
      released: num(item.approvedTotal),
      spent: num(item.approvedTotal),
      liquidationOverdueDays: 0,
    };
  });

  // The local LSG budget RPC is the authoritative per-unit money view; the
  // unified payload only carries request rows. Prepend its synthesized budget
  // so the source LSG overview reads real local totals.
  if (budget && budget.ok === true) {
    const totalSpent = num(budget.totalSpent);
    const remaining = num(budget.remaining);
    budgets.unshift({
      id: `lsg-budget-${ownCouncilId}`,
      councilId: ownCouncilId,
      allocated: totalSpent + remaining,
      released: totalSpent,
      spent: totalSpent,
      liquidationOverdueDays: 0,
    });
  }

  const requests: BudgetRequest[] = budgetsRaw.map((item) => ({
    id: text(item.id),
    councilId: findCouncilId(councils, text(item.unitName), ownCouncilId),
    amount: num(item.requestedTotal),
    purpose: text(item.title, "Budget request"),
    status: mapRequestStatus(item.status),
  }));

  const events: GovEvent[] = tasks.map((task) => ({
    id: text(task.id),
    title: text(task.title, "Assigned task"),
    date: text(task.dueDate, now.slice(0, 10)),
    venue: "",
    scope: "council",
    isDeadline: Boolean(task.overdue) || Boolean(text(task.dueDate)),
  }));

  const requirements: RequirementAssignment[] = tasks.map((task) => ({
    id: text(task.id),
    title: text(task.title, "Assigned requirement"),
    deadline: text(task.dueDate, now.slice(0, 10)),
    tiles: [],
    councilsStatus: councils.map((council) => ({
      councilId: council.id,
      status: task.awaitingMe ? "Not Submitted" : "Approved",
    })),
  }));

  const announcements: Announcement[] = notifications.slice(0, 8).map((item) => ({
    id: item.id,
    title: item.title,
    message: item.body ?? "",
    priority: "Notice",
    createdAt: item.createdAt,
  }));

  const totalAllocated = budgets.reduce((sum, item) => sum + item.allocated, 0);
  const totalReleased = budgets.reduce((sum, item) => sum + item.released, 0);
  const totalSpent = budgets.reduce((sum, item) => sum + item.spent, 0);

  const pool: BudgetPool = {
    id: "local-pool",
    academicYear: text(account.universityName) ? "A.Y. 2026–2027" : "A.Y. 2026–2027",
    periodType: "annual",
    periodLabel: "Current allocation",
    totalPool: totalAllocated,
    updatedBy: user.id,
    updatedAt: now,
  };

  const budgetSummary: BudgetSummaryMetrics = {
    totalPool: totalAllocated,
    totalCouncilAllocated: totalAllocated,
    totalEventAllocated: 0,
    unallocatedPool: Math.max(0, totalAllocated - totalSpent),
    totalReleased,
    totalSpent,
    totalRemaining: Math.max(0, totalAllocated - totalSpent),
    overAllocated: false,
  };

  const featuredSubmission =
    submissions.find(
      (submission) =>
        (submission.docType === "Resolution" ||
          submission.docType === "Activity Proposal" ||
          submission.docType === "Budget Release Request") &&
        submission.status !== "Draft",
    ) ?? submissions.find((submission) => submission.status !== "Draft");

  const featuredSummary: SubmissionSummary | null = featuredSubmission
    ? {
        submissionId: featuredSubmission.id,
        refCode: featuredSubmission.refCode,
        title: featuredSubmission.title,
        summary: `Portal record for ${featuredSubmission.title}. Review the local proposal and its attached requirements for full details.`,
        keyPoints: [featuredSubmission.docType, featuredSubmission.status],
        fiscalImpact: "See the linked budget request for amounts.",
        recommendedFocus: "Confirm completeness before the next review step.",
      }
    : null;

  const granted = Array.isArray(role.permissions) ? role.permissions.map(String) : [];
  const canInvite = Boolean(role.canInvite) || granted.includes("can_invite");
  // Owner and federated USG accounts keep full access. A centralized invited
  // officer works in the same workspace, but every module is gated by the
  // None/Read/Read-Write grants stored with their invitation.
  const scopedCentral = isUnitary && isUsg && !isAdmin;
  const canRead = (module: string) =>
    !scopedCentral || granted.includes(module + ".read") || granted.includes(module + ".write");
  const canWrite = (module: string) => !scopedCentral || granted.includes(module + ".write");
  const anyAccess = canRead("budget") || canRead("submissions") || canRead("org") || canRead("settings");

  const permissions: PortalPermissions = {
    reviewSubmissions: canWrite("submissions"),
    bulkReview: canWrite("submissions"),
    allocateBudget: canWrite("budget"),
    approveReleases: canWrite("budget"),
    reviewBudgetReleases: canWrite("budget"),
    flagOverdueLiquidation: canWrite("budget"),
    manageUsers: isAdmin || (scopedCentral ? canWrite("org") || canInvite : canInvite),
    broadcastAnnouncement: isAdmin || (scopedCentral && canWrite("org")),
    exportUniversityReport: canRead("org") || (!scopedCentral && isUsg),
    viewAdminPages: isAdmin || (scopedCentral ? anyAccess : isUsg),
    createDraft: canRead("submissions") || (!scopedCentral && isUsg),
    submitFinal: canWrite("submissions") || !scopedCentral,
    requestBudgetRelease: canRead("budget") || (!scopedCentral && isUsg),
    moduleGrants: scopedCentral ? granted : [],
  };

  const lockRaw = record(payload.lock);
  const lock: AccountLock | null =
    lockRaw.locked === true && typeof lockRaw.scheduledFor === "string"
      ? {
          organizationName: text(lockRaw.organizationName, "your organization"),
          requestedAt: text(lockRaw.requestedAt, now),
          scheduledFor: text(lockRaw.scheduledFor),
          undoDeadline: text(lockRaw.undoDeadline),
          canUndo: Boolean(lockRaw.canUndo),
          isOwner: Boolean(lockRaw.isOwner),
        }
      : null;

  return {
    user,
    councils,
    submissions,
    budgets,
    pool,
    budgetSummary,
    requests,
    events,
    requirements,
    announcements,
    notifications,
    unreadCount: num(payload.unreadCount),
    featuredSummary,
    permissions,
    isUsg,
    isUnitary,
    governanceModel,
    accountKind,
    isAdmin,
    ownCouncilId,
    scopeLabel: isUsg ? `${university} · ${campus}` : (unitName || campus),
    roleBadge: isUnitary ? (isAdmin ? "Faculty Adviser" : text(role.positionTitle, "Central Officer")) : isUsg ? "USG Admin" : "LSG Officer",
    serverNow: now,
    lock,
  };
}
