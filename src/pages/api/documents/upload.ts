import { NextResponse } from "next/server";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BUCKET = "smartgov-documents";

function sanitizeName(name: string) {
  return name.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 128) || "upload.bin";
}

async function resolveAccount(token: string) {
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured()) return null;
  const { data, error } = await sb.rpc("resolve_account", { p_token: token });
  if (error) return null;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return {
    id: String(row.account_id),
    organizationId: String(row.organization_id),
    displayName: String(row.display_name || "Unknown"),
  };
}

export async function POST(request: Request) {
  try {
    const token = await readSessionToken();
    if (!token) return NextResponse.json({ ok: false, message: "Not authenticated." }, { status: 401 });
    const account = await resolveAccount(token);
    if (!account) return NextResponse.json({ ok: false, message: "Not authenticated." }, { status: 401 });

    const form = await request.formData();
    const file = form.get("file");
    const submissionId = String(form.get("submissionId") || "").trim();
    const slotKey = String(form.get("slotKey") || "").trim();

    if (!(file instanceof File) || !submissionId) {
      return NextResponse.json({ ok: false, message: "File and submissionId are required." }, { status: 400 });
    }

    const slotSegment = (slotKey || "default").replace(/[^A-Za-z0-9._-]/g, "_");
    const originalName = sanitizeName(file.name || "upload.bin");
    const storagePath = `${account.organizationId}/proposals/${submissionId}/v1/${submissionId}/${slotSegment}/${originalName}`;
    const bytes = new Uint8Array(await file.arrayBuffer());

    if (bytes.length < 1 || bytes.length > 25 * 1024 * 1024) {
      return NextResponse.json({ ok: false, message: "File size limit exceeded (max 25 MB)." }, { status: 400 });
    }

    const sb = getSupabase();
    if (!sb) return NextResponse.json({ ok: false, message: "Storage unavailable." }, { status: 500 });

    const { error: upErr } = await sb.storage.from(BUCKET).upload(storagePath, bytes, {
      contentType: file.type || "application/octet-stream",
      upsert: true,
      cacheControl: "3600",
    });
    if (upErr) {
      console.error("[documents/upload] storage", upErr.message);
      return NextResponse.json({ ok: false, message: "Upload failed." }, { status: 500 });
    }

    // The attach RPCs (task response files, etc.) require a document_uploads row.
    // Direct storage upload does not create it, which made valid uploads fail with
    // "missing_document" / "file not finished uploading".
    const { error: regErr } = await sb.schema("smartgov").from("document_uploads").upsert({
      storage_path: storagePath,
      organization_id: account.organizationId,
      uploaded_by: account.id,
      original_name: originalName,
      mime_type: file.type || "application/octet-stream",
      size_bytes: bytes.length,
      written_bytes: bytes.length,
      confirmed_at: new Date().toISOString(),
    }, { onConflict: "storage_path" });
    if (regErr) {
      console.error("[documents/upload] register", regErr.message);
      return NextResponse.json({ ok: false, message: "Upload failed." }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      document: {
        id: storagePath,
        storagePath,
        name: originalName,
        slotKey: slotKey || "",
        size: bytes.length,
        mime: file.type || "application/octet-stream",
        uploadedByName: account.displayName || "Unknown",
        uploadedAt: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error("[documents/upload]", error);
    return NextResponse.json({ ok: false, message: "Upload failed." }, { status: 500 });
  }
}
