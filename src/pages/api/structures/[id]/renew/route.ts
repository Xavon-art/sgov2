import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { currentAccount, readSessionToken } from "@/lib/auth/session";
import { messageFor } from "@/lib/auth/messages";
import { findStructureEntry, listStructureEntries, mapGovernmentStructure } from "@/lib/structures";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const account = await currentAccount();
  if (!account) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  const { id } = await ctx.params;

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    // Renewal may omit a body.
  }

  try {
    const entry = await findStructureEntry(await listStructureEntries(token), id);
    if (!entry) {
      return NextResponse.json({ ok: false, message: "Government structure not found." }, { status: 404 });
    }

    const unitId = String(entry.unitId);
    const termLabel = typeof body.termLabel === "string" && body.termLabel.trim()
      ? body.termLabel.trim()
      : String(entry.termLabel || entry.unitName || "Renewal");
    const startsOn = typeof body.startsOn === "string" && body.startsOn.trim()
      ? body.startsOn.trim()
      : String(entry.endsOn || "").slice(0, 10);
    const endsOn = typeof body.endsOn === "string" && body.endsOn.trim()
      ? body.endsOn.trim()
      : "";

    if (!startsOn || !endsOn || endsOn <= startsOn) {
      return NextResponse.json({ ok: false, message: "Invalid renewal dates." }, { status: 400 });
    }

    const renewed = await callRpc<RpcResult & { structureId?: string }>("request_structure_renewal", {
      p_session_token: token,
      p_unit_id: unitId,
      p_term_label: termLabel,
      p_starts_on: startsOn,
      p_ends_on: endsOn,
    });
    if (!renewed.ok || !renewed.structureId) {
      return NextResponse.json({ ok: false, message: messageFor(renewed.reason) }, { status: 400 });
    }

    const newEntry = await findStructureEntry(await listStructureEntries(token), renewed.structureId);
    if (!newEntry) {
      return NextResponse.json({ ok: false, message: "Government structure not found." }, { status: 404 });
    }

    return NextResponse.json({ structure: mapGovernmentStructure(newEntry) });
  } catch (error) {
    console.error("[structures:renew]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
