import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";

export const runtime = "nodejs";

type ReactivateResult = RpcResult & {
  organizationName?: string;
  reactivatedAt?: string;
};

/**
 * Target of the "Reactivate account" button in the undo letter. The token is
 * the credential, so no session is required: a locked dashboard cannot sign
 * anyone in, and the link has to work from the mailbox.
 */
export async function POST(req: Request) {
  let body: { token?: string };
  try {
    body = ((await req.json()) ?? {}) as { token?: string };
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }

  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!token) {
    return NextResponse.json(
      { ok: false, message: messageFor("invalid_token") },
      { status: 400 },
    );
  }

  try {
    const result = await callRpc<ReactivateResult>("reactivate_self_deletion", {
      p_token: token,
    });

    if (!result.ok) {
      return NextResponse.json(
        { ok: false, reason: result.reason, message: messageFor(result.reason) },
        { status: 400 },
      );
    }

    return NextResponse.json({
      ok: true,
      organizationName: result.organizationName ?? "your organization",
      reactivatedAt: result.reactivatedAt ?? new Date().toISOString(),
    });
  } catch (error) {
    console.error("[account:reactivate]", error);
    return NextResponse.json(
      { ok: false, message: "We could not reactivate the account." },
      { status: 500 },
    );
  }
}
