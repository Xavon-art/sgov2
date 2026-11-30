import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Entry = {
  id: string;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  detail?: Record<string, unknown> | null;
  createdAt: string;
  actorId?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  actorScope?: string | null;
};

function summarize(detail: Record<string, unknown> | null | undefined): string {
  if (!detail || typeof detail !== "object") return "";
  const parts: string[] = [];
  for (const [key, value] of Object.entries(detail)) {
    if (value === null || value === undefined || value === "") continue;
    if (typeof value === "object") continue;
    const label = key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
    parts.push(`${label}: ${String(value)}`);
  }
  return parts.join(" · ");
}

/** Reads the organization's append-only audit ledger. USG only. */
export async function GET(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  const url = new URL(request.url);
  const limit = Number(url.searchParams.get("limit") ?? 200);

  try {
    const res = await callRpc<RpcResult & { entries?: Entry[] }>("list_audit_log", {
      p_session_token: token,
      p_limit: Number.isFinite(limit) ? Math.min(Math.max(limit, 1), 500) : 200,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });

    const auditLog = (res.entries ?? []).map((entry) => {
      const scope = (entry.actorScope ?? "").toLowerCase();
      const actorRole = !scope || scope === "owner" || scope === "usg" || scope === "central"
        ? "usg_president"
        : "lsg_president";
      const actorLabel = !scope || scope === "central" ? "Central" : scope === "owner" || scope === "usg" ? "USG" : "LSG";
      return {
        id: entry.id,
        actorId: entry.actorId ?? "",
        actorName: entry.actorName ?? entry.actorEmail ?? (actorLabel === "Central" ? "Central system" : "Unknown"),
        actorRole,
        actorLabel,
        action: entry.action,
        entityType: entry.targetType ?? "unknown",
        entityId: entry.targetId ?? "",
        summary: summarize(entry.detail),
        createdAt: entry.createdAt,
      };
    });

    return NextResponse.json({ ok: true, auditLog });
  } catch (error) {
    console.error("[audit:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
