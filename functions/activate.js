import { handleApiRequest } from "./_api-handler.js";

function applyEnv(env) {
  const p = globalThis.process || (globalThis.process = { env: {} });
  p.env = p.env || {};
  for (const [k, v] of Object.entries(env || {})) {
    if (typeof v === "string" && !(k in p.env)) p.env[k] = v;
  }
}

export async function onRequest(context) {
  applyEnv(context.env);
  const res = await handleApiRequest(context.request);
  if (res) return res;
  return new Response(JSON.stringify({ ok: false, message: "Not found." }), {
    status: 404,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}
