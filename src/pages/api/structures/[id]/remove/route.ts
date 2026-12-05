import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { currentAccount, readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Cloudflare-native structure deletion.
 *
 * The legacy `/api/structures/:id` DELETE handler lives in the Express compat
 * layer that Cloudflare Pages proxies to Netlify. This dedicated path lets the
 * portal delete a structure directly on Cloudflare through the DB RPC, which
 * enforces the same permission rules:
 *   * USG-side accounts may delete any structure in the organization.
 *   * A council may delete its own structure in any status.
 *   * Anyone else may delete only draft/returned rows.
 */
export async function DELETE(_request: Request, ctx: { params: Promise<{ id: string }> }) {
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
    const res = await callRpc<RpcResult>("delete_gov_structure", {
      p_session_token: token,
      p_structure_id: id,
    });

    if (!res.ok) {
      const status =
        res.reason === "unauthenticated"
          ? 401
          : res.reason === "not_found"
            ? 404
            : res.reason === "forbidden"
              ? 403
              : 400;
      const message =
        res.reason === "not_found"
          ? "Structure not found."
          : res.reason === "forbidden"
            ? "You are not allowed to delete this structure."
            : res.reason === "unauthenticated"
              ? "Sign in to continue."
              : "Unable to delete structure.";
      return NextResponse.json({ ok: false, message }, { status });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[structures:remove]", error);
    return NextResponse.json(
      { ok: false, message: "Unable to delete structure. Please try again." },
      { status: 503 },
    );
  }
}
