export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Chunked uploads fall back to the CF dispatcher -> Netlify proxy for now.
// (Most image uploads use /api/documents/upload which is handled natively via Supabase Storage.)
export async function POST(): Promise<Response> {
  throw new Error("chunk_upload_fallback_to_proxy");
}
