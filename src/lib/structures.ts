import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";

type Json = Record<string, unknown>;

function record(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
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

export function mapGovernmentStructure(entry: Json) {
  const document = record(entry.document);
  const rootNode =
    document.rootNode && typeof document.rootNode === "object"
      ? document.rootNode
      : {
          id: `root-${text(entry.id)}`,
          name: text(entry.unitName, "Council"),
          courseYearSection: "",
          studentNumber: "",
          position: text(entry.unitType).toLowerCase() === "usg" ? "USG President" : "LSG President",
          dateAppointed: new Date().toISOString().slice(0, 10),
          termEndDate: `${new Date().getFullYear() + 1}-05-31`,
          children: [],
        };

  const supportingDocIds = Array.isArray(document.supportingDocIds)
    ? document.supportingDocIds.map((value) => String(value))
    : [];

  return {
    id: text(entry.id),
    createdBy: text(entry.createdBy),
    councilId: text(entry.unitId),
    refCode: `GS-${text(entry.id).slice(0, 8).toUpperCase()}`,
    title: text(document.title, text(entry.termLabel, `${text(entry.unitName, "Council")} Government Structure`)),
    academicYear: text(
      document.academicYear,
      `${text(entry.startsOn).slice(0, 4)}-${text(entry.endsOn).slice(0, 4)}`,
    ),
    summary: text(entry.note),
    isUsgStructure: text(entry.authorKind) === "usg" || text(entry.unitType).toLowerCase() === "usg",
    authorKind: text(entry.authorKind),
    unitType: text(entry.unitType),
    updateCount: num(entry.revision),
    lastUpdatedNote: text(entry.note),
    status: mapStatus(entry.status),
    submitterName: text(entry.submittedBy, "Unknown"),
    submittedAt: entry.submittedAt ? timestamp(entry.submittedAt) : undefined,
    reviewStep: text(entry.status).toLowerCase() === "submitted" ? 1 : 4,
    reviewStartedAt: entry.submittedAt ? timestamp(entry.submittedAt) : undefined,
    stepEnteredAt: entry.decidedAt
      ? timestamp(entry.decidedAt)
      : entry.submittedAt
        ? timestamp(entry.submittedAt)
        : undefined,
    declinedAtStep: null,
    reviewerComment: text(entry.decisionRemark),
    assignedReviewerId: undefined,
    assignedReviewerName: undefined,
    decidedByName: entry.decidedBy ? text(entry.decidedBy) : undefined,
    decidedAt: entry.decidedAt ? timestamp(entry.decidedAt) : undefined,
    rootNode,
    supportingDocIds,
    checklist: Array.isArray(document.checklist) ? document.checklist : [],
    timeline: Array.isArray(document.timeline) ? document.timeline : [],
    createdAt: timestamp(entry.createdAt),
    updatedAt: timestamp(entry.updatedAt),
  };
}

export async function listStructureEntries(token: string) {
  const result = await callRpc<RpcResult & Json>("list_structure_queue", {
    p_session_token: token,
  });
  if (!result.ok) {
    throw new Error(messageFor(result.reason));
  }
  return [...list(result.pending), ...list(result.decided), ...list(result.drafts)];
}

export function findStructureEntry(entries: Json[], id: string) {
  return entries.find((entry) => text(entry.id) === id) || null;
}

export function parseAcademicYear(value: string): { startsOn: string; endsOn: string } {
  const match = value.trim().match(/^(\d{4})(?:-(\d{4}))?$/);
  if (match) {
    const startYear = Number(match[1]);
    const endYear = match[2] ? Number(match[2]) : startYear + 1;
    return {
      startsOn: `${startYear}-06-01`,
      endsOn: `${endYear}-05-31`,
    };
  }
  const now = new Date();
  const startYear = now.getFullYear();
  return {
    startsOn: `${startYear}-06-01`,
    endsOn: `${startYear + 1}-05-31`,
  };
}

function mapStatus(value: unknown): string {
  const status = text(value).toLowerCase();
  if (status === "approved") return "Approved";
  if (status === "rejected") return "Rejected";
  if (status === "returned") return "Revision Requested";
  if (status === "submitted") return "Received";
  if (status === "draft") return "Draft";
  return "Received";
}
