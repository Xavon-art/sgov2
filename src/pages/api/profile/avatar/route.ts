import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { currentAccount, readSessionToken } from "@/lib/auth/session";
import { messageFor } from "@/lib/auth/messages";
import { UPLOAD_CHUNK_BYTES } from "@/lib/documents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AVATAR_MAX_BYTES = 10 * 1024 * 1024; // 10MB
const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/bmp": "bmp",
  "image/avif": "avif",
  "image/tiff": "tiff",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
  "image/heic": "heic",
  "image/heif": "heif",
};

function fail(reason: string, status = 400) {
  return NextResponse.json({ ok: false, message: messageFor(reason), reason }, { status });
}

function readCount(value: string | null): number | null {
  if (value === null || !/^\d+$/.test(value)) return null;
  return Number(value);
}

function toBuffer(raw: unknown): Buffer {
  if (Buffer.isBuffer(raw)) return Buffer.from(raw);
  if (raw instanceof Uint8Array) return Buffer.from(raw);
  if (Array.isArray(raw)) return Buffer.from(raw as number[]);
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    // pg bytea JSON form: {type:"Buffer", data:[...]}
    if (obj.type === "Buffer" && Array.isArray(obj.data)) return Buffer.from(obj.data as number[]);
    // some drivers nest as {data: ...}
    if ("data" in obj && obj.data !== undefined && obj.data !== null) return toBuffer(obj.data);
  }
  if (typeof raw === "string") {
    const text = raw.startsWith("\\x") ? raw.slice(2) : raw;
    if (/^[0-9a-fA-F]+$/.test(text) && text.length % 2 === 0) return Buffer.from(text, "hex");
    return Buffer.from(text, "base64");
  }
  throw new Error("unsupported_avatar_bytes");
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
  if (bytes.length >= 12 && bytes.toString("ascii", 4, 8) === "ftyp") {
    const brand = bytes.toString("ascii", 8, 12);
    if (["avif", "avis", "heic", "heix", "hevc", "mif1", "msf1"].includes(brand)) {
      return brand.startsWith("hei") || brand === "hevc" ? "image/heic" : "image/avif";
    }
  }
  if (bytes.length >= 4 && ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) || (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a))) return "image/tiff";
  if (bytes.length >= 4 && bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 && bytes[3] === 0x00) return "image/x-icon";
  return null;
}

function isAllowedImageMime(mime: string): boolean {
  return mime.startsWith("image/") && !!MIME_EXT[mime];
}

export { detectImageMime, MIME_EXT, AVATAR_MAX_BYTES, sanitizeName };

export async function GET() {
  const token = await readSessionToken();
  if (!token) return fail("unauthenticated", 401);

  try {
    const profile = await callRpc<RpcResult & { avatarPath?: string | null; profilePicture?: string | null }>(
      "get_my_profile",
      { p_session_token: token },
    );
    if (!profile.ok) return fail(profile.reason ?? "retry");
    const avatarPath = profile.avatarPath ?? profile.profilePicture ?? null;
    if (!avatarPath) return fail("not_found", 404);

    const result = await callRpc<Buffer | string | { data?: Buffer | string } | null>("get_my_avatar_bytes", {
      p_session_token: token,
      p_storage_path: avatarPath,
    });

    if (!result) return fail("not_found", 404);
    let bytes: Buffer;
    try {
      bytes = toBuffer(result);
    } catch {
      return fail("not_found", 404);
    }
    if (!bytes || bytes.length === 0) return fail("not_found", 404);
    const detected = detectImageMime(bytes);
    const ext = avatarPath.split(".").pop() ?? "png";
    const mime = detected ?? (Object.entries(MIME_EXT).find(([, value]) => value === ext)?.[0] ?? "application/octet-stream");
    // Path is unique per upload (userId_timestamp_rand.ext), so immutable caching is safe.
    // Client busts cache on new uploads via ?v=<path>.
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type": mime,
        "Content-Length": String(bytes.length),
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  } catch (error) {
    console.error("[avatar:get]", error);
    return fail("retry", 503);
  }
}

type AvatarBody = {
  action?: string;
  fileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  storagePath?: string;
};

export async function POST(request: Request) {
  const token = await readSessionToken();
  if (!token) return fail("unauthenticated", 401);

  let body: AvatarBody;
  try {
    body = (await request.json()) as AvatarBody;
  } catch {
    return fail("invalid_request");
  }

  try {
    if (body.action === "claim") {
      const account = await currentAccount();
      if (!account) return fail("unauthenticated", 401);
      const mime = (body.mimeType ?? "").toLowerCase();
      const ext = MIME_EXT[mime];
      const size = Number(body.sizeBytes ?? 0);
      const name = sanitizeName(body.fileName ?? "");
      if (!ext || !name || !Number.isSafeInteger(size) || size < 1 || size > AVATAR_MAX_BYTES) {
        return fail(size > AVATAR_MAX_BYTES ? "file_too_large" : "invalid_file_type");
      }
      const storagePath = `avatars/${account.id}/${account.id}_${Date.now()}_${randomUUID().slice(0, 8)}.${ext}`;
      const res = await callRpc<RpcResult>("claim_avatar_upload", {
        p_session_token: token,
        p_storage_path: storagePath,
        p_original_name: name,
        p_mime_type: mime,
        p_size_bytes: size,
      });
      if (!res.ok) return fail(res.reason ?? "invalid_request");
      return NextResponse.json({ ok: true, storagePath, mimeType: mime, sizeBytes: size });
    }

    if (body.action === "commit") {
      const storagePath = (body.storagePath ?? "").trim();
      if (!storagePath.startsWith("avatars/")) return fail("invalid_request");
      const mime = typeof body.mimeType === "string" ? body.mimeType.toLowerCase() : "image/jpeg";
      const size = Number(body.sizeBytes ?? 1);
      if (!isAllowedImageMime(mime)) return fail("invalid_file_type");
      if (!Number.isSafeInteger(size) || size < 1 || size > AVATAR_MAX_BYTES) {
        return fail("file_too_large");
      }
      const res = await callRpc<RpcResult & { avatarPath?: string; profilePicture?: string }>("set_my_avatar", {
        p_session_token: token,
        p_storage_path: storagePath,
        p_mime_type: mime,
        p_size_bytes: size,
      });
      if (!res.ok) return fail(res.reason ?? "invalid_request");
      return NextResponse.json({
        ok: true,
        avatarPath: res.avatarPath ?? storagePath,
        profilePicture: res.profilePicture ?? res.avatarPath ?? storagePath,
      });
    }

    return fail("invalid_request");
  } catch (error) {
    console.error("[avatar:post]", error);
    return fail("retry", 503);
  }
}

export async function PUT(request: Request) {
  const token = await readSessionToken();
  if (!token) return fail("unauthenticated", 401);

  const storagePath = request.headers.get("x-smartgov-path") ?? "";
  const offset = readCount(request.headers.get("x-smartgov-offset"));
  const total = readCount(request.headers.get("x-smartgov-total"));
  if (!storagePath.startsWith("avatars/") || offset === null || total === null) {
    return fail("invalid_request");
  }
  if (total < 1 || total > AVATAR_MAX_BYTES) return fail("file_too_large");

  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length === 0 || bytes.length > UPLOAD_CHUNK_BYTES || offset + bytes.length > total) {
    return fail("invalid_request");
  }

  // Server-side MIME sniff on the first chunk.
  if (offset === 0) {
    const detected = detectImageMime(bytes);
    if (!detected || !MIME_EXT[detected]) {
      return fail("invalid_file_type");
    }
  }

  try {
    const res = await callRpc<RpcResult & { writtenBytes?: number; complete?: boolean }>(
      "write_document_chunk",
      {
        p_session_token: token,
        p_storage_path: storagePath,
        p_offset: offset,
        p_chunk: "\\x" + bytes.toString("hex"),
        p_total_bytes: total,
      },
    );
    if (!res.ok) return fail(res.reason ?? "invalid_request");
    return NextResponse.json({
      ok: true,
      writtenBytes: res.writtenBytes ?? offset + bytes.length,
      complete: res.complete === true,
    });
  } catch (error) {
    console.error("[avatar:put]", error);
    return fail("retry", 503);
  }
}

export async function DELETE() {
  const token = await readSessionToken();
  if (!token) return fail("unauthenticated", 401);
  try {
    const res = await callRpc<RpcResult>("clear_my_avatar", { p_session_token: token });
    if (!res.ok) return fail(res.reason ?? "retry");
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[avatar:delete]", error);
    return fail("retry", 503);
  }
}
