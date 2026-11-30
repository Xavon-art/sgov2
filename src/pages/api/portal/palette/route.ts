import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { messageFor } from "@/lib/auth/messages";
import { readSessionToken } from "@/lib/auth/session";
import { isPalette } from "@/portal/theme";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PaletteResult = RpcResult & { palette?: string };

function fail(reason: string, status = 400) {
  return NextResponse.json({ ok: false, message: messageFor(reason) }, { status });
}

export async function GET() {
  const token = await readSessionToken();
  if (!token) return fail("unauthenticated", 401);
  try {
    const res = await callRpc<PaletteResult>("get_my_palette", { p_session_token: token });
    if (!res.ok) return fail(res.reason ?? "retry");
    return NextResponse.json({ ok: true, palette: isPalette(res.palette) ? res.palette : "navy" });
  } catch (error) {
    console.error("[palette:get]", error);
    return fail("retry", 503);
  }
}

export async function POST(request: Request) {
  const token = await readSessionToken();
  if (!token) return fail("unauthenticated", 401);
  let body: { palette?: unknown };
  try {
    body = (await request.json()) as { palette?: unknown };
  } catch {
    return fail("invalid_request");
  }
  if (!isPalette(body.palette)) return fail("invalid_request");
  try {
    const res = await callRpc<PaletteResult>("save_my_palette", {
      p_session_token: token,
      p_palette: body.palette,
    });
    if (!res.ok) return fail(res.reason ?? "retry");
    return NextResponse.json({ ok: true, palette: body.palette });
  } catch (error) {
    console.error("[palette:save]", error);
    return fail("retry", 503);
  }
}
