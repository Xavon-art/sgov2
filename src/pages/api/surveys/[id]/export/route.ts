import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { readSessionToken } from "@/lib/auth/session";
import { buildXlsx } from "@/lib/surveys/xlsx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Question = { id: string; title: string; type: string; orderIndex?: number };
type ResponseRow = { respondentEmail?: string; submittedAt?: string; answers?: Record<string, unknown> };

function asText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map((v) => String(v)).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) return new Response("Sign in to continue.", { status: 401 });
  const { id } = await ctx.params;

  try {
    const [detail, rows] = await Promise.all([
      callRpc<RpcResult & { survey?: { title?: string }; questions?: Question[] }>("get_survey", {
        p_session_token: token,
        p_survey_id: id,
        p_access_email: null,
        p_access_proof: null,
      }),
      callRpc<RpcResult & { responses?: ResponseRow[] }>("list_survey_responses", {
        p_session_token: token,
        p_survey_id: id,
      }),
    ]);
    if (!detail.ok) return new Response("Survey not found.", { status: 404 });

    const questions = (detail.questions ?? []).slice().sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
    const responses = rows.ok ? rows.responses ?? [] : [];
    const header = ["#", "Respondent email", "Submitted at", ...questions.map((q) => q.title)];
    const body = responses.map((r, index) => [
      index + 1,
      r.respondentEmail ?? "",
      r.submittedAt ? new Date(r.submittedAt).toLocaleString("en-PH") : "",
      ...questions.map((q) => asText(r.answers?.[q.id])),
    ]);

    const buffer = await buildXlsx({
      name: "Responses",
      header,
      rows: body,
    });

    const safe = String(detail.survey?.title ?? "survey").replace(/[^A-Za-z0-9 _-]/g, "").trim() || "survey";
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${safe} responses.xlsx"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("[surveys:export]", error);
    return new Response("Could not build the spreadsheet.", { status: 503 });
  }
}
