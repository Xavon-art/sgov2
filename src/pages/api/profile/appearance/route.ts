import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { readSessionToken } from "@/lib/auth/session";
import { messageFor } from "@/lib/auth/messages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fail(reason: string, status = 400) {
  return NextResponse.json({ ok: false, message: messageFor(reason), reason }, { status });
}

function normalizeHex(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(v) ? v : null;
}

function normalizeMode(value: unknown): "light" | "dark" | "system" | null {
  return value === "light" || value === "dark" || value === "system" ? value : null;
}

export async function GET() {
  const token = await readSessionToken();
  if (!token) return fail("unauthenticated", 401);

  try {
    const profile = await callRpc<
      RpcResult & {
        themeColor?: string;
        themeMode?: string;
        theme_color?: string;
        theme_mode?: string;
      }
    >("get_my_profile", { p_session_token: token });
    if (!profile.ok) return fail(profile.reason ?? "retry");

    const themeColor = normalizeHex(profile.themeColor ?? profile.theme_color) ?? "#16324f";
    const themeMode = normalizeMode(profile.themeMode ?? profile.theme_mode) ?? "light";

    return NextResponse.json({
      ok: true,
      themeColor,
      themeMode,
      // backward-compatible keys
      theme_color: themeColor,
      theme_mode: themeMode,
    });
  } catch (error) {
    console.error("[profile:appearance:get]", error);
    return fail("retry", 503);
  }
}

export async function POST(request: Request) {
  const token = await readSessionToken();
  if (!token) return fail("unauthenticated", 401);

  let body: { theme_color?: string; theme_mode?: string; themeColor?: string; themeMode?: string };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return fail("invalid_request");
  }

  const themeColor = normalizeHex(body.theme_color ?? body.themeColor);
  const themeMode = normalizeMode(body.theme_mode ?? body.themeMode);
  if (!themeColor) return fail("invalid_theme_color");
  if (!themeMode) return fail("invalid_theme_mode");

  try {
    const res = await callRpc<RpcResult & { themeColor?: string; themeMode?: string }>("set_user_appearance", {
      p_session_token: token,
      p_theme_color: themeColor,
      p_theme_mode: themeMode,
    });
    if (!res.ok) return fail(res.reason ?? "retry");

    return NextResponse.json({ ok: true, themeColor, themeMode });
  } catch (error) {
    console.error("[profile:appearance:post]", error);
    return fail("retry", 503);
  }
}
