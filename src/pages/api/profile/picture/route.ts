import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { currentAccount, readSessionToken } from "@/lib/auth/session";
import { messageFor } from "@/lib/auth/messages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_SIZE = 10 * 1024 * 1024; // 10MB
const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/avif": "avif",
  "image/tiff": "tiff",
  "image/heic": "heic",
  "image/heif": "heif",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
};

function fail(reason: string, status = 400) {
  return NextResponse.json({ ok: false, message: messageFor(reason), reason }, { status });
}

function sanitizeName(name: string): string {
  return name.replace(/[\\/]/g, "-").replace(/[^a-zA-Z0-9._ -]/g, "").trim().slice(0, 120) || "avatar";
}

function detectImageMime(bytes: Buffer): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "image/png";
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp";
  if (bytes.length >= 6 && (bytes.toString("ascii", 0, 6) === "GIF87a" || bytes.toString("ascii", 0, 6) === "GIF89a")) return "image/gif";
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) return "image/bmp";
  if (bytes.length >= 4 && ((bytes[0]===0x49&&bytes[1]===0x49&&bytes[2]===0x2a&&bytes[3]===0x00)||(bytes[0]===0x4d&&bytes[1]===0x4d&&bytes[2]===0x00&&bytes[3]===0x2a))) return "image/tiff";
  if (bytes.length >= 4 && bytes[0]===0x00&&bytes[1]===0x00&&bytes[2]===0x01&&bytes[3]===0x00) return "image/x-icon";
  if (bytes.length >= 12 && bytes.toString("ascii", 4, 8) === "ftyp") {
    const brand = bytes.toString("ascii", 8, 12);
    if (["avif","avis","mif1","msf1"].includes(brand)) return "image/avif";
    if (["heic","heix","hevc","heif"].includes(brand)) return "image/heic";
  }
  return null;
}

export async function POST(request: Request) {
  const token = await readSessionToken();
  if (!token) return fail("unauthenticated", 401);

  try {
    const account = await currentAccount();
    if (!account) return fail("unauthenticated", 401);

    const form = await request.formData().catch(() => null);
    if (!form) return fail("invalid_request");

    const file = form.get("file");
    if (!(file instanceof File)) return fail("invalid_request");
    if (file.size < 1) return fail("invalid_request");
    if (file.size > MAX_SIZE) return fail("file_too_large");

    const bytes = Buffer.from(await file.arrayBuffer());
    if (bytes.length < 1 || bytes.length > MAX_SIZE) return fail("file_too_large");

    const detected = detectImageMime(bytes);
    if (!detected || !MIME_EXT[detected]) return fail("invalid_file_type");

    const safeName = sanitizeName(file.name || "avatar");
    const ext = MIME_EXT[detected];
    const storagePath = `avatars/${account.id}/${account.id}_${Date.now()}_${randomUUID().slice(0, 8)}.${ext}`;

    const claim = await callRpc<RpcResult>("claim_avatar_upload", {
      p_session_token: token,
      p_storage_path: storagePath,
      p_original_name: safeName,
      p_mime_type: detected,
      p_size_bytes: bytes.length,
    });
    if (!claim.ok) return fail(claim.reason ?? "invalid_request");

    const put = await callRpc<RpcResult & { complete?: boolean }>("write_document_chunk", {
      p_session_token: token,
      p_storage_path: storagePath,
      p_offset: 0,
      p_chunk: "\\x" + bytes.toString("hex"),
      p_total_bytes: bytes.length,
    });
    if (!put.ok) return fail(put.reason ?? "invalid_request");

    const res = await callRpc<RpcResult & { avatarPath?: string; profilePicture?: string }>("set_my_avatar", {
      p_session_token: token,
      p_storage_path: storagePath,
      p_mime_type: detected,
      p_size_bytes: bytes.length,
    });
    if (!res.ok) return fail(res.reason ?? "invalid_request");

    return NextResponse.json({
      ok: true,
      avatarPath: res.avatarPath ?? storagePath,
      profilePicture: res.profilePicture ?? res.avatarPath ?? storagePath,
    });
  } catch (error) {
    console.error("[profile-picture:post]", error);
    return fail("retry", 503);
  }
}
