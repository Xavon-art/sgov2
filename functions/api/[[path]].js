import { handleApiRequest } from "../_api-handler.js";

const ORIGIN = "https://sgov2.netlify.app";
const HOP = new Set(["connection","keep-alive","proxy-authenticate","proxy-authorization","te","trailers","transfer-encoding","upgrade","host","cf-connecting-ip","cf-ray","cf-visitor","x-forwarded-for","x-forwarded-proto","x-real-ip"]);

function applyEnv(env) {
  const g = globalThis;
  const p = g.process || (g.process = { env: {} });
  if (!p.env) p.env = {};
  for (const [k, v] of Object.entries(env || {})) {
    if (typeof v === "string") p.env[k] = v;
  }
  try {
    if (typeof process !== "undefined" && process && process.env) {
      for (const [k, v] of Object.entries(env || {})) {
        if (typeof v === "string") process.env[k] = v;
      }
    }
  } catch {}
}

async function proxyToNetlify(request) {
  const url = new URL(request.url);
  const target = new URL(url.pathname + url.search, ORIGIN);
  const headers = new Headers();
  for (const [k, v] of request.headers.entries()) {
    if (!HOP.has(k.toLowerCase())) headers.set(k, v);
  }
  // Keep emailed links on the host the visitor actually used (Cloudflare),
  // even when this route is served by the Netlify fallback hop.
  headers.set("x-forwarded-host", url.host);
  headers.set("x-forwarded-proto", url.protocol.replace(":", ""));
  const init = { method: request.method, headers, redirect: "manual" };
  if (!["GET", "HEAD"].includes(request.method)) {
    // Buffer request bodies to preserve binary uploads (images/files) exactly.
    init.body = await request.arrayBuffer();
  }
  const upstream = await fetch(target.toString(), init);
  const out = new Headers();
  for (const [k, v] of upstream.headers.entries()) {
    if (!HOP.has(k.toLowerCase())) out.append(k, v);
  }
  return new Response(upstream.body, { status: upstream.status, statusText: upstream.statusText, headers: out });
}

export async function onRequest(context) {
  applyEnv(context.env);
  try {
    const res = await handleApiRequest(context.request);
    if (res) return res;
  } catch (err) {
    console.error("[cf-native]", err);
    // fall through to proxy for safety
  }
  // Fallback for routes not yet ported natively (keeps Netlify dependency until removed).
  return proxyToNetlify(context.request);
}
