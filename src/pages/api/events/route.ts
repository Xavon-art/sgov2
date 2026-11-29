import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type EventList = RpcResult & { events?: unknown[] };

type CreateBody = {
  title?: string;
  description?: string;
  eventDate?: string;
  eventTime?: string | null;
  timezone?: string | null;
  venue?: string | null;
  scope?: string;
  unitIds?: string[];
  unitTypes?: string[];
  files?: unknown[];
  linkRequest?: string | null;
  claimNote?: string | null;
};

/** Lists the events this account may see. Scope is resolved in the database. */
export async function GET() {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  try {
    const res = await callRpc<EventList>("list_events", { p_session_token: token });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, events: res.events ?? [] });
  } catch (error) {
    console.error("[events:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

/**
 * Creates an event. A USG post is honoured immediately; an LSG post waits for
 * the USG decision, which is enforced by `create_event_v2` itself.
 */
export async function POST(request: Request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });

  let body: CreateBody = {};
  try {
    body = (await request.json()) as CreateBody;
  } catch {
    body = {};
  }

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (title.length < 3) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_title") }, { status: 400 });
  }
  if (!body.eventDate) {
    return NextResponse.json({ ok: false, message: "Pick a date for the event." }, { status: 400 });
  }

  try {
    const res = await callRpc<RpcResult & { id?: string }>("create_event_v2", {
      p_session_token: token,
      p_title: title,
      p_description: typeof body.description === "string" ? body.description.trim() : "",
      p_event_date: body.eventDate,
      p_event_time: body.eventTime || null,
      p_timezone: body.timezone || "Asia/Manila",
      p_venue: typeof body.venue === "string" ? body.venue.trim() : "",
      p_scope: body.scope || "university",
      p_unit_ids: Array.isArray(body.unitIds) ? body.unitIds.filter(Boolean) : [],
      p_unit_types: Array.isArray(body.unitTypes) ? body.unitTypes.filter(Boolean) : [],
      p_files: Array.isArray(body.files) ? body.files : [],
      p_link_request: body.linkRequest || null,
      p_claim_note: body.claimNote || null,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, id: res.id });
  } catch (error) {
    console.error("[events:create]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
