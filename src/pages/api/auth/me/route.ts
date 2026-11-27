import { NextResponse } from "next/server";
import { currentAccount } from "@/lib/auth/session";

export const runtime = "nodejs";

export async function GET() {
  const account = await currentAccount();
  if (!account) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  return NextResponse.json({ ok: true, account });
}
