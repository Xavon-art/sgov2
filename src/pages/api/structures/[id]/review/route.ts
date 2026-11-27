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
    // Review decisions may omit a body.
  }

  try {
    const decision = typeof body.decision === "string" ? body.decision : "";
    const rpcDecision =
      decision === "Approved" ? "approved" :
      decision === "Revision Requested" ? "returned" :
      decision === "Rejected" ? "rejected" :
      null;

    if (!rpcDecision) {
      return NextResponse.json({ ok: false, message: "Invalid review decision." }, { status: 400 });
    }

    const reviewed = await callRpc<RpcResult>("review_structure", {
      p_session_token: token,
      p_structure_id: id,
      p_decision: rpcDecision,
      p_remark: typeof body.comment === "string" ? body.comment : "",
    });
    if (!reviewed.ok) {
      return NextResponse.json({ ok: false, message: messageFor(reviewed.reason) }, { status: 400 });
    }

    const entry = await findStructureEntry(await listStructureEntries(token), id);
    if (!entry) {
      return NextResponse.json({ ok: false, message: "Government structure not found." }, { status: 404 });
    }

    return NextResponse.json({ structure: mapGovernmentStructure(entry) });
  } catch (error) {
    console.error("[structures:review]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
