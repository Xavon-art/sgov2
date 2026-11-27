import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";

export const runtime = "nodejs";

/** Lets the invite page show the destination organization before setup. */
export async function GET(request: Request) {
  const token = new URL(request.url).searchParams.get("token");
  if (!token) {
    return NextResponse.json({ ok: false, message: "This link is no longer valid." }, { status: 400 });
  }

  try {
    const probe = await callRpc<RpcResult>("accept_invite_probe", { p_token: token });
    if (!probe.ok) {
      return NextResponse.json({
        ok: false,
        reason: probe.reason,
        message: messageFor(probe.reason),
      });
    }
    const { ok: _probeOk, ...details } = probe;
    return NextResponse.json({ ok: true, ...details });
  } catch (error) {
    console.error("[invites:probe]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
