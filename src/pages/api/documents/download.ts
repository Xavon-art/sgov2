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
    if (!id) return new Response("Missing id.", { status: 400 });

    const sb = getSupabase();
    if (!sb) return new Response("Storage unavailable.", { status: 500 });

    const { data, error } = await sb.storage.from(BUCKET).download(id);
    if (error || !data) {
      throw new Error("not_in_storage_fallback");
    }

    const bytes = new Uint8Array(await data.arrayBuffer());
    const name = id.split("/").pop() || "file";
    const mime = data.type || inferMime(name);

    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": mime,
        "Content-Length": String(bytes.length),
        "Cache-Control": "private, max-age=3600",
        "Content-Disposition": `attachment; filename="${name.replace(/"/g, "")}"`,
      },
    });
  } catch (error) {
    console.error("[documents/download]", error);
    throw error; // fallback to proxy for old pg-stored files
  }
}
