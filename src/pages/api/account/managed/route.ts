import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";

type ManagedAccount = {
  id: string;
  email: string;
  displayName: string | null;
  accountKind: string;
  isUnitAccount: boolean;
  status: string;
  statusLabel: string;
  unitName: string | null;
  deactivatedAt: string | null;
  createdAt: string;
};

type ManagedResult = RpcResult & { accounts?: ManagedAccount[] };

/** The USG owner's list of accounts under the umbrella. */
export async function GET() {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  try {
    const res = await callRpc<ManagedResult>("list_managed_accounts", {
      p_session_token: token,
    });

    if (!res.ok) {
      return NextResponse.json(
        { ok: false, message: messageFor(res.reason) },
        { status: res.reason === "unauthenticated" ? 401 : 403 },
      );
    }

    return NextResponse.json({ ok: true, accounts: res.accounts ?? [] });
  } catch (error) {
    console.error("[account:managed]", error);
    return NextResponse.json(
      { ok: false, message: "We could not load the accounts under you." },
      { status: 500 },
    );
  }
}
