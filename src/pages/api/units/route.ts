import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { currentAccount, readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Unit = { id: string; name: string; unitType: string };

type UnitChartResponse = RpcResult & {
  units?: Unit[];
};

export async function GET() {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  const account = await currentAccount();
  if (!account) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  try {
    const res = await callRpc<UnitChartResponse>("unit_chart", {
      p_session_token: token,
    });

    if (!res || !res.ok) {
      return NextResponse.json(
        { ok: false, message: messageFor(res?.reason) },
        { status: 403 },
      );
    }

    const units = (res.units ?? [])
      .filter((unit) => unit && unit.unitType !== "usg")
      .map((unit) => ({ id: unit.id, name: unit.name, unitType: unit.unitType }));

    return NextResponse.json({ units });
  } catch (error) {
    console.error("[units:list]", error);
    return NextResponse.json(
      { ok: false, message: messageFor("retry") },
      { status: 503 },
    );
  }
}
