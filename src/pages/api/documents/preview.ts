import { getSupabase, isSupabaseConfigured } from "@/lib/supabase";
import { readSessionToken } from "@/lib/auth/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BUCKET = "smartgov-documents";

function inferMime(name: string) {
  const n = name.toLowerCase();
  if (n.endsWith(".png")) return "image/png";
  if (n.endsWith(".jpg") || n.endsWith(".jpeg")) return "image/jpeg";
  if (n.endsWith(".gif")) return "image/gif";
  if (n.endsWith(".webp")) return "image/webp";
  if (n.endsWith(".bmp")) return "image/bmp";
  if (n.endsWith(".svg")) return "image/svg+xml";
  if (n.endsWith(".pdf")) return "application/pdf";
  return "application/octet-stream";
}

async function resolveAccount(token: string) {
  const sb = getSupabase();
  if (!sb || !isSupabaseConfigured()) return null;
  const { data, error } = await sb.rpc("resolve_account", { p_token: token });
  if (error) return null;
  const row = Array.isArray(data) ? data[0] : data;
  return row ? row : null;
}

export async function GET(request: Request) {
  try {
    const token = await readSessionToken();
    if (!token) return new Response("Not authenticated.", { status: 401 });
    const account = await resolveAccount(token);
    if (!account) return new Response("Not authenticated.", { status: 401 });

    const url = new URL(request.url);
    const id = String(url.searchParams.get("id") || "").trim();
    const file = String(url.searchParams.get("file") || "").trim();
    const key = id || file;
    if (!key) return new Response("Missing id.", { status: 400 });

    const sb = getSupabase();
    if (!sb) return new Response("Storage unavailable.", { status: 500 });

    // Try exact key first (storagePath), then fallback to searching by filename suffix.
    const objectPath = id;
    let data: Blob | null = null;
    let err: any = null;

    if (objectPath) {
      const res = await sb.storage.from(BUCKET).download(objectPath);
      data = res.data;
      err = res.error;
    }

    // Fallback: if id lookup failed and we got a bare filename-ish value, try listing by searching common pattern
    if ((!data || err) && key) {
      // Some callers pass only a filename; try to find by suffix via list on known prefixes is expensive.
      // Attempt direct download on key as-is (already tried) then give a clear 404.
      data = null;
    }

    if (!data) {
      // Backward compat: older files live in pg large objects (served by Netlify/compat).
      // Throw so the CF dispatcher falls back to proxy.
      throw new Error("not_in_storage_fallback");
    }

    const bytes = new Uint8Array(await data.arrayBuffer());
    const name = (objectPath || key).split("/").pop() || "file";
    const mime = data.type || inferMime(name);

    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Content-Length": String(bytes.length),
        "Cache-Control": "private, max-age=3600",
        "Content-Disposition": `inline; filename="${name.replace(/"/g, "")}"`,
      },
    });
  } catch (error) {
    console.error("[documents/preview]", error);
    throw error; // fallback to proxy for old pg-stored files
  }
}
