import { NextResponse } from "next/server";
import { z } from "zod";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({
  completed: z.record(z.string(), z.string()).default({}),
  dismissed: z.record(z.string(), z.string()).default({}),
  sidebarCollapsed: z.boolean().optional(),
});

const ENTRY_KEY = /^[a-z0-9][a-z0-9-]{0,79}$/;

type ProgressPayload = RpcResult & {
  completed?: unknown;
  dismissed?: unknown;
  sidebarCollapsed?: unknown;
};

function recordOf(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const output: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (ENTRY_KEY.test(key) && typeof item === "string") output[key] = item;
  }
  return output;
}

function validRecord(value: Record<string, string>): boolean {
  const entries = Object.entries(value);
  return (
    entries.length <= 200 &&
    entries.every(
      ([key, item]) => ENTRY_KEY.test(key) && item.length > 0 && item.length <= 40,
    )
  );
}

/** Load the signed-in account's tour progress. Guests get an empty local state. */
export async function GET() {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({
      ok: true,
      guest: true,
      completed: {},
      dismissed: {},
      sidebarCollapsed: false,
    });
  }

  try {
    const res = await callRpc<ProgressPayload>("get_tour_progress", {
      p_session_token: token,
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    }
    return NextResponse.json({
      ok: true,
      completed: recordOf(res.completed),
      dismissed: recordOf(res.dismissed),
      sidebarCollapsed: res.sidebarCollapsed === true,
    });
  } catch (error) {
    console.error("[tour:progress:get]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

/** Persist completed step IDs and dismissed state for the signed-in account. */
export async function POST(request: Request) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: true, guest: true });
  }

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  const completed = recordOf(parsed.data.completed);
  const dismissed = recordOf(parsed.data.dismissed);
  if (!validRecord(completed) || !validRecord(dismissed)) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }

  try {
    const res = await callRpc<RpcResult>("save_tour_progress", {
      p_session_token: token,
      p_completed: completed,
      p_dismissed: dismissed,
      p_sidebar_collapsed: parsed.data.sidebarCollapsed ?? false,
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tour:progress:save]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
