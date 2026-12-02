import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { currentAccount, readSessionToken } from "@/lib/auth/session";
import { messageFor } from "@/lib/auth/messages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Json = Record<string, unknown>;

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

function mapStatus(value: unknown): string {
  const status = text(value).toLowerCase();
  if (status === "approved") return "Approved";
  if (status === "rejected") return "Rejected";
  if (status === "returned") return "Revision Requested";
  if (status === "submitted") return "Received";
  if (status === "draft") return "Draft";
  return "Received";
}

function mapStructure(entry: Json) {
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

function combineQueue(result: Json): Json[] {
  return [...list(result.pending), ...list(result.decided), ...list(result.drafts)];
}

function parseAcademicYear(value: string): { startsOn: string; endsOn: string } {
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

export async function GET(request: Request) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const account = await currentAccount();
  if (!account) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  const url = new URL(request.url);
  const councilId = url.searchParams.get("councilId");

  try {
    const result = await callRpc<RpcResult & Json>("list_structure_queue", {
      p_session_token: token,
    });
    if (!result.ok) {
      return NextResponse.json({ ok: false, message: messageFor(result.reason) }, { status: 400 });
    }

    let structures = combineQueue(result).map(mapStructure);
    if (councilId) {
      structures = structures.filter((structure) => structure.councilId === councilId);
    }

    return NextResponse.json({ structures });
  } catch (error) {
    console.error("[structures:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function POST(request: Request) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const account = await currentAccount();
  if (!account) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request body." }, { status: 400 });
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) {
    return NextResponse.json({ ok: false, message: "Structure title is required." }, { status: 400 });
  }

  const academicYear = typeof body.academicYear === "string" && body.academicYear.trim()
    ? body.academicYear.trim()
    : "2026-2027";
  const summary = typeof body.summary === "string" ? body.summary.trim() : "";
  const rootNode = body.rootNode && typeof body.rootNode === "object" ? body.rootNode : null;
  if (!rootNode) {
    return NextResponse.json({ ok: false, message: "Top officer box is required." }, { status: 400 });
  }

  const supportingDocIds = Array.isArray(body.supportingDocIds)
    ? body.supportingDocIds.map((value) => String(value))
    : [];
  const submitNow = body.submitNow === true;
  const isUsg = account.accountKind !== "lsg";
  const { startsOn, endsOn } = parseAcademicYear(academicYear);

  const document = {
    committees: [{ key: "root", name: title, isUnit: true, positions: [{ key: "root", title: "Officer", holder: {} }] }],
    rootNode,
    supportingDocIds,
    title,
    academicYear,
    summary,
  };

  try {
    const saved = await callRpc<RpcResult & { structureId?: string }>("save_structure_draft", {
      p_session_token: token,
      p_unit_id: account.unitId,
      p_template_key: null,
      p_term_label: title,
      p_starts_on: startsOn,
      p_ends_on: endsOn,
      p_document: document,
      p_note: summary,
    });

    if (!saved.ok || !saved.structureId) {
      return NextResponse.json({ ok: false, message: messageFor(saved.reason) }, { status: 400 });
    }

    // USG: auto-approve; LSG: submit for USG review (same flow as submissions page)
    const isLsg = account.accountKind === "lsg";
    const shouldSubmit = submitNow || isUsg || isLsg;

    if (shouldSubmit) {
      const submitted = await callRpc<RpcResult>("submit_structure", {
        p_session_token: token,
        p_structure_id: saved.structureId,
        p_note: summary,
      });
      if (!submitted.ok) {
        return NextResponse.json({ ok: false, message: messageFor(submitted.reason) }, { status: 400 });
      }
    }

    const queue = await callRpc<RpcResult & Json>("list_structure_queue", {
      p_session_token: token,
    });
    const entry = combineQueue(queue).find((item) => text(item.id) === saved.structureId);
    const structure = entry ? mapStructure(entry) : null;

    return NextResponse.json({ structure }, { status: 201 });
  } catch (error) {
    console.error("[structures:create]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
