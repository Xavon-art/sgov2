import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  const url = new URL(request.url);
  const email = url.searchParams.get("email") ?? "";
  const proof = url.searchParams.get("proof") ?? "";
  const token = await readSessionToken();
  try {
    const res = await callRpc<RpcResult & Record<string, unknown>>("get_survey", {
      p_session_token: token,
      p_survey_id: id,
      p_access_email: email || null,
      p_access_proof: proof || null,
    });
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  } catch (error) {
    console.error("[public:survey:get]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

export async function POST(request: Request, ctx: Ctx) {
  const { id } = await ctx.params;
  let body: { action?: string; email?: string; code?: string; proof?: string; answers?: Record<string, unknown> } = {};
  try { body = await request.json(); } catch { body = {}; }
  const token = await readSessionToken();

  try {
    if (body.action === "otp") {
      const res = await callRpc<RpcResult & Record<string, unknown>>("create_survey_otp", {
        p_survey_id: id,
        p_email: (body.email ?? "").trim().toLowerCase(),
      });
      return NextResponse.json(res, { status: res.ok ? 200 : 400 });
    }

    if (body.action === "verify") {
      const res = await callRpc<RpcResult & Record<string, unknown>>("verify_survey_otp", {
        p_survey_id: id,
        p_email: (body.email ?? "").trim().toLowerCase(),
        p_code: (body.code ?? "").trim(),
      });
      return NextResponse.json(res, { status: res.ok ? 200 : 400 });
    }

    const res = await callRpc<RpcResult & Record<string, unknown>>("submit_survey_response", {
      p_session_token: token,
      p_survey_id: id,
      p_access_email: (body.email ?? "").trim().toLowerCase() || null,
      p_answers: body.answers ?? {},
      p_access_proof: body.proof || null,
    });
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  } catch (error) {
    console.error("[public:survey:post]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
