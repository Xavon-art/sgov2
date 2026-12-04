import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { currentAccount, readSessionToken } from "@/lib/auth/session";
import { messageFor } from "@/lib/auth/messages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ProfileResult = RpcResult & {
  displayName?: string;
  fullName?: string;
  campusDepartment?: string;
  program?: string;
  position?: string;
  email?: string;
  avatarPath?: string | null;
  profilePicture?: string | null;
  themeColor?: string | null;
  themeMode?: string | null;
  canChangeCredentials?: boolean;
};

type PatchBody = {
  displayName?: string;
  fullName?: string;
  campusDepartment?: string;
  program?: string;
  position?: string;
  email?: string;
  currentPassword?: string;
  profilePicture?: string;
  themeColor?: string;
  themeMode?: string;
};

function fail(reason: string, status = 400) {
  return NextResponse.json({ ok: false, message: messageFor(reason) }, { status });
}

export async function GET() {
  const token = await readSessionToken();
  if (!token) return fail("unauthenticated", 401);

  try {
    const profile = await callRpc<ProfileResult>("get_my_profile", { p_session_token: token });
    if (!profile.ok) return fail(profile.reason ?? "retry");
    const account = await currentAccount();
    return NextResponse.json({
      ok: true,
      profile: {
        displayName: profile.displayName ?? "",
        fullName: profile.fullName ?? "",
        campusDepartment: profile.campusDepartment ?? "",
        program: profile.program ?? "",
        position: profile.position ?? "",
        email: profile.email ?? account?.email ?? "",
        avatarPath: profile.avatarPath ?? null,
        profilePicture: profile.profilePicture ?? null,
        themeColor: profile.themeColor ?? "#16324f",
        themeMode: profile.themeMode ?? "light",
        canChangeCredentials: Boolean(profile.canChangeCredentials),
      },
      roleSide: account?.isUnitAccount ? "lsg" : "usg",
      governanceModel: account?.governanceModel ?? "",
    });
  } catch (error) {
    console.error("[profile:get]", error);
    return fail("retry", 503);
  }
}

export async function PATCH(request: Request) {
  const token = await readSessionToken();
  if (!token) return fail("unauthenticated", 401);

  let body: PatchBody;
  try {
    body = (await request.json()) as PatchBody;
  } catch {
    return fail("invalid_request");
  }

  try {
    const profile = await callRpc<ProfileResult>("get_my_profile", { p_session_token: token });
    if (!profile.ok) return fail(profile.reason ?? "retry");

    // Handle profile picture path (already handled by set_my_avatar, but we also allow direct path update)
    if (body.profilePicture !== undefined) {
      // Validate it's a path starting with avatars/userId/
      const path = body.profilePicture as string;
      if (!path.startsWith("avatars/")) return fail("invalid_request");
    }

    if (body.displayName !== undefined) {
      const res = await callRpc<RpcResult>("update_my_profile", {
        p_session_token: token,
        p_display_name: body.displayName.trim(),
      });
      if (!res.ok) return fail(res.reason ?? "invalid_name");
    }

    const officerKeys = ["fullName", "campusDepartment", "program", "position"] as const;
    if (officerKeys.some((key) => body[key] !== undefined)) {
      const res = await callRpc<RpcResult>("update_officer_profile", {
        p_session_token: token,
        p_full_name: body.fullName ?? profile.fullName ?? "",
        p_campus_department: body.campusDepartment ?? profile.campusDepartment ?? "",
        p_program: body.program ?? profile.program ?? "",
        p_position: body.position ?? profile.position ?? "",
      });
      if (!res.ok) return fail(res.reason ?? "invalid_officer_field");
    }

    if (body.email !== undefined) {
      if (!profile.canChangeCredentials) return fail("forbidden", 403);
      if (!body.currentPassword) return fail("wrong_password");
      const res = await callRpc<RpcResult>("change_my_email", {
        p_session_token: token,
        p_new_email: body.email.trim(),
        p_password: body.currentPassword,
      });
      if (!res.ok) return fail(res.reason ?? "invalid_email");
    }

    // Handle theme appearance settings
    if (body.themeColor !== undefined || body.themeMode !== undefined) {
      const themeColor = body.themeColor ?? profile.themeColor;
      const themeMode = body.themeMode ?? profile.themeMode;
      const res = await callRpc<RpcResult>("set_user_appearance", {
        p_session_token: token,
        p_theme_color: themeColor,
        p_theme_mode: themeMode,
      });
      if (!res.ok) return fail(res.reason ?? "retry");
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[profile:patch]", error);
    return fail("retry", 503);
  }
}