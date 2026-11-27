import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { currentAccount, readSessionToken } from "@/lib/auth/session";
import { messageFor } from "@/lib/auth/messages";
import { findStructureEntry, listStructureEntries, mapGovernmentStructure, parseAcademicYear } from "@/lib/structures";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const account = await currentAccount();
  if (!account) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  const { id } = await ctx.params;

  try {
    const entry = await findStructureEntry(await listStructureEntries(token), id);
    if (!entry) {
      return NextResponse.json({ ok: false, message: "Government structure not found." }, { status: 404 });
    }

    return NextResponse.json({ structure: mapGovernmentStructure(entry), documents: [] });
  } catch (error) {
    console.error("[structures:get]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const account = await currentAccount();
  if (!account) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  const { id } = await ctx.params;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request body." }, { status: 400 });
  }

  try {
    const entries = await listStructureEntries(token);
    const entry = findStructureEntry(entries, id);
    if (!entry) {
      return NextResponse.json({ ok: false, message: "Government structure not found." }, { status: 404 });
    }

    const isUsg = account.accountKind !== "lsg";
    const unitId = String(entry.unitId);
    if (account.accountKind === "lsg" && account.unitId && account.unitId !== unitId) {
      return NextResponse.json({ ok: false, message: "Forbidden: cannot edit another council's structure." }, { status: 403 });
    }

    const existingDocument = entry.document && typeof entry.document === "object" && !Array.isArray(entry.document)
      ? (entry.document as Record<string, unknown>)
      : {};

    const title = typeof body.title === "string" && body.title.trim()
      ? body.title.trim()
      : String(existingDocument.title ?? entry.termLabel ?? `${entry.unitName || "Council"} Government Structure`);

    const academicYear = typeof body.academicYear === "string" && body.academicYear.trim()
      ? body.academicYear.trim()
      : String(existingDocument.academicYear ?? `${String(entry.startsOn).slice(0, 4)}-${String(entry.endsOn).slice(0, 4)}`);

    const summary = typeof body.summary === "string"
      ? body.summary.trim()
      : String(entry.note ?? "");

    const rootNode = body.rootNode && typeof body.rootNode === "object"
      ? body.rootNode
      : existingDocument.rootNode;

    const supportingDocIds = Array.isArray(body.supportingDocIds)
      ? body.supportingDocIds.map((value) => String(value))
      : Array.isArray(existingDocument.supportingDocIds)
        ? existingDocument.supportingDocIds.map((value) => String(value))
        : [];

    const note = typeof body.updateNote === "string" && body.updateNote.trim()
      ? body.updateNote.trim()
      : summary;

    const startsOn = body.academicYear
      ? parseAcademicYear(academicYear).startsOn
      : String(entry.startsOn);
    const endsOn = body.academicYear
      ? parseAcademicYear(academicYear).endsOn
      : String(entry.endsOn);

    const document = {
      committees: [{ key: "root", name: title, isUnit: true, positions: [{ key: "root", title: "Officer", holder: {} }] }],
      rootNode,
      supportingDocIds,
      title,
      academicYear,
      summary,
      checklist: Array.isArray(body.checklist) ? body.checklist : existingDocument.checklist,
      timeline: Array.isArray(body.timeline) ? body.timeline : existingDocument.timeline,
    };

    const saved = await callRpc<RpcResult & { structureId?: string }>("save_structure_draft", {
      p_session_token: token,
      p_unit_id: unitId,
      p_template_key: typeof entry.templateKey === "string" ? entry.templateKey : null,
      p_term_label: title,
      p_starts_on: startsOn,
      p_ends_on: endsOn,
      p_document: document,
      p_note: note,
    });

    if (!saved.ok || !saved.structureId) {
      return NextResponse.json({ ok: false, message: messageFor(saved.reason) }, { status: 400 });
    }

    const submitUpdate = body.submitUpdate === true;
    if (isUsg || submitUpdate) {
      const submitted = await callRpc<RpcResult>("submit_structure", {
        p_session_token: token,
        p_structure_id: saved.structureId,
        p_note: note,
      });
      if (!submitted.ok) {
        return NextResponse.json({ ok: false, message: messageFor(submitted.reason) }, { status: 400 });
      }
    }

    const updatedEntry = await findStructureEntry(await listStructureEntries(token), saved.structureId);
    if (!updatedEntry) {
      return NextResponse.json({ ok: false, message: "Government structure not found." }, { status: 404 });
    }

    return NextResponse.json({ structure: mapGovernmentStructure(updatedEntry) });
  } catch (error) {
    console.error("[structures:update]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function DELETE(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const { id } = await ctx.params;
  return NextResponse.json(
    { ok: false, message: `Deleting drafts is not supported by the current backend (${id}).` },
    { status: 405 },
  );
}
