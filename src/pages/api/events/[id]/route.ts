import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

type UpdateBody = {
  title?: string;
  description?: string;
  eventDate?: string;
  eventTime?: string | null;
  timezone?: string | null;
  venue?: string | null;
};

/** Edits the event's own fields. Ownership is enforced in `update_event`. */
export async function PATCH(request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;

  let body: UpdateBody = {};
  try {
    body = (await request.json()) as UpdateBody;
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
    const res = await callRpc<RpcResult>("update_event", {
      p_session_token: token,
      p_event_id: id,
      p_title: title,
      p_description: typeof body.description === "string" ? body.description.trim() : "",
      p_event_date: body.eventDate,
      p_event_time: body.eventTime || null,
      p_timezone: body.timezone || "Asia/Manila",
      p_venue: typeof body.venue === "string" ? body.venue.trim() : "",
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[events:update]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

/** Deletes an event. Allowed for its creator and for the USG office. */
export async function DELETE(_request: Request, ctx: Ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const res = await callRpc<RpcResult>("delete_event", {
      p_session_token: token,
      p_event_id: id,
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[events:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
