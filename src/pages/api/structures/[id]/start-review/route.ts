import { NextResponse } from "next/server";
import { currentAccount, readSessionToken } from "@/lib/auth/session";
import { messageFor } from "@/lib/auth/messages";
import { findStructureEntry, listStructureEntries, mapGovernmentStructure } from "@/lib/structures";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const account = await currentAccount();
  if (!account) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }

  const { id } = await ctx.params;

  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    // Start review does not require a body.
  }

  try {
    const entry = await findStructureEntry(await listStructureEntries(token), id);
    if (!entry) {
      return NextResponse.json({ ok: false, message: "Government structure not found." }, { status: 404 });
    }

    // The local backend has no separate "start review" state. Keep the endpoint
    // so the ported page can call it without crashing, but do not claim a
    // transition was persisted.
    void body;
    void account;

    return NextResponse.json({ structure: mapGovernmentStructure(entry) });
  } catch (error) {
    console.error("[structures:start-review]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
