export type TaskStatus =
  | "pending"
  | "draft"
  | "under_review"
  | "returned"
  | "approved"
  | "rejected"
  | "overdue";

export interface TaskRequirement {
  id: string;
  position?: number;
  label: string;
  instructions?: string;
  acceptedTypes?: string[];
  required?: boolean;
  sampleFile?: unknown;
  myAnswer?: {
    reviewStatus?: string;
    reviewNote?: string;
    reviewedAt?: string;
    linkUrl?: string;
    storagePath?: string;
    originalName?: string;
    mimeType?: string;
    sizeBytes?: number;
    respondedAt?: string;
  } | null;
  verdicts?: Array<{
    unitId: string;
    unitName?: string;
    reviewStatus?: string;
    reviewNote?: string;
    linkUrl?: string;
    storagePath?: string;
    originalName?: string;
    respondedAt?: string;
  }>;
}

export interface TaskAssignment {
  unitId: string;
  unitName?: string;
  status?: string;
  effectiveStatus?: string;
  note?: string;
  submittedAt?: string | null;
  late?: boolean;
  reviewOpenedAt?: string | null;
  reviewDueAt?: string | null;
  reviewOverdue?: boolean;
  assignedAt?: string;
  dueAt?: string | null;
  autoClosedAt?: string | null;
  reopenedAt?: string | null;
  updatedAt?: string;
  mine?: boolean;
  openedByUsgAt?: string | null;
}

export interface TaskDetail {
  ok?: boolean;
  task?: {
    id: string;
    title: string;
    details?: string;
    dueDate?: string | null;
    dueTime?: string | null;
    dueTimezone?: string | null;
    dueAt?: string | null;
    assignedAt?: string;
    gracePeriodMinutes?: number;
    reviewSlaDays?: number;
    autoClosedAt?: string | null;
    reopenedAt?: string | null;
    priority?: string;
    autoClose?: boolean;
    closed?: boolean;
    closedAt?: string | null;
    closingNote?: string;
    overdue?: boolean;
    daysLeft?: number | null;
    doneUnits?: number;
    totalUnits?: number;
    openedByUsgAt?: string | null;
  };
  canClose?: boolean;
  isUsg?: boolean;
  myUnitIds?: string[];
  assignments?: TaskAssignment[];
  requirements?: TaskRequirement[];
  openedByUsgAt?: string | null;
}

export interface TaskListItem {
  taskId?: string;
  id?: string;
  title: string;
  details?: string;
  dueDate?: string | null;
  dueTime?: string | null;
  dueTimezone?: string | null;
  dueAt?: string | null;
  priority?: string;
  status?: string;
  submittedAt?: string | null;
  late?: boolean;
  openedByUsgAt?: string | null;
  requirementCount?: number;
  answeredCount?: number;
  // list_tasks shape
  assignments?: TaskAssignment[];
  doneUnits?: number;
  totalUnits?: number;
  overdue?: boolean;
  daysLeft?: number | null;
  createdAt?: string;
  isUsg?: boolean;
}

export interface ReviewQueueItem {
  taskId?: string;
  task_id?: string;
  title: string;
  unitId?: string;
  unit_id?: string;
  unitName?: string;
  unit_name?: string;
  status?: string;
  submittedAt?: string;
  submitted_at?: string;
  late?: boolean;
  openedByUsgAt?: string;
  opened_by_usg_at?: string;
  dueDate?: string;
  due_date?: string;
  dueTime?: string;
  due_time?: string;
  dueTimezone?: string;
  due_timezone?: string;
  requirementCount?: number;
  requirement_count?: number;
  reviewedCount?: number;
  reviewed_count?: number;
}

export function taskIdOf(t: TaskListItem): string {
  return (t.taskId ?? t.id ?? "") as string;
}

export function reviewTaskId(r: ReviewQueueItem): string {
  return (r.taskId ?? r.task_id ?? "") as string;
}

export function reviewUnitId(r: ReviewQueueItem): string {
  return (r.unitId ?? r.unit_id ?? "") as string;
}
