import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const [summary, rows] = await Promise.all([
      callRpc<RpcResult & Record<string, unknown>>("survey_results", { p_session_token: token, p_survey_id: id }),
      callRpc<RpcResult & { responses?: unknown[] }>("list_survey_responses", { p_session_token: token, p_survey_id: id }),
    ]);
    if (!summary.ok) return NextResponse.json({ ok: false, message: messageFor(summary.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      totalResponses: summary.totalResponses ?? 0,
      questions: summary.questions ?? [],
      responses: rows.ok ? rows.responses ?? [] : [],
    });
  } catch (error) {
    console.error("[surveys:results]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
