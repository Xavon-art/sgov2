import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { callRpc, type RpcResult } from "@/lib/auth/rpc";
import { currentAccount, readSessionToken } from "@/lib/auth/session";
import { messageFor } from "@/lib/auth/messages";
import { UPLOAD_CHUNK_BYTES } from "@/lib/documents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AVATAR_MAX_BYTES = 25 * 1024 * 1024;
const MIME_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

function fail(reason: string, status = 400) {
  return NextResponse.json({ ok: false, message: messageFor(reason) }, { status });
}

function readCount(value: string | null): number | null {
  if (value === null || !/^\d+$/.test(value)) return null;
  return Number(value);
}

function toBuffer(raw: Buffer | string): Buffer {
  if (Buffer.isBuffer(raw)) return raw;
  const text = raw.startsWith("\\x") ? raw.slice(2) : raw;
  return Buffer.from(text, "hex");
}

export async function GET() {
  const token = await readSessionToken();
  if (!token) return fail("unauthenticated", 401);

  try {
    const profile = await callRpc<RpcResult & { avatarPath?: string | null }>("get_my_profile", {
      p_session_token: token,
    });
    if (!profile.ok) return fail(profile.reason ?? "retry");
    if (!profile.avatarPath) return fail("not_found", 404);

    const result = await callRpc<{ data?: Buffer | string }>("get_my_avatar_bytes", {
      p_session_token: token,
      p_storage_path: profile.avatarPath,
    });
    if (!result?.data) return fail("not_found", 404);
    const ext = profile.avatarPath.split(".").pop() ?? "png";
    const mime = Object.entries(MIME_EXT).find(([, value]) => value === ext)?.[0] ?? "image/png";
    return new NextResponse(new Uint8Array(toBuffer(result.data)), {
      headers: { "Content-Type": mime, "Cache-Control": "private, max-age=300" },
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
      const mime = body.mimeType ?? "";
      const ext = MIME_EXT[mime];
      const size = Number(body.sizeBytes ?? 0);
      const name = (body.fileName ?? "").replace(/[\\/]/g, "-").trim();
      if (!ext || !name || !Number.isSafeInteger(size) || size < 1 || size > AVATAR_MAX_BYTES) {
        return fail(size > AVATAR_MAX_BYTES ? "file_too_large" : "invalid_file_type");
      }
      const storagePath = `avatars/${account.id}/${randomUUID()}.${ext}`;
      const res = await callRpc<RpcResult>("claim_avatar_upload", {
        p_session_token: token,
        p_storage_path: storagePath,
        p_original_name: name,
        p_mime_type: mime,
        p_size_bytes: size,
      });
      if (!res.ok) return fail(res.reason ?? "invalid_request");
      return NextResponse.json({ ok: true, storagePath });
    }

    if (body.action === "commit") {
      const storagePath = body.storagePath ?? "";
      if (!storagePath.startsWith("avatars/")) return fail("invalid_request");
      const res = await callRpc<RpcResult>("set_my_avatar", {
        p_session_token: token,
        p_storage_path: storagePath,
        p_mime_type: "image/png",
        p_size_bytes: 1,
      });
      if (!res.ok) return fail(res.reason ?? "invalid_request");
      return NextResponse.json({ ok: true, avatarPath: storagePath });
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
