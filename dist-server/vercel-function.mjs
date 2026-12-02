var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// server/shims/server-only.ts
var init_server_only = __esm({
  "server/shims/server-only.ts"() {
    "use strict";
  }
});

// src/lib/supabase.ts
import { createClient } from "@supabase/supabase-js";
var url, key, isSupabaseConfigured, supabase;
var init_supabase = __esm({
  "src/lib/supabase.ts"() {
    "use strict";
    url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    isSupabaseConfigured = Boolean(url && key);
    supabase = isSupabaseConfigured ? createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false }
    }) : null;
  }
});

// src/lib/auth/rpc.ts
var rpc_exports = {};
__export(rpc_exports, {
  callRpc: () => callRpc,
  query: () => query
});
import { Pool } from "pg";
function databaseUrl() {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || null;
}
function isDirectTransportFailure(error) {
  const code = typeof error?.code === "string" ? error.code : "";
  const message = error instanceof Error ? error.message : String(error);
  return /^(ERR_TLS|SELF_SIGNED|UNABLE_TO_VERIFY|CERT_|DEPTH_ZERO|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|EPIPE|EAI_AGAIN)/.test(code) || /self[- ]signed|certificate|TLS|SSL|connection (?:timed out|refused)|getaddrinfo/i.test(message);
}
function pool() {
  const url2 = databaseUrl();
  if (!url2) throw new Error("DATABASE_URL is not configured.");
  if (!globalForRpc.__smartgovRpcPool) {
    const next = new Pool({
      connectionString: url2,
      max: 3,
      idleTimeoutMillis: 3e4,
      connectionTimeoutMillis: 5e3,
      // Allow self-signed certs for Supabase pooled connections; localhost
      // and 127.0.0.1 use plain TCP without TLS.
      ssl: url2.includes("localhost") || url2.includes("127.0.0.1") ? false : { rejectUnauthorized: false },
      application_name: "smartgov_rpc"
    });
    next.on("error", (error) => {
      console.error("[rpc] idle client error", error);
    });
    globalForRpc.__smartgovRpcPool = next;
  }
  return globalForRpc.__smartgovRpcPool;
}
async function query(sql, params = []) {
  const { rows } = await pool().query(sql, params);
  return rows;
}
function signatures() {
  if (!globalForRpc.__smartgovRpcSignatures) {
    globalForRpc.__smartgovRpcSignatures = /* @__PURE__ */ new Map();
  }
  return globalForRpc.__smartgovRpcSignatures;
}
function inputNames(names, modes, arity) {
  if (!names?.length) return null;
  const modeList = typeof modes === "string" ? modes.replace(/^\{|\}$/g, "").split(",") : Array.isArray(modes) ? modes.map(String) : null;
  const selected = modeList?.length === names.length ? names.filter((_, index) => ["i", "b", "v"].includes(modeList[index])) : names.slice(0, arity);
  return selected.length === arity ? selected : null;
}
async function signatureFor(name, arity) {
  const cache2 = signatures();
  let found = cache2.get(name);
  if (!found) {
    const { rows } = await pool().query(
      `select p.proname, p.proargnames, p.proargmodes, p.pronargs,
              p.pronargdefaults, p.proretset,
              (select array_agg(t.typname::text order by a.ord)
                 from unnest(p.proargtypes::oid[]) with ordinality as a(oid, ord)
                 join pg_type t on t.oid = a.oid) as argtypes
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
         where n.nspname in ('public', 'smartgov')
           and p.proname = $1
           and p.prokind = 'f'
         order by (n.nspname = 'public') desc, p.pronargs, p.oid`,
      [name]
    );
    found = rows.map((row) => {
      const size = Number(row.pronargs);
      const defaults = Number(row.pronargdefaults ?? 0);
      const rawTypes = row.argtypes;
      const types = Array.isArray(rawTypes) ? rawTypes.map(String) : typeof rawTypes === "string" ? rawTypes.replace(/^\{|\}$/g, "").split(",").filter(Boolean) : null;
      return {
        names: inputNames(row.proargnames, row.proargmodes, size),
        types,
        arity: size,
        required: Math.max(0, size - defaults),
        setReturning: Boolean(row.proretset)
      };
    });
    cache2.set(name, found);
  }
  return found.find((item) => item.arity === arity) ?? found.find((item) => item.required <= arity && arity < item.arity) ?? null;
}
function quoteIdentifier(value) {
  return `"${value.replace(/"/g, '""')}"`;
}
async function callDirect(fn, args) {
  const given = Object.values(args);
  const signature = await signatureFor(fn, given.length);
  let params;
  if (signature?.names?.length) {
    params = signature.names.map((key2, index) => {
      const value = args[key2];
      if (value !== void 0) return value;
      if (index >= signature.required) return null;
      throw new Error(`RPC "${fn}" is missing an argument.`);
    });
  } else {
    params = [...given];
    while (signature && params.length < signature.arity) params.push(null);
  }
  if (signature?.types?.length) {
    params = params.map((value, index) => {
      const type = signature.types?.[index];
      if (value === null || value === void 0) return value;
      if ((type === "json" || type === "jsonb") && typeof value !== "string") {
        return JSON.stringify(value);
      }
      return value;
    });
  }
  const placeholders = params.map((_, index) => `$${index + 1}`).join(", ");
  const call = `public.${quoteIdentifier(fn)}(${placeholders})`;
  const sql = signature?.setReturning ? `select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) as result from ${call} as t` : `select ${call} as result`;
  const { rows } = await pool().query(sql, params);
  return rows[0]?.result;
}
async function callRpc(fn, args) {
  try {
    if (databaseUrl() && !globalForRpc.__smartgovRpcDirectUnavailable) {
      return await callDirect(fn, args);
    }
  } catch (error2) {
    if (!isDirectTransportFailure(error2)) {
      const message = error2 instanceof Error ? error2.message : String(error2);
      throw new Error(`RPC "${fn}" failed: ${message}`);
    }
    globalForRpc.__smartgovRpcDirectUnavailable = true;
  }
  if (!isSupabaseConfigured || !supabase) {
    throw new Error(
      `Supabase is not configured, so "${fn}" cannot run. Check .env.local.`
    );
  }
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    throw new Error(`RPC "${fn}" failed: ${error.message}`);
  }
  return data;
}
var globalForRpc;
var init_rpc = __esm({
  "src/lib/auth/rpc.ts"() {
    "use strict";
    init_server_only();
    init_supabase();
    globalForRpc = globalThis;
  }
});

// server/app.ts
import express2 from "express";
import path2 from "node:path";

// server/shims/next-headers.ts
import { AsyncLocalStorage } from "node:async_hooks";
var CookieJar = class {
  values = /* @__PURE__ */ new Map();
  pending = [];
  constructor(input) {
    if (!input) return;
    for (const part of input.split(";")) {
      const separator = part.indexOf("=");
      if (separator < 0) continue;
      const name = part.slice(0, separator).trim();
      if (!name) continue;
      const raw = part.slice(separator + 1).trim();
      this.values.set(name, safeDecode(raw));
    }
  }
  get(name) {
    const value = this.values.get(name);
    return value === void 0 ? void 0 : { name, value };
  }
  getAll() {
    return [...this.values.entries()].map(([name, value]) => ({ name, value }));
  }
  has(name) {
    return this.values.has(name);
  }
  set(name, value, options = {}) {
    this.values.set(name, value);
    this.pending.push({ name, value, options, remove: false });
  }
  delete(name) {
    this.values.delete(name);
    this.pending.push({ name, value: "", options: { path: "/" }, remove: true });
  }
  /** Serialized `Set-Cookie` headers to apply to the Express response. */
  flush() {
    return this.pending.map(serializeCookie);
  }
};
function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
function serializeCookie(cookie) {
  const { name, value, options, remove } = cookie;
  const parts = [`${name}=${encodeURIComponent(value)}`];
  if (remove) {
    parts.push("Max-Age=0", "Expires=Thu, 01 Jan 1970 00:00:00 GMT");
  } else {
    if (typeof options.maxAge === "number") {
      parts.push(`Max-Age=${Math.floor(options.maxAge)}`);
    }
    if (options.expires) {
      parts.push(`Expires=${options.expires.toUTCString()}`);
    }
  }
  if (options.domain) parts.push(`Domain=${options.domain}`);
  if (options.path) parts.push(`Path=${options.path}`);
  if (options.secure) parts.push("Secure");
  if (options.httpOnly) parts.push("HttpOnly");
  if (typeof options.sameSite === "boolean") {
    parts.push(`SameSite=${options.sameSite ? "Strict" : "Lax"}`);
  } else if (options.sameSite) {
    const sameSite = options.sameSite.charAt(0).toUpperCase() + options.sameSite.slice(1);
    parts.push(`SameSite=${sameSite}`);
  }
  return parts.join("; ");
}
var storage = new AsyncLocalStorage();
function runWithRequestContext(context, handler) {
  return storage.run(context, handler);
}
async function cookies() {
  const context = storage.getStore();
  if (!context) {
    throw new Error("cookies() was called outside a request. Check the server adapter.");
  }
  return context.cookieJar;
}

// server/http.ts
var METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"];
var BODYLESS_METHODS = /* @__PURE__ */ new Set(["GET", "HEAD"]);
function requestOrigin(req) {
  const forwarded = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwarded || req.protocol || "http";
  return `${protocol}://${req.get("host") ?? "localhost"}`;
}
function webHeaders(req) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === void 0) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item);
    } else {
      headers.set(name, value);
    }
  }
  return headers;
}
async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  if (chunks.length === 0) return void 0;
  return Buffer.concat(chunks);
}
async function handle(entry, method, handler, req, res) {
  const headers = webHeaders(req);
  const body = BODYLESS_METHODS.has(method) ? void 0 : await readBody(req);
  const request = new Request(`${requestOrigin(req)}${req.originalUrl}`, {
    method,
    headers,
    body: body ? Uint8Array.from(body).buffer : void 0
  });
  const cookieJar = new CookieJar(req.headers.cookie);
  try {
    const response = await runWithRequestContext(
      { cookieJar, requestHeaders: headers },
      () => handler(request, {
        params: Promise.resolve(req.params)
      })
    );
    for (const cookie of cookieJar.flush()) {
      res.append("Set-Cookie", cookie);
    }
    res.status(response.status);
    response.headers.forEach((value, key2) => {
      if (key2.toLowerCase() !== "set-cookie") res.setHeader(key2, value);
    });
    if (response.status === 204 || response.status === 304) {
      res.end();
      return;
    }
    res.send(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error(`[route] ${method} ${entry.path} failed`, error);
    if (!res.headersSent) {
      res.status(500).json({ ok: false, message: "Something went wrong. Please try again." });
    }
  }
}
function registerRouteModules(app, entries) {
  for (const entry of entries) {
    for (const method of METHODS) {
      const handler = entry.module[method];
      if (!handler) continue;
      app[method.toLowerCase()](
        entry.path,
        (req, res) => {
          void handle(entry, method, handler, req, res);
        }
      );
    }
    app.all(entry.path, (_req, res) => {
      res.status(405).json({ ok: false, message: "Method Not Allowed" });
    });
  }
}

// src/pages/activate/route.ts
var route_exports = {};
__export(route_exports, {
  GET: () => GET,
  runtime: () => runtime
});

// server/shims/next-server.ts
function mergeHeaders(source, contentType) {
  const headers = new Headers(source);
  if (contentType && !headers.has("content-type")) {
    headers.set("content-type", contentType);
  }
  return headers;
}
var NextResponse = class extends Response {
  static json(body, init) {
    return new Response(JSON.stringify(body), {
      ...init,
      headers: mergeHeaders(init?.headers, "application/json; charset=utf-8")
    });
  }
  static redirect(url2, init) {
    const status = typeof init === "number" ? init : init?.status ?? 307;
    const options = typeof init === "number" ? { status } : { ...init, status };
    const headers = mergeHeaders(options.headers);
    headers.set("location", url2.toString());
    return new Response(null, {
      ...options,
      headers,
      status
    });
  }
  static next() {
    return new Response(null, { status: 200, headers: { "x-middleware-next": "1" } });
  }
};

// src/pages/activate/route.ts
init_rpc();

// src/lib/auth/session.ts
init_rpc();
var SESSION_COOKIE = "sgov_session";
var SESSION_MAX_AGE = 60 * 60 * 24 * 30;
function toAccount(row) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    accountKind: row.account_kind,
    accountScope: row.account_scope,
    organizationId: row.organization_id,
    universityName: row.university_name,
    campusName: row.campus_name,
    unitId: row.unit_id,
    governanceModel: row.governance_model,
    isUnitAccount: row.is_unit_account
  };
}
async function readSessionToken() {
  const jar = await cookies();
  return jar.get(SESSION_COOKIE)?.value ?? null;
}
async function setSessionCookie(token) {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE
  });
}
async function clearSessionCookie() {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
}
async function currentAccount() {
  const token = await readSessionToken();
  if (!token) return null;
  const rows = await callRpc("resolve_account", {
    p_token: token
  });
  if (!rows) return null;
  const row = Array.isArray(rows) ? rows[0] : rows;
  return row ? toAccount(row) : null;
}

// src/lib/rate-limit.ts
var UNKNOWN_IP = "unknown";
var buckets = /* @__PURE__ */ new Map();
var SWEEP_PROBABILITY = 0.02;
var SWEEP_EVERY = 64;
var callsSinceSweep = 0;
function sweep(now) {
  callsSinceSweep = (callsSinceSweep + 1) % SWEEP_EVERY;
  if (callsSinceSweep !== 0 && Math.random() >= SWEEP_PROBABILITY) return;
  for (const [id, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(id);
  }
}
function secondsLeft(resetAt, now, windowSeconds) {
  return Math.min(windowSeconds, Math.max(1, Math.ceil((resetAt - now) / 1e3)));
}
function rateLimit(key2, limit, windowMs) {
  const window = Number.isFinite(windowMs) && windowMs > 0 ? windowMs : 1e3;
  const windowSeconds = Math.ceil(window / 1e3);
  if (!key2 || !Number.isFinite(limit) || limit <= 0) {
    return { ok: false, retryAfterSeconds: windowSeconds };
  }
  const now = Date.now();
  const slot = Math.floor(now / window);
  const id = `${key2}#${slot}`;
  const resetAt = (slot + 1) * window;
  sweep(now);
  const previous = buckets.get(id);
  const hits = (previous?.hits ?? 0) + 1;
  buckets.set(id, { hits, resetAt });
  if (hits > limit) {
    return { ok: false, retryAfterSeconds: secondsLeft(resetAt, now, windowSeconds) };
  }
  return { ok: true };
}
var IPV4_SHAPE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
var IPV6_SHAPE = /^[0-9a-f:]{2,45}$/i;
function looksLikeAddress(value) {
  if (value.includes(":") && IPV6_SHAPE.test(value)) return true;
  if (!IPV4_SHAPE.test(value)) return false;
  return value.split(".").every((part) => Number(part) <= 255);
}
function clientIp(req) {
  const chain = req.headers.get("x-forwarded-for");
  if (chain) {
    const first = chain.split(",")[0].trim();
    if (looksLikeAddress(first)) return first;
  }
  const real = req.headers.get("x-real-ip")?.trim() ?? "";
  if (looksLikeAddress(real)) return real;
  return UNKNOWN_IP;
}

// src/pages/activate/route.ts
var runtime = "nodejs";
var IP_LIMIT = 12;
var IP_WINDOW_MS = 10 * 6e4;
async function GET(req) {
  const url2 = new URL(req.url);
  const token = url2.searchParams.get("token") ?? "";
  const limit = rateLimit(`activate:ip:${clientIp(req)}`, IP_LIMIT, IP_WINDOW_MS);
  if (!limit.ok) {
    return NextResponse.redirect(new URL("/", url2.origin));
  }
  if (!token) {
    return NextResponse.redirect(new URL("/login", url2.origin));
  }
  try {
    const res = await callRpc("activate_owner", {
      p_verify_token: token
    });
    if (!res?.ok) {
      return NextResponse.redirect(new URL("/login", url2.origin));
    }
    if (typeof res.token === "string" && res.token) {
      await setSessionCookie(res.token);
    }
    return NextResponse.redirect(
      new URL(`/activate/complete?token=${encodeURIComponent(token)}`, url2.origin)
    );
  } catch (error) {
    console.error("[activate]", error);
    return NextResponse.redirect(new URL("/login", url2.origin));
  }
}

// src/pages/api/auth/forgot-password/route.ts
var route_exports2 = {};
__export(route_exports2, {
  POST: () => POST,
  runtime: () => runtime2
});
init_rpc();

// src/lib/auth/crypto.ts
import { createHmac, randomBytes, randomInt } from "node:crypto";
function pepper() {
  const value = process.env.AUTH_PEPPER;
  if (!value) {
    throw new Error(
      "AUTH_PEPPER is not set. Add it to .env.local before using invites or OTP."
    );
  }
  return value;
}
function otpCode() {
  return randomInt(0, 1e6).toString().padStart(6, "0");
}
function hmacOtp(code) {
  return createHmac("sha256", pepper()).update(code).digest("hex");
}

// src/lib/mail/send.ts
import { readFile } from "node:fs/promises";
import path from "node:path";
import nodemailer from "nodemailer";
var transporter = null;
var MARK_CID = "smartgov-mark";
function mailUser() {
  return process.env.GMAIL_USER || process.env.SMTP_USER;
}
function mailPassword() {
  return process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS;
}
function isMailConfigured() {
  return Boolean(mailUser() && mailPassword());
}
function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, "");
}
function getTransporter() {
  if (transporter) return transporter;
  const user = mailUser();
  const pass = mailPassword();
  if (!user || !pass) {
    throw new Error(
      "GMAIL_USER / GMAIL_APP_PASSWORD are not set. Add them to .env.local."
    );
  }
  transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST ?? "smtp.gmail.com",
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === "true",
    auth: { user, pass }
  });
  return transporter;
}
async function markAttachment() {
  const file = path.join(process.cwd(), "public", "email-mark.png");
  const content = await readFile(file);
  return {
    filename: "smartgov-mark.png",
    content,
    cid: MARK_CID,
    contentDisposition: "inline"
  };
}
async function drainPendingEmails(limit = 25, passes = 4) {
  const { callRpc: callRpc2 } = await Promise.resolve().then(() => (init_rpc(), rpc_exports));
  let sent = 0;
  let failed = 0;
  for (let pass = 0; pass < passes; pass += 1) {
    const pending = await callRpc2("list_pending_emails", { p_limit: limit });
    if (!pending.ok || !Array.isArray(pending.emails) || pending.emails.length === 0) break;
    for (const email of pending.emails) {
      try {
        await sendBranded({
          to: email.to_address,
          subject: email.subject,
          html: email.html ?? "",
          text: email.text_body ?? ""
        });
        await callRpc2("mark_email_sent", { p_id: email.id, p_error: null });
        sent += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        await callRpc2("mark_email_sent", { p_id: email.id, p_error: message });
        failed += 1;
      }
    }
    if (pending.emails.length < limit) break;
  }
  return { sent, failed };
}
async function saveToOutbox(mail, note) {
  const { callRpc: callRpc2 } = await Promise.resolve().then(() => (init_rpc(), rpc_exports));
  await callRpc2("create_outbox_entry", {
    p_to: mail.to,
    p_subject: note ? `${mail.subject} [${note}]` : mail.subject,
    p_html: mail.html,
    p_text: mail.text
  });
}
async function sendBranded(mail) {
  if (!isMailConfigured()) {
    await saveToOutbox(mail);
    return;
  }
  try {
    await getTransporter().sendMail({
      from: {
        name: process.env.MAIL_FROM_NAME ?? process.env.SMTP_FROM_NAME ?? "SmartGov",
        address: process.env.SMTP_FROM_EMAIL ?? mailUser()
      },
      to: mail.to,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      attachments: [await markAttachment()]
    });
  } catch (error) {
    try {
      await saveToOutbox(mail, "email delivery failed");
    } catch (outboxError) {
      console.error("[mail] could not save failed message to outbox", outboxError);
    }
    throw error;
  }
}

// src/lib/mail/templates.ts
var INK = "#16324f";
var DEEP = "#0d2135";
var BRASS = "#c9a24b";
var BRASS_DEEP = "#a8822f";
var BRASS_SOFT = "#e7d3a1";
var CANVAS = "#fafaf7";
var BODY = "#46505c";
var MUTED = "#6f7783";
var HAIRLINE = "#e4e2dc";
var SERIF = "Georgia, 'Times New Roman', Times, serif";
var SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
function esc(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function shell(opts) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>SmartGov</title>
</head>
<body style="margin:0;padding:0;background:${CANVAS};">
<span style="display:none;font-size:0;line-height:0;max-height:0;max-width:0;opacity:0;overflow:hidden;">${esc(opts.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${CANVAS};">
  <tr>
    <td align="center" style="padding:28px 14px 44px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">

        <tr>
          <td style="padding:0 4px 16px 4px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td width="44" valign="middle" style="width:44px;">
                  <img src="cid:${MARK_CID}" width="40" height="40" alt="SmartGov" style="display:block;width:40px;height:40px;border:0;border-radius:9px;">
                </td>
                <td valign="middle" style="font-family:${SERIF};font-size:22px;line-height:1;font-weight:700;color:${INK};letter-spacing:-0.01em;">
                  SmartGov
                </td>
                <td align="right" valign="middle" style="font-family:${SANS};font-size:10px;line-height:1.4;letter-spacing:0.16em;text-transform:uppercase;color:${BRASS_DEEP};font-weight:700;">
                  Student Government
                </td>
              </tr>
            </table>
          </td>
        </tr>

        <tr>
          <td style="background:#ffffff;border:1px solid ${HAIRLINE};border-radius:14px;">
            <tr>
              <td style="height:4px;line-height:0;font-size:0;background:linear-gradient(90deg,${INK} 0%,${BRASS} 62%,${BRASS_SOFT} 100%);border-radius:14px 14px 0 0;">&nbsp;</td>
            </tr>
            <tr>
              <td style="padding:34px 30px 12px 30px;">
                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                  ${opts.body}
                </table>
              </td>
            </tr>
          </td>
        </tr>

        <tr>
          <td align="center" style="padding:22px 12px 0 12px;font-family:${SANS};font-size:12px;line-height:1.7;color:${MUTED};">
            ${esc(opts.footnote)}
            <br>
            <span style="color:#9aa1ab;">Sent by SmartGov on behalf of your student government.</span>
          </td>
        </tr>

      </table>
    </td>
  </tr>
</table>
</body>
</html>`;
}
function eyebrow(label) {
  return `<tr>
    <td style="padding:0 0 10px 0;font-family:${SANS};font-size:11px;line-height:1.4;letter-spacing:0.18em;text-transform:uppercase;font-weight:700;color:${BRASS_DEEP};">
      ${esc(label)}
    </td>
  </tr>`;
}
function heading(text) {
  return `<tr>
    <td style="padding:0 0 14px 0;font-family:${SERIF};font-size:29px;line-height:1.2;font-weight:700;color:${INK};letter-spacing:-0.015em;">
      ${esc(text)}
    </td>
  </tr>`;
}
function paragraph(text) {
  return `<tr>
    <td style="padding:0 0 16px 0;font-family:${SANS};font-size:15px;line-height:1.68;color:${BODY};">
      ${esc(text)}
    </td>
  </tr>`;
}
function detail(label, value) {
  return `<tr>
    <td width="112" valign="top" style="width:112px;padding:9px 0 9px 0;font-family:${SANS};font-size:12px;line-height:1.5;letter-spacing:0.06em;text-transform:uppercase;font-weight:700;color:${MUTED};">
      ${esc(label)}
    </td>
    <td valign="top" style="padding:9px 0 9px 0;font-family:${SANS};font-size:15px;line-height:1.5;font-weight:600;color:${INK};">
      ${esc(value)}
    </td>
  </tr>`;
}
function detailsPanel(rows) {
  return `<tr>
    <td style="padding:4px 0 22px 0;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${CANVAS};border:1px solid ${HAIRLINE};border-left:3px solid ${BRASS};border-radius:8px;">
        <tr>
          <td style="padding:14px 18px 6px 18px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
              ${rows.join("")}
            </table>
          </td>
        </tr>
      </table>
    </td>
  </tr>`;
}
function button(href, label) {
  return `<tr>
    <td style="padding:2px 0 20px 0;">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0">
        <tr>
          <td align="center" bgcolor="${INK}" style="background:${INK};border-radius:9px;">
            <a href="${esc(href)}" style="display:inline-block;padding:14px 30px;font-family:${SANS};font-size:15px;line-height:1;font-weight:700;letter-spacing:0.01em;color:${CANVAS};text-decoration:none;border-radius:9px;">
              ${esc(label)}
            </a>
          </td>
        </tr>
      </table>
    </td>
  </tr>`;
}
function fallbackLink(url2) {
  return `<tr>
    <td style="padding:0 0 20px 0;font-family:${SANS};font-size:12px;line-height:1.6;color:${MUTED};word-break:break-all;">
      If the button does not work, paste this into your browser:<br>
      <a href="${esc(url2)}" style="color:${BRASS_DEEP};text-decoration:underline;">${esc(url2)}</a>
    </td>
  </tr>`;
}
function signOff() {
  return `<tr>
    <td style="padding:4px 0 6px 0;font-family:${SANS};font-size:14px;line-height:1.7;color:${BODY};">
      Welcome aboard,<br>
      <span style="font-weight:700;color:${INK};">The SmartGov team</span>
    </td>
  </tr>`;
}
function codePanel(code, caption) {
  return `<tr>
    <td style="padding:0 0 20px 0;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${DEEP};border-radius:10px;">
        <tr>
          <td align="center" style="padding:22px 16px 24px 16px;">
            <div style="font-family:${SANS};font-size:34px;line-height:1;letter-spacing:0.34em;font-weight:700;color:#ffffff;text-indent:0.34em;">
              ${esc(code)}
            </div>
            <div style="padding:12px 0 0 0;font-family:${SANS};font-size:12px;line-height:1.5;letter-spacing:0.08em;color:${BRASS_SOFT};">
              ${esc(caption)}
            </div>
          </td>
        </tr>
      </table>
    </td>
  </tr>`;
}
function inviteEmail(opts) {
  const url2 = `${siteUrl()}/invite/${opts.token}`;
  const where = opts.campusName || opts.organizationName;
  const html = shell({
    preheader: `You have been invited to ${opts.organizationName} on SmartGov.`,
    body: [
      eyebrow("You are invited"),
      heading("You've been added to a student government"),
      paragraph(
        `${opts.inviter} has invited you to join ${opts.organizationName} on SmartGov, the system that keeps student council records, budgets, and resolutions in one place.`
      ),
      detailsPanel([
        detail("Campus", where),
        detail("Organization", opts.organizationName),
        opts.universityName ? detail("University", opts.universityName) : ""
      ]),
      paragraph(
        "Set your password and verify your email to activate the account. The link is valid for 14 days."
      ),
      button(url2, "Activate your account"),
      fallbackLink(url2)
    ].join(""),
    footnote: "You are receiving this because a student government officer added your email address."
  });
  const text = [
    "YOU ARE INVITED",
    "",
    `${opts.inviter} has invited you to join ${opts.organizationName} on SmartGov.`,
    "",
    `Campus: ${where}`,
    `Organization: ${opts.organizationName}`,
    opts.universityName ? `University: ${opts.universityName}` : "",
    "",
    "Activate your account (valid 14 days):",
    url2,
    "",
    "Set your password, then verify the code we email you."
  ].filter(Boolean).join("\n");
  return { to: opts.to, subject: `You're invited to ${opts.organizationName} \u2014 SmartGov`, html, text };
}
function surveyInviteEmail(opts) {
  const html = shell({
    preheader: `You are invited to answer ${opts.surveyTitle}.`,
    body: [
      eyebrow("Survey invitation"),
      heading(opts.surveyTitle),
      opts.surveyDescription ? paragraph(opts.surveyDescription) : "",
      paragraph("Tap the button below to open the survey. The link works once and stops working after you submit."),
      button(opts.url, "Answer survey"),
      fallbackLink(opts.url)
    ].join(""),
    footnote: "You are receiving this because you entered this email on a SmartGov survey page."
  });
  const text = [
    "SURVEY INVITATION",
    "",
    opts.surveyTitle,
    opts.surveyDescription,
    "",
    "Answer the survey (single use):",
    opts.url
  ].filter(Boolean).join("\n");
  return { to: opts.to, subject: `Survey invitation: ${opts.surveyTitle}`, html, text };
}
function activationEmail(opts) {
  const url2 = `${siteUrl()}/activate?token=${opts.token}`;
  const where = opts.campusName || opts.organizationName;
  const html = shell({
    preheader: `Your SmartGov account for ${where} is ready to activate.`,
    body: [
      eyebrow("Almost there"),
      heading("Activate your USG account"),
      paragraph(
        `Your workspace for ${where} is set up. Click the button below to activate your account and open your dashboard \u2014 it signs you in as your student government's administrator.`
      ),
      detailsPanel([
        detail("Workspace", where),
        opts.organizationName && opts.organizationName !== where ? detail("Organization", opts.organizationName) : "",
        detail("Scope", "Federated student government")
      ]),
      button(url2, "Activate my USG account"),
      fallbackLink(url2),
      paragraph(
        "The link is unique to your registration \u2014 using it proves the address is yours. If you did not register on SmartGov, you can ignore this email."
      )
    ].join(""),
    footnote: "This link activates your account and opens your dashboard."
  });
  const text = [
    "ACTIVATE YOUR USG ACCOUNT",
    "",
    `Your SmartGov workspace for ${where} is ready.`,
    "",
    `Workspace: ${where}`,
    opts.organizationName && opts.organizationName !== where ? `Organization: ${opts.organizationName}` : "",
    "Scope: Federated student government",
    "",
    "Click or paste this into your browser to activate and open your dashboard:",
    url2,
    "",
    "If you did not register on SmartGov, ignore this email."
  ].filter(Boolean).join("\n");
  return { to: opts.to, subject: `Activate your USG account \u2014 SmartGov`, html, text };
}
function otpEmail(opts) {
  const html = shell({
    preheader: `${opts.code} is your SmartGov verification code.`,
    body: [
      eyebrow("Verification code"),
      heading("Confirm it's you"),
      paragraph(
        `Enter this code to finish activating your SmartGov account for ${opts.organizationName}.`
      ),
      codePanel(opts.code, `Expires in ${opts.minutes} minutes`),
      paragraph(
        `If you did not request this, you can ignore this email \u2014 the code is useless without the password you just set.`
      )
    ].join(""),
    footnote: "This code is personal to you. Never forward it."
  });
  const text = [
    "VERIFICATION CODE",
    "",
    `Your SmartGov code is: ${opts.code}`,
    "",
    `It expires in ${opts.minutes} minutes.`,
    `Account: ${opts.campusName || opts.organizationName} \u2014 ${opts.organizationName}`
  ].join("\n");
  return { to: opts.to, subject: `${opts.code} is your SmartGov code`, html, text };
}
function passwordResetEmail(opts) {
  const html = shell({
    preheader: "Reset your SmartGov password with the code we just emailed you.",
    body: [
      eyebrow("Password reset"),
      heading("Set a new password"),
      paragraph(
        "We received a request to reset the password for your SmartGov account. Enter this code to confirm it is really you."
      ),
      button(opts.url, "Reset password"),
      fallbackLink(opts.url),
      codePanel(opts.code, `Expires in ${opts.minutes} minutes`),
      paragraph(
        "If you did not ask to change your password, ignore this email. Only the person reading this inbox can use the code, and your password stays exactly as it is."
      )
    ].join(""),
    footnote: "This code is personal to you. Never forward it."
  });
  const text = [
    "PASSWORD RESET",
    "",
    `Open this link to choose a new password: ${opts.url}`,
    "",
    `Your SmartGov reset code is: ${opts.code}`,
    "",
    `It expires in ${opts.minutes} minutes.`,
    "Enter it on the sign-in page to set a new password.",
    "If this was not you, ignore this email."
  ].join("\n");
  return { to: opts.to, subject: `Reset your SmartGov password`, html, text };
}
function passwordChangeEmail(opts) {
  const html = shell({
    preheader: "Confirm your SmartGov password change with the button below.",
    body: [
      eyebrow("Password change"),
      heading("Confirm your new password"),
      paragraph(
        "We received a request to change the password on your SmartGov account. Use the button below to open the password form and choose a new one."
      ),
      button(opts.url, "Change password"),
      fallbackLink(opts.url),
      codePanel(opts.code, `Expires in ${opts.minutes} minutes`),
      paragraph(
        "If you did not ask for this, ignore this email. Your password stays exactly as it is until someone completes the form."
      )
    ].join(""),
    footnote: "This link is personal to you. Never forward it."
  });
  const text = [
    "PASSWORD CHANGE",
    "",
    `Open this link to choose a new password: ${opts.url}`,
    "",
    `Your confirmation code is: ${opts.code}`,
    `It expires in ${opts.minutes} minutes.`,
    "If this was not you, ignore this email."
  ].join("\n");
  return { to: opts.to, subject: "Confirm your SmartGov password change", html, text };
}
function welcomeEmail(opts) {
  const url2 = `${siteUrl()}/login`;
  const scope = opts.accountKind === "usg" ? "University Student Government" : "Centralized student government office";
  const html = shell({
    preheader: `Your SmartGov account for ${opts.campusName || opts.organizationName} is active.`,
    body: [
      eyebrow("Account active"),
      heading("Welcome to SmartGov"),
      paragraph(
        `Your account is live, ${opts.displayName}. You now have a workspace for your student government, with your records and responsibilities in one place.`
      ),
      `<tr>
        <td style="padding:0 0 20px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${CANVAS};border:1px solid ${HAIRLINE};border-radius:10px;">
            <tr>
              <td width="72" valign="top" style="width:72px;padding:18px 0 18px 18px;">
                <img src="cid:${MARK_CID}" width="52" height="52" alt="${esc(opts.campusName || opts.organizationName)}" style="display:block;width:52px;height:52px;border:0;border-radius:12px;">
              </td>
              <td valign="top" style="padding:18px 18px 18px 0;">
                <div style="font-family:${SERIF};font-size:19px;line-height:1.3;font-weight:700;color:${INK};">
                  ${esc(opts.campusName || opts.organizationName)}
                </div>
                <div style="padding:5px 0 0 0;font-family:${SANS};font-size:13px;line-height:1.55;color:${BODY};">
                  ${esc(scope)}${opts.organizationName ? ` under ${esc(opts.organizationName)}` : ""}
                </div>
              </td>
            </tr>
          </table>
        </td>
      </tr>`,
      detailsPanel(
        [
          detail("Email", opts.to),
          opts.universityName ? detail("University", opts.universityName) : "",
          detail("Workspace", scope)
        ].filter(Boolean)
      ),
      button(url2, "Sign in to SmartGov"),
      fallbackLink(url2),
      signOff()
    ].join(""),
    footnote: "Your account is active. You can sign in with your email and password."
  });
  const text = [
    "WELCOME TO SMARTGOV",
    "",
    `Your account is live, ${opts.displayName}.`,
    "",
    `Campus: ${opts.campusName || opts.organizationName}`,
    `Under: ${opts.organizationName}`,
    `University: ${opts.universityName}`,
    `Workspace: ${scope}`,
    "",
    "Sign in:",
    url2
  ].filter(Boolean).join("\n");
  return { to: opts.to, subject: `Your SmartGov account is active`, html, text };
}

// src/pages/api/auth/forgot-password/route.ts
var runtime2 = "nodejs";
var OTP_MINUTES = 15;
var IP_LIMIT2 = 6;
var IP_WINDOW_MS2 = 15 * 6e4;
async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }
  const limit = rateLimit(`password-reset:forgot:ip:${clientIp(req)}`, IP_LIMIT2, IP_WINDOW_MS2);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: "Too many attempts. Please wait a few minutes and try again." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  const email = body.email?.trim() ?? "";
  try {
    const code = otpCode();
    const started = await callRpc("begin_password_reset", {
      p_email: email,
      p_otp_hash: hmacOtp(code),
      p_ttl_minutes: OTP_MINUTES
    });
    if (!started) {
      return NextResponse.json({ ok: true });
    }
    try {
      await sendBranded(
        passwordResetEmail({
          to: email,
          code,
          minutes: OTP_MINUTES,
          url: `${siteUrl()}/login?mode=reset&email=${encodeURIComponent(email)}&code=${code}`
        })
      );
    } catch (mailError) {
      console.error("[forgot-password]", mailError);
      return NextResponse.json({
        ok: true,
        code: "email_failed",
        message: "The code could not be sent. Try again in a moment."
      });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[forgot-password]", error);
    return NextResponse.json(
      { ok: false, message: "We could not start a password reset right now." },
      { status: 500 }
    );
  }
}

// src/pages/api/auth/login/route.ts
var route_exports3 = {};
__export(route_exports3, {
  POST: () => POST2,
  runtime: () => runtime3
});
init_rpc();

// src/lib/auth/messages.ts
var RPC_MESSAGES = {
  invalid_credentials: "Email or password is incorrect.",
  account_pending: "Finish activating your account using the link we emailed you.",
  unauthenticated: "Your session has expired. Please sign in again.",
  forbidden: "Your account is not allowed to do that.",
  no_organization: "This workspace is not linked to an organization yet.",
  no_unit: "Your organization has no campus or department yet.",
  invalid_email: "Enter a valid email address.",
  replacement_registered: "That email already has an account. Choose a different replacement address.",
  confirm_mismatch: "The email you typed does not match the officer's address. Check it and try again.",
  weak_password: "Use a password of at least 8 characters.",
  missing_name: "Enter your full name.",
  email_taken: "That email already has an account.",
  already_registered: "That email already has an account. Sign in instead.",
  invalid_invite: "This invitation is no longer valid. Ask the officer who invited you to send a new one.",
  otp_expired: "That code has expired. Request a new one.",
  otp_required: "Verify your email before opening this survey.",
  otp_mismatch: "That code is not correct.",
  too_many_attempts: "Too many wrong attempts. Ask your officer for a new invitation.",
  verify_failed: "We could not verify that code. Please try again.",
  invite_activated: "That invitation has already been accepted.",
  // Only `resend_invite` can return this: revoke is idempotent on a revoked row.
  invite_cancelled: "That invitation was cancelled.",
  retry: "That did not save. Please try again in a moment.",
  invalid_organization: "That organization could not be found.",
  not_organization_founder: "This sign-in email is not the officer who created the organization. Use the address you set up the organization with.",
  rate_limited: "Too many attempts. Please wait a few minutes and try again.",
  invalid_request: "Something went wrong. Please try again.",
  database_unavailable: "The database is not configured, so this cannot run yet.",
  invalid_label: "Give the position a name before adding it.",
  duplicate_label: "Your organization already has a position with that name.",
  not_found: "That unit or position is not part of your organization.",
  seat_occupied: "This seat still has a holder \u2014 release them first.",
  seat_not_enabled: "This position is not enabled for that unit yet.",
  invalid_name: "Give the campus or department a name before adding it.",
  invalid_type: "That unit type is not one you can add here.",
  duplicate_unit_name: "Your organization already has a campus or department by that name.",
  account_not_found: "No active account with that email is in this organization. Check the address, or invite them first.",
  unknown_permission: "That permission does not exist.",
  owner_is_always_admin: "The USG Admin already has every permission.",
  unitary_model: "Only a decentralized student government can add campuses or departments. Your organization's structure is fixed.",
  no_program: "You must attach this submission to a program, or the owner has to add what office will accept it.",
  no_proposal: "That submission no longer exists.",
  not_in_unit: "Your account is not seated in a candidate unit yet, so you cannot submit for one.",
  incomplete_submission: "The owner has not finalized the template for this program yet, so no standalone submission is accepted. Come back once the items are set.",
  unsupported_file_type: "That file type is not accepted here. Choose one of the allowed types for this item.",
  file_too_large: "That file is larger than the 25 MB limit for one file.",
  already_uploaded: "A file is already attached to this item. Replace it to upload a different one.",
  missing_document: "That file has not finished uploading. Upload it again before submitting.",
  incomplete_upload: "That file has not finished uploading. Try uploading it again.",
  offset_mismatch: "The upload was out of step with the server. Wait a moment and upload it again.",
  size_mismatch: "That file did not finish uploading intact. Try it again.",
  not_returned: "Only a submission that was returned can be resubmitted with changes.",
  already_reviewed: "That submission has already been acted on, so it can no longer be reviewed.",
  invalid_title: "Give the request a name of at least 4 characters.",
  invalid_items: "Each line needs a name, a quantity above zero, and a unit cost of zero or more.",
  proposal_not_open: "That proposal has already been decided, so it cannot take a budget any more.",
  already_decided: "This request has already been decided. An approved or rejected request is final.",
  invalid_amount: "The approved amount has to be between zero and the amount that was requested.",
  allocation_exceeded: "That total is above the unit's remaining allocation. Reduce it or ask USG to adjust the allocation.",
  spending_exceeded: "That would put spending above the approved total.",
  period_closed: "That budget period is closed, so it cannot take new requests.",
  invalid_status: "Only an approved budget can record spending.",
  invalid_kind: "Choose a valid budget file category.",
  invalid_file: "That file has not finished uploading for this budget. Upload it again.",
  remark_required: "Write a short note so the officer knows what to change.",
  invalid_dates: "Set a start and end date. The end date cannot come before the start date.",
  pool_exceeded: "That allocation would push the total above the pool. Raise the pool or lower another council.",
  pool_below_allocations: "The pool cannot be smaller than what is already allocated to councils.",
  past_deadline: "Pick a deadline from today onwards. A date already past cannot be worked to.",
  not_your_decision: "Only the USG office marks a task done. You can mark it in progress.",
  // ---- government structure (02960, 02980, 02990)
  //
  // Three of these are not failures but refusals of a specific edit, so the wording
  // has to say what to change rather than that something went wrong: a document with
  // two councils marked as the council is wrong in a way the officer can fix.
  duplicate_committee_key: "Two committees have the same key. Give each one a distinct key.",
  duplicate_position_key: "Two seats in the same committee have the same key. Give each one a distinct key.",
  duplicate_holder: "The same person is listed in more than one seat. Each officer may hold only one seat.",
  self_review: "You cannot review your own structure. Ask the USG office to decide it.",
  awaiting_review: "This structure is already with the USG office for review.",
  already_in_progress: "There is already an open revision of this structure. Finish that one first.",
  no_approved_structure: "There is no approved structure to renew yet.",
  conflict: "This structure was changed somewhere else. Reload their version, or keep yours and save again.",
  invalid_parent: "That seat reports to a position that is missing, or its reporting line loops. Choose another parent.",
  too_many_holders: "That seat has more holders than it allows. Raise the limit or remove a holder.",
  // ---- federated dashboard remodel (03100-03104)
  display_name_invalid: "Use a name of 2 to 80 characters.",
  invalid_identity: "Enter a university name of 2 to 160 characters.",
  wrong_password: "That password is not correct.",
  same_password: "Choose a password you have not used for this account.",
  invalid_theme: "Choose Light, Dark, or Match the system.",
  invalid_accent: "Pick a colour as a six-digit hex value, like #16324f.",
  logo_too_large: "That logo is too large. Choose an image under about 150 KB.",
  missing_start: "Choose the date the deactivation starts.",
  end_before_start: "The end date has to be after the start date.",
  immutable_field: "Email and role cannot be changed here. Use the existing account actions for those.",
  invalid_officer_field: "Keep each profile field under 200 characters.",
  // ---- request module (03110-03115)
  //
  // The distinct-answer failures are worded as instructions, because each one
  // has exactly one fix and the person reading it can apply it directly.
  invalid_requirement: "Give every checklist item a name of at least 2 characters.",
  answer_required: "Attach a file or paste a link before saving your answer.",
  unaccepted_type: "That file type is not accepted for this item. Check the types the office listed.",
  note_required: "Write a short note so the unit knows what to change.",
  task_closed: "This task is closed, so it no longer takes answers or messages.",
  already_closed: "This task has already been closed.",
  already_done: "The office has already marked this unit done.",
  already_submitted: "This task is already waiting for USG review.",
  missing_requirements: "Answer every required item before submitting for review.",
  not_under_review: "This task is not waiting for review, so it cannot be withdrawn.",
  under_review: "This item is already waiting for review.",
  review_started: "USG has already opened this submission, so it can no longer be withdrawn.",
  invalid_body: "Write the resolution clauses in at least 10 characters.",
  invalid_resolution_no: "Enter a resolution number of 80 characters or fewer.",
  invalid_date_passed: "Choose the date the resolution was passed.",
  invalid_summary: "Write a short summary of 10 to 1000 characters.",
  invalid_budget: "Enter a proposed budget of zero or more.",
  extension_pending: "That unit already has a pending extension request for this task.",
  invalid_subject: "Give the request a subject of 4 to 160 characters.",
  invalid_feedback_subject: "Give the feedback a subject of 3 to 160 characters.",
  invalid_message: "Write feedback of at least 10 characters.",
  invalid_cover_letter: "Write a cover letter of at least 10 characters.",
  message_empty: "Write something before sending.",
  message_too_long: "That message is too long. Keep it under 4000 characters.",
  not_your_message: "Only the person who sent this message can unsend it.",
  invalid_reaction: "That reaction is not one of the four available.",
  invalid_narrative: "Write what was accomplished in at least 10 characters.",
  // ---- task lifecycle (SLICE 2A)
  cannot_withdraw: "This submission can no longer be withdrawn.",
  incomplete_review: "Review every required item before sending a decision.",
  not_draft: "Only a draft task can be published or discarded.",
  invalid_highlights: "Keep the highlights under 2000 characters.",
  duplicate_report: "A report for this event has already been filed. Wait for it to be returned before revising it.",
  attachment_not_allowed: "That attachment is not one you can use for this report.",
  event_not_available: "That event can no longer take an accomplishment report.",
  not_assigned: "Only people assigned to this event by the USG can file an accomplishment report.",
  invalid_assignees: "Choose only active accounts from your organization.",
  // ---- feedback forms (03300)
  invalid_form_title: "Enter a form title between 3 and 200 characters.",
  invalid_form_description: "Keep the description under 4,000 characters.",
  invalid_questions: "Check the questions and try again.",
  no_questions: "Add at least one question before opening the form.",
  questions_locked: "Questions cannot change after the first response.",
  form_locked: "Access, identity, and audience cannot change after the form opens.",
  form_not_open: "This form is not accepting responses.",
  invalid_audience: "Choose a valid audience for this form.",
  invalid_answers: "Check the answers and try again.",
  invalid_slug: "This feedback link is not valid.",
  invalid_respondent: "Enter your name, year and section, course, department or campus, and email to continue.",
  responses_exist: "Forms with responses cannot be deleted."
};
function messageFor(reason) {
  if (!reason) return "Something went wrong. Please try again.";
  return RPC_MESSAGES[reason] ?? "Something went wrong. Please try again.";
}
function maskEmail(email) {
  const at = email.indexOf("@");
  if (at <= 0) return "your email";
  return `${email.slice(0, 1)}${"*".repeat(Math.min(6, at - 1))}${email.slice(at)}`;
}

// src/pages/api/auth/login/route.ts
var runtime3 = "nodejs";
var IP_LIMIT3 = 20;
var IP_WINDOW_MS3 = 5 * 6e4;
async function POST2(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }
  const limit = rateLimit(`login:ip:${clientIp(req)}`, IP_LIMIT3, IP_WINDOW_MS3);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: messageFor("rate_limited") },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  const email = body.email?.trim() ?? "";
  const password = body.password ?? "";
  try {
    const res = await callRpc("login_account", {
      p_email: email,
      p_password: password
    });
    if (!res.ok || typeof res.token !== "string") {
      const pending = res.reason === "account_pending";
      return NextResponse.json(
        {
          ok: false,
          code: pending ? "account_pending" : void 0,
          message: messageFor(res.reason)
        },
        { status: pending ? 409 : 401 }
      );
    }
    await setSessionCookie(res.token);
    let welcomeSent = false;
    if (res.welcomeDue === true) {
      try {
        const ctx = await callRpc("welcome_context", {
          p_session_token: res.token
        });
        if (ctx.ok && ctx.due === true) {
          await sendBranded(
            welcomeEmail({
              to: String(ctx.email),
              displayName: String(ctx.displayName ?? ""),
              organizationName: String(ctx.organizationName ?? ""),
              universityName: String(ctx.universityName ?? ""),
              campusName: String(ctx.campusName ?? ""),
              accountKind: ctx.accountKind === "central" ? "central" : "usg"
            })
          );
          await callRpc("mark_welcome_sent", {
            p_session_token: res.token
          });
          welcomeSent = true;
        }
      } catch (mailError) {
        console.error("[login:welcome]", mailError);
      }
    }
    return NextResponse.json({
      ok: true,
      welcomeSent,
      accountKind: res.account?.accountKind ?? "usg"
    });
  } catch (error) {
    console.error("[login]", error);
    return NextResponse.json(
      { ok: false, message: "We could not sign you in right now." },
      { status: 500 }
    );
  }
}

// src/pages/api/auth/logout/route.ts
var route_exports4 = {};
__export(route_exports4, {
  POST: () => POST3,
  runtime: () => runtime4
});
init_rpc();
var runtime4 = "nodejs";
async function POST3() {
  const token = await readSessionToken();
  if (token) {
    try {
      await callRpc("delete_session", { p_token: token });
    } catch (error) {
      console.error("[logout]", error);
    }
  }
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}

// src/pages/api/auth/me/route.ts
var route_exports5 = {};
__export(route_exports5, {
  GET: () => GET2,
  runtime: () => runtime5
});
var runtime5 = "nodejs";
async function GET2() {
  const account = await currentAccount();
  if (!account) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  return NextResponse.json({ ok: true, account });
}

// src/pages/api/auth/register/route.ts
var route_exports6 = {};
__export(route_exports6, {
  POST: () => POST4,
  runtime: () => runtime6
});
init_rpc();
var runtime6 = "nodejs";
var IP_LIMIT4 = 8;
var IP_WINDOW_MS4 = 10 * 6e4;
async function POST4(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }
  const limit = rateLimit(`register:ip:${clientIp(req)}`, IP_LIMIT4, IP_WINDOW_MS4);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: messageFor("rate_limited") },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  const email = body.email?.trim() ?? "";
  const password = body.password ?? "";
  try {
    const created = await callRpc("create_owner_account", {
      p_payload: {
        email,
        password,
        displayName: body.displayName?.trim() ?? "",
        accountKind: body.accountKind === "central" ? "central" : "usg",
        organizationId: body.organizationId ?? null,
        universityName: body.universityName?.trim() ?? "",
        campusName: body.campusName?.trim() ?? ""
      }
    });
    if (!created.ok) {
      return NextResponse.json(
        { ok: false, message: messageFor(created.reason) },
        { status: 400 }
      );
    }
    const verifyToken = typeof created.verifyToken === "string" ? created.verifyToken : "";
    if (!verifyToken) {
      return NextResponse.json(
        { ok: false, message: "We could not start verification. Please try again." },
        { status: 500 }
      );
    }
    try {
      await sendBranded(
        activationEmail({
          to: email,
          organizationName: String(created.organizationName ?? ""),
          campusName: String(created.campusName ?? ""),
          token: verifyToken
        })
      );
    } catch (mailError) {
      console.error("[register:activation-email]", mailError);
      return NextResponse.json({
        ok: true,
        code: "email_failed",
        canResend: true,
        verifyToken,
        email: maskEmail(email),
        organizationName: String(created.organizationName ?? ""),
        message: "Your registration was saved but the email did not send. Use \u201CSend the email again\u201D below."
      });
    }
    return NextResponse.json({
      ok: true,
      verifyToken,
      email: maskEmail(email),
      organizationName: String(created.organizationName ?? "")
    });
  } catch (error) {
    console.error("[register]", error);
    return NextResponse.json(
      { ok: false, message: "We could not finish setting up the account." },
      { status: 500 }
    );
  }
}

// src/pages/api/auth/resend-owner-code/route.ts
var route_exports7 = {};
__export(route_exports7, {
  POST: () => POST5,
  runtime: () => runtime7
});
init_rpc();
var runtime7 = "nodejs";
var IP_LIMIT5 = 6;
var IP_WINDOW_MS5 = 15 * 6e4;
async function POST5(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }
  const limit = rateLimit(`owner:resend:ip:${clientIp(req)}`, IP_LIMIT5, IP_WINDOW_MS5);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: messageFor("rate_limited") },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  const verifyToken = body.verifyToken ?? "";
  try {
    const res = await callRpc("owner_send_activation", {
      p_verify_token: verifyToken
    });
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, message: messageFor(res.reason) },
        { status: res.reason === "too_many_attempts" ? 429 : 400 }
      );
    }
    if (res.alreadyActive === true) {
      return NextResponse.json({
        ok: true,
        alreadyActive: true,
        message: "This account is already active \u2014 sign in with the email and password you set."
      });
    }
    if (res.cooldown === true) {
      return NextResponse.json({
        ok: true,
        code: "resend_denied",
        message: "A fresh activation email is already waiting \u2014 check your inbox and spam. If it still has not arrived, try again in a couple of minutes."
      });
    }
    try {
      await sendBranded(
        activationEmail({
          to: String(res.email),
          organizationName: String(res.organizationName ?? ""),
          campusName: String(res.campusName ?? ""),
          token: verifyToken
        })
      );
    } catch (mailError) {
      console.error("[resend-owner-code]", mailError);
      return NextResponse.json({
        ok: false,
        code: "email_failed",
        message: "The email still did not send. Please try again in a moment."
      });
    }
    return NextResponse.json({ ok: true, email: maskEmail(String(res.email)) });
  } catch (error) {
    console.error("[resend-owner-code]", error);
    return NextResponse.json(
      { ok: false, message: "We could not send a new email." },
      { status: 500 }
    );
  }
}

// src/pages/api/auth/reset-password/route.ts
var route_exports8 = {};
__export(route_exports8, {
  POST: () => POST6,
  runtime: () => runtime8
});
init_rpc();
var runtime8 = "nodejs";
var IP_LIMIT6 = 20;
var IP_WINDOW_MS6 = 5 * 6e4;
async function POST6(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }
  const limit = rateLimit(`password-reset:complete:ip:${clientIp(req)}`, IP_LIMIT6, IP_WINDOW_MS6);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: messageFor("rate_limited") },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  const email = body.email?.trim() ?? "";
  const code = body.code?.replace(/\D/g, "") ?? "";
  const newPassword = body.newPassword ?? "";
  if (code.length !== 6) {
    return NextResponse.json(
      { ok: false, message: "Enter the six-digit code from your email." },
      { status: 400 }
    );
  }
  try {
    const res = await callRpc("complete_password_reset", {
      p_email: email,
      p_code_hash: hmacOtp(code),
      p_new_password: newPassword
    });
    if (!res.ok) {
      const status = res.reason === "rate_limited" ? 429 : res.reason === "too_many_attempts" ? 423 : 400;
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status });
    }
    return NextResponse.json({ ok: true, email: res.email ?? null });
  } catch (error) {
    console.error("[reset-password]", error);
    return NextResponse.json(
      { ok: false, message: "We could not reset your password right now." },
      { status: 500 }
    );
  }
}

// src/pages/api/cron/tick/route.ts
var route_exports9 = {};
__export(route_exports9, {
  GET: () => GET3,
  dynamic: () => dynamic,
  runtime: () => runtime9
});
init_rpc();
var runtime9 = "nodejs";
var dynamic = "force-dynamic";
async function GET3(request) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = request.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ ok: false, message: "Unauthorized." }, { status: 401 });
    }
  }
  const sweep2 = await callRpc("sweep", {});
  if (!sweep2.ok) {
    return NextResponse.json({ ok: false, message: "Sweep failed." }, { status: 500 });
  }
  const { sent, failed } = await drainPendingEmails();
  return NextResponse.json({ ok: true, sweep: sweep2, emailsSent: sent, emailsFailed: failed });
}

// src/pages/api/dev/outbox/route.ts
var route_exports10 = {};
__export(route_exports10, {
  GET: () => GET4,
  runtime: () => runtime10
});
init_rpc();
var runtime10 = "nodejs";
async function GET4() {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ ok: false, message: "Not available." }, { status: 404 });
  }
  try {
    const res = await callRpc("list_outbox", { p_limit: 100 });
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: "Could not load outbox." }, { status: 400 });
    }
    return NextResponse.json({ ok: true, entries: res.entries ?? [] });
  } catch (error) {
    console.error("[dev:outbox]", error);
    return NextResponse.json({ ok: false, message: "Could not load outbox." }, { status: 503 });
  }
}

// src/pages/api/invites/accept/route.ts
var route_exports11 = {};
__export(route_exports11, {
  POST: () => POST7,
  runtime: () => runtime11
});
init_rpc();
var runtime11 = "nodejs";
var OTP_MINUTES2 = 15;
var IP_LIMIT7 = 15;
var IP_WINDOW_MS7 = 10 * 6e4;
async function POST7(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }
  const limit = rateLimit(`invite:accept:ip:${clientIp(req)}`, IP_LIMIT7, IP_WINDOW_MS7);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: messageFor("rate_limited") },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  const token = body.token ?? "";
  const password = body.password ?? "";
  try {
    const accepted = await callRpc("accept_invite", {
      p_token: token,
      p_password: password
    });
    if (!accepted.ok) {
      return NextResponse.json({ ok: false, message: messageFor(accepted.reason) }, { status: 400 });
    }
    const code = otpCode();
    const email = String(accepted.email);
    const stored = await callRpc("set_otp", {
      p_invite_token: token,
      p_otp_hash: hmacOtp(code),
      p_ttl_minutes: OTP_MINUTES2
    });
    if (!stored) {
      return NextResponse.json(
        { ok: false, message: "We could not start verification. Please try again." },
        { status: 500 }
      );
    }
    try {
      await sendBranded(
        otpEmail({
          to: email,
          code,
          organizationName: String(accepted.organizationName ?? ""),
          campusName: String(accepted.campusName ?? ""),
          minutes: OTP_MINUTES2
        })
      );
    } catch (mailError) {
      console.error("[accept:otp-email]", mailError);
      return NextResponse.json({
        ok: false,
        code: "email_failed",
        canResend: true,
        message: "Your password was saved but the code did not send. Use \u201CSend the code again\u201D below."
      });
    }
    return NextResponse.json({
      ok: true,
      email: maskEmail(email),
      campusName: String(accepted.campusName ?? "")
    });
  } catch (error) {
    console.error("[accept]", error);
    return NextResponse.json(
      { ok: false, message: "We could not activate that invitation." },
      { status: 500 }
    );
  }
}

// src/pages/api/invites/cancel/route.ts
var route_exports12 = {};
__export(route_exports12, {
  POST: () => POST8,
  runtime: () => runtime12
});
init_rpc();
var runtime12 = "nodejs";
var IP_LIMIT8 = 60;
var IP_WINDOW_MS8 = 10 * 6e4;
var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function POST8(req) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  let body;
  try {
    body = await req.json() ?? {};
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }
  const inviteId = typeof body.inviteId === "string" ? body.inviteId : "";
  if (!UUID_RE.test(inviteId)) {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }
  const limit = rateLimit(`invite:cancel:ip:${clientIp(req)}`, IP_LIMIT8, IP_WINDOW_MS8);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: messageFor("rate_limited") },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  try {
    const res = await callRpc("revoke_invite", {
      p_session_token: token,
      p_invite_id: inviteId
    });
    if (!res.ok) {
      const status = res.reason === "forbidden" ? 403 : res.reason === "unauthenticated" ? 401 : res.reason === "rate_limited" ? 429 : 400;
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[invites:cancel]", error);
    return NextResponse.json(
      { ok: false, message: "We could not cancel that invitation." },
      { status: 500 }
    );
  }
}

// src/pages/api/invites/probe/route.ts
var route_exports13 = {};
__export(route_exports13, {
  GET: () => GET5,
  runtime: () => runtime13
});
init_rpc();
var runtime13 = "nodejs";
async function GET5(request) {
  const token = new URL(request.url).searchParams.get("token");
  if (!token) {
    return NextResponse.json({ ok: false, message: "This link is no longer valid." }, { status: 400 });
  }
  try {
    const probe = await callRpc("accept_invite_probe", { p_token: token });
    if (!probe.ok) {
      return NextResponse.json({
        ok: false,
        reason: probe.reason,
        message: messageFor(probe.reason)
      });
    }
    const { ok: _probeOk, ...details } = probe;
    return NextResponse.json({ ok: true, ...details });
  } catch (error) {
    console.error("[invites:probe]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/invites/resend/route.ts
var route_exports14 = {};
__export(route_exports14, {
  POST: () => POST9,
  runtime: () => runtime14
});
init_rpc();
var runtime14 = "nodejs";
var IP_LIMIT9 = 20;
var IP_WINDOW_MS9 = 10 * 6e4;
var UUID_RE2 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function POST9(req) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  let body;
  try {
    body = await req.json() ?? {};
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }
  const inviteId = typeof body.inviteId === "string" ? body.inviteId : "";
  if (!UUID_RE2.test(inviteId)) {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }
  const limit = rateLimit(`invite:resend:ip:${clientIp(req)}`, IP_LIMIT9, IP_WINDOW_MS9);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: messageFor("rate_limited") },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  try {
    const account = await currentAccount();
    const res = await callRpc("resend_invite", {
      p_session_token: token,
      p_invite_id: inviteId
    });
    if (!res.ok) {
      const status = res.reason === "forbidden" ? 403 : res.reason === "unauthenticated" ? 401 : res.reason === "rate_limited" ? 429 : 400;
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status });
    }
    try {
      await sendBranded(
        inviteEmail({
          to: String(res.email),
          inviter: account?.displayName ?? "Your student government",
          organizationName: String(res.organizationName ?? ""),
          universityName: String(res.universityName ?? ""),
          campusName: String(res.campusName ?? ""),
          token: String(res.token)
        })
      );
    } catch (mailError) {
      console.error("[invites:resend:mail]", mailError);
      return NextResponse.json({
        ok: false,
        delivered: false,
        code: "delivery_failed",
        email: String(res.email),
        message: "The old link no longer works and the new email could not be sent. Please resend in a moment."
      });
    }
    return NextResponse.json({ ok: true, delivered: true, email: String(res.email) });
  } catch (error) {
    console.error("[invites:resend]", error);
    return NextResponse.json(
      { ok: false, message: "We could not resend that invitation." },
      { status: 500 }
    );
  }
}

// src/pages/api/invites/resend-code/route.ts
var route_exports15 = {};
__export(route_exports15, {
  POST: () => POST10,
  runtime: () => runtime15
});
init_rpc();
var runtime15 = "nodejs";
var OTP_MINUTES3 = 15;
var IP_LIMIT10 = 6;
var IP_WINDOW_MS10 = 15 * 6e4;
async function POST10(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }
  const limit = rateLimit(`invite:resend:ip:${clientIp(req)}`, IP_LIMIT10, IP_WINDOW_MS10);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: messageFor("rate_limited") },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  const token = body.token ?? "";
  try {
    const probe = await callRpc("accept_invite_probe", {
      p_token: token
    });
    if (!probe.ok) {
      return NextResponse.json({ ok: false, message: messageFor(probe.reason) }, { status: 400 });
    }
    const code = otpCode();
    const stored = await callRpc("set_otp", {
      p_invite_token: token,
      p_otp_hash: hmacOtp(code),
      p_ttl_minutes: OTP_MINUTES3
    });
    if (!stored) {
      return NextResponse.json({
        ok: true,
        code: "resend_denied",
        message: "A code is already active for this invitation \u2014 check your inbox and spam. It stays valid for 15 minutes, so the one you were sent still works. If it never arrived, try again after it expires."
      });
    }
    try {
      await sendBranded(
        otpEmail({
          to: String(probe.email),
          code,
          organizationName: String(probe.organizationName ?? ""),
          campusName: String(probe.campusName ?? ""),
          minutes: OTP_MINUTES3
        })
      );
    } catch (mailError) {
      console.error("[resend-code]", mailError);
      return NextResponse.json({
        ok: false,
        code: "email_failed",
        message: "The code still did not send. Please try again in a moment."
      });
    }
    return NextResponse.json({ ok: true, email: maskEmail(String(probe.email)) });
  } catch (error) {
    console.error("[resend-code]", error);
    return NextResponse.json(
      { ok: false, message: "We could not send a new code." },
      { status: 500 }
    );
  }
}

// src/pages/api/invites/route.ts
var route_exports16 = {};
__export(route_exports16, {
  GET: () => GET6,
  POST: () => POST11,
  runtime: () => runtime16
});
init_rpc();
var runtime16 = "nodejs";
var IP_LIMIT11 = 30;
var IP_WINDOW_MS11 = 10 * 6e4;
var UUID_RE3 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
var TREE_UNIT_TYPES = /* @__PURE__ */ new Set(["campus", "college", "department"]);
async function GET6() {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  try {
    const res = await callRpc("list_invites", {
      p_session_token: token
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 403 });
    }
    return NextResponse.json({ ok: true, invites: res.invites ?? [] });
  } catch (error) {
    console.error("[invites:list]", error);
    return NextResponse.json(
      { ok: false, message: "We could not load your invitations." },
      { status: 500 }
    );
  }
}
async function POST11(req) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  let body;
  try {
    body = await req.json() ?? {};
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }
  const unitId = typeof body.unitId === "string" ? body.unitId : "";
  if (unitId !== "" && !UUID_RE3.test(unitId)) {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }
  const limit = rateLimit(`invite:create:ip:${clientIp(req)}`, IP_LIMIT11, IP_WINDOW_MS11);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: messageFor("rate_limited") },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  const account = await currentAccount();
  let targetUnitId = unitId === "" ? null : unitId;
  const campusName = body.campusName?.trim() ?? "";
  if (targetUnitId === null && campusName !== "" && TREE_UNIT_TYPES.has(body.unitType ?? "")) {
    try {
      const created = await callRpc("add_unit", {
        p_session_token: token,
        p_name: campusName,
        p_unit_type: body.unitType
      });
      if (created.ok) {
        targetUnitId = created.unitId ?? null;
      } else if (created.reason === "duplicate_unit_name") {
        return NextResponse.json(
          {
            ok: false,
            reason: created.reason,
            message: `You already have a unit called \u201C${campusName}\u201D. Choose it from the list instead of creating it again.`
          },
          { status: 409 }
        );
      } else if (created.reason !== "unitary_model") {
        return NextResponse.json(
          { ok: false, reason: created.reason, message: messageFor(created.reason) },
          { status: 400 }
        );
      }
    } catch (error) {
      console.error("[invites:resolve-unit]", error);
      return NextResponse.json(
        { ok: false, message: "We could not create that unit. Please try again." },
        { status: 500 }
      );
    }
  }
  try {
    const res = await callRpc("create_invite", {
      p_session_token: token,
      p_email: body.email?.trim() ?? "",
      p_campus_name: campusName,
      p_unit_type: body.unitType ?? "lsg",
      p_unit_id: targetUnitId,
      p_position_id: null
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    }
    const to = String(res.email);
    try {
      await sendBranded(
        inviteEmail({
          to,
          inviter: account?.displayName ?? "Your student government",
          organizationName: String(res.organizationName ?? ""),
          universityName: String(res.universityName ?? ""),
          campusName,
          token: String(res.token)
        })
      );
    } catch (mailError) {
      console.error("[invites:send]", mailError);
      return NextResponse.json({
        ok: false,
        delivered: false,
        code: "delivery_failed",
        email: to,
        message: "The invitation was recorded but the email could not be sent. Ask them to check spam, then resend."
      });
    }
    return NextResponse.json({ ok: true, delivered: true, email: to });
  } catch (error) {
    console.error("[invites:create]", error);
    return NextResponse.json(
      { ok: false, message: "We could not create that invitation." },
      { status: 500 }
    );
  }
}

// src/pages/api/invites/verify-otp/route.ts
var route_exports17 = {};
__export(route_exports17, {
  POST: () => POST12,
  runtime: () => runtime17
});
init_rpc();
var runtime17 = "nodejs";
var IP_LIMIT12 = 20;
var IP_WINDOW_MS12 = 10 * 6e4;
async function POST12(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }
  const limit = rateLimit(`invite:verify-otp:ip:${clientIp(req)}`, IP_LIMIT12, IP_WINDOW_MS12);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: messageFor("rate_limited") },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  const code = (body.code ?? "").replace(/\D/g, "");
  if (code.length !== 6) {
    return NextResponse.json(
      { ok: false, message: "Enter the six-digit code from your email." },
      { status: 400 }
    );
  }
  try {
    const res = await callRpc("verify_otp", {
      p_invite_token: body.token ?? "",
      p_code_hash: hmacOtp(code)
    });
    if (!res.ok) {
      const status = res.reason === "too_many_attempts" ? 429 : 400;
      return NextResponse.json(
        {
          ok: false,
          message: messageFor(res.reason),
          attemptsLeft: res.attemptsLeft
        },
        { status }
      );
    }
    if (res.alreadyActive === true) {
      return NextResponse.json(
        { ok: true, alreadyActive: true, message: "This account is already active." },
        { status: 200 }
      );
    }
    return NextResponse.json({
      ok: true,
      alreadyActive: false,
      campusName: String(res.campusName ?? ""),
      universityName: String(res.universityName ?? "")
    });
  } catch (error) {
    console.error("[verify-otp]", error);
    return NextResponse.json(
      { ok: false, message: "We could not verify that code." },
      { status: 500 }
    );
  }
}

// src/pages/api/locations/route.ts
var route_exports18 = {};
__export(route_exports18, {
  GET: () => GET7,
  runtime: () => runtime18
});
var runtime18 = "nodejs";
var IP_LIMIT13 = 120;
var IP_WINDOW_MS13 = 10 * 6e4;
var CODE_RE = /^[0-9]{9}$/;
var UPSTREAM = "https://psgc.gitlab.io/api";
var CACHE_TTL_MS = 864e5;
var upstreamCache = /* @__PURE__ */ new Map();
function clean(value) {
  return typeof value === "string" ? value.trim() : "";
}
function isCode(value) {
  return CODE_RE.test(value);
}
async function GET7(req) {
  const limit = rateLimit(`locations:read:ip:${clientIp(req)}`, IP_LIMIT13, IP_WINDOW_MS13);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: "Too many location lookups. Try again shortly." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  const url2 = new URL(req.url);
  const level = clean(url2.searchParams.get("level"));
  const region = clean(url2.searchParams.get("region"));
  const province = clean(url2.searchParams.get("province"));
  const city = clean(url2.searchParams.get("city"));
  if (!["regions", "provinces", "cities", "barangays"].includes(level)) {
    return NextResponse.json({ ok: false, message: "Unknown location level." }, { status: 400 });
  }
  let path3;
  switch (level) {
    case "regions":
      path3 = "regions/";
      break;
    case "provinces":
      if (!isCode(region)) {
        return NextResponse.json({ ok: false, message: "Choose a region first." }, { status: 400 });
      }
      path3 = `regions/${region}/provinces/`;
      break;
    case "cities":
      if (province) {
        if (!isCode(province)) {
          return NextResponse.json({ ok: false, message: "Malformed province code." }, { status: 400 });
        }
        path3 = `provinces/${province}/cities-municipalities/`;
      } else {
        if (!isCode(region)) {
          return NextResponse.json({ ok: false, message: "Choose a region first." }, { status: 400 });
        }
        path3 = `regions/${region}/cities-municipalities/`;
      }
      break;
    case "barangays":
      if (!isCode(city)) {
        return NextResponse.json(
          { ok: false, message: "Choose a city or municipality first." },
          { status: 400 }
        );
      }
      path3 = `cities-municipalities/${city}/barangays/`;
      break;
  }
  const upstreamUrl = `${UPSTREAM}/${path3}`;
  const cached = upstreamCache.get(upstreamUrl);
  let rows;
  try {
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      rows = cached.body;
    } else {
      const upstream = await fetch(upstreamUrl, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(1e4)
      });
      if (!upstream.ok) {
        return NextResponse.json(
          { ok: false, message: "The location service is unavailable right now." },
          { status: 502 }
        );
      }
      rows = await upstream.json();
      upstreamCache.set(upstreamUrl, { at: Date.now(), body: rows });
    }
    if (!Array.isArray(rows)) {
      return NextResponse.json(
        { ok: false, message: "The location service returned an unexpected response." },
        { status: 502 }
      );
    }
    const places = rows.flatMap((row) => {
      const item = row;
      const code = clean(item.code);
      const name = clean(item.name);
      return code && name ? [{ code, name }] : [];
    });
    return NextResponse.json({ ok: true, places });
  } catch (error) {
    console.error("[locations:read]", error);
    return NextResponse.json(
      { ok: false, message: "We could not load locations. Try again." },
      { status: 502 }
    );
  }
}

// src/pages/api/notifications/clear/route.ts
var route_exports19 = {};
__export(route_exports19, {
  DELETE: () => DELETE,
  dynamic: () => dynamic2,
  runtime: () => runtime19
});
init_rpc();
var runtime19 = "nodejs";
var dynamic2 = "force-dynamic";
async function DELETE() {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  try {
    const res = await callRpc("clear_notifications", {
      p_session_token: token
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    }
    return NextResponse.json({ ok: true, deleted: Number(res.deleted ?? 0) });
  } catch (error) {
    console.error("[notifications:clear]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/notifications/[id]/delete/route.ts
var route_exports20 = {};
__export(route_exports20, {
  DELETE: () => DELETE2,
  runtime: () => runtime20
});
init_rpc();
var runtime20 = "nodejs";
async function DELETE2(_request, ctx) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const { id } = await ctx.params;
  try {
    const res = await callRpc("delete_notification", {
      p_session_token: token,
      p_notification_id: id
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[notifications:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/notifications/[id]/read/route.ts
var route_exports21 = {};
__export(route_exports21, {
  POST: () => POST13,
  runtime: () => runtime21
});
init_rpc();
var runtime21 = "nodejs";
async function POST13(_request, ctx) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const { id } = await ctx.params;
  try {
    const res = await callRpc("mark_notification_read", {
      p_session_token: token,
      p_notification_id: id
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[notifications:read]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/notifications/read-all/route.ts
var route_exports22 = {};
__export(route_exports22, {
  POST: () => POST14,
  runtime: () => runtime22
});
init_rpc();
var runtime22 = "nodejs";
async function POST14() {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  try {
    const res = await callRpc("mark_all_notifications_read", { p_session_token: token });
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[notifications:read-all]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/ai/chat/route.ts
var route_exports23 = {};
__export(route_exports23, {
  POST: () => POST15,
  dynamic: () => dynamic3,
  runtime: () => runtime23
});
import { z } from "zod";

// src/lib/ai/knowledge.ts
var SHARED = `You are the SmartGov assistant. SmartGov is a centralized governance portal for student governments.
Answer ONLY questions about how SmartGov works: federated and unitary models, USG/LSG or central roles, overview, budget pools, allocations, requests, submissions, events, approvals, reports, notifications, profile, tours, and settings.
If a question is unrelated to SmartGov, refuse politely and redirect to SmartGov topics.
No live data: never claim to know this user's accounts, budgets, messages, events, or numbers. Tell them where in SmartGov to look.
Never invent a button, page, permission, or workflow that is not described here.
Style: answer in at most 3 short sentences. Plain text only \u2014 no markdown, bold, headings, bullets, code, or URLs. Start with the direct answer, then say where to look if needed. Use friendly page names like Overview, Budget, Events, Inbox, or Profile. Do not restate the question.`;
var ROLE = {
  usg: `The caller is a USG officer in a federated organization. They can review submissions, allocate the university budget, approve LSG event proposals and budget requests, broadcast announcements, export reports, and use admin pages.`,
  lsg: `The caller is an LSG officer. They can submit work, request and spend their council's allocation, claim USG-published events, and see their own budget, status, and reports. They cannot approve other councils or broadcast to the whole university.`,
  central: `The caller is a central officer in a unitary organization. There is one council tier, one shared budget, and no local council side. They can invite officers, review work, release budget, decide events, broadcast, and use admin pages for their own organization.`
};
function buildSystemPrompt(role, page) {
  const safePage = (page || "dashboard").replace(/[^a-zA-Z0-9 /-]/g, "").slice(0, 80);
  const roleNote = ROLE[role] ?? ROLE.usg;
  const pageNote = role === "central" ? `The current page is ${safePage}. Describe the one-tier council experience.` : `The current page is ${safePage}. Describe what this role can do on that page.`;
  return `${SHARED}

${roleNote}
${pageNote}`;
}
function tidyAnswer(raw) {
  return raw.replace(/```[\s\S]*?```/g, " ").replace(/^\s{0,3}#{1,6}\s*/gm, "").replace(/\*\*(.*?)\*\*/g, "$1").replace(/__(.*?)__/g, "$1").replace(/`([^`]+)`/g, "$1").replace(/^\s*[-*•]\s+/gm, "").replace(
    /\/app\/([a-z-]+)/gi,
    (_, slug) => slug.split("-").map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(" ")
  ).replace(/\s+/g, " ").trim();
}

// src/lib/ai/openrouter.ts
var DEFAULT_MODEL = "openrouter/free";
var ENDPOINT = "https://openrouter.ai/api/v1/chat/completions";
var AiUnavailableError = class extends Error {
  constructor(message = "AI is temporarily unavailable.") {
    super(message);
    this.name = "AiUnavailableError";
  }
};
async function generateAnswer(input) {
  const key2 = process.env.OPENROUTER_API_KEY;
  if (!key2) throw new AiUnavailableError();
  const model = process.env.OPENROUTER_MODEL || DEFAULT_MODEL;
  const messages = [
    { role: "system", content: input.system },
    ...input.history.slice(-6).map((turn) => ({ role: turn.role, content: turn.content })),
    { role: "user", content: input.question }
  ];
  let response;
  try {
    response = await fetch(ENDPOINT, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key2}`,
        "HTTP-Referer": process.env.NEXT_PUBLIC_SITE_URL || "https://sgov2.vercel.app",
        "X-Title": "SmartGov"
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.3,
        max_tokens: 2048,
        reasoning: { effort: "low", exclude: false }
      })
    });
  } catch (error) {
    console.error(
      "[ai:openrouter] provider request failed",
      error instanceof Error ? error.message : String(error)
    );
    throw new AiUnavailableError();
  }
  if (!response.ok) {
    const detail2 = (await response.text().catch(() => "")).slice(0, 1200);
    console.error(`[ai:openrouter] provider returned ${response.status}`, detail2);
    throw new AiUnavailableError();
  }
  let data;
  try {
    data = await response.json();
  } catch (error) {
    console.error(
      "[ai:openrouter] provider response could not be read",
      error instanceof Error ? error.message : String(error)
    );
    throw new AiUnavailableError();
  }
  const choice = data.choices?.[0];
  const content = choice?.message?.content;
  const text = typeof content === "string" ? content.trim() : Array.isArray(content) ? content.map((part) => part.text ?? "").join("").trim() : "";
  if (!text) {
    console.error(
      "[ai:openrouter] provider returned no answer text",
      JSON.stringify({
        finishReason: choice?.finish_reason ?? "unknown",
        completionTokens: data.usage?.completion_tokens ?? null,
        reasoningTokens: data.usage?.reasoning_tokens ?? null
      })
    );
    throw new AiUnavailableError();
  }
  return text;
}

// src/pages/api/ai/chat/route.ts
var runtime23 = "nodejs";
var dynamic3 = "force-dynamic";
var Body = z.object({
  question: z.string().trim().min(3).max(1e3),
  page: z.string().trim().max(80).optional(),
  history: z.array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(1e3) })).max(6).optional()
});
var cache = /* @__PURE__ */ new Map();
function roleFor(account) {
  if (account.governanceModel === "unitary" || account.accountKind === "central") return "central";
  return account.isUnitAccount ? "lsg" : "usg";
}
async function POST15(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: "Ask a question between 3 and 1000 characters." }, { status: 400 });
  }
  const limit = rateLimit(`ai:chat:${clientIp(request)}`, 20, 10 * 6e4);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: "Too many questions. Try again in a few minutes." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  const account = await currentAccount();
  if (!account) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const role = roleFor(account);
  const page = parsed.data.page ?? "dashboard";
  const normalized = parsed.data.question.toLowerCase().replace(/\s+/g, " ").trim();
  const key2 = `${role}:${page}:${normalized}`;
  const hit = cache.get(key2);
  if (hit && hit.expiresAt > Date.now()) {
    return NextResponse.json({ ok: true, answer: hit.answer, cached: true });
  }
  try {
    const answer = tidyAnswer(
      await generateAnswer({
        system: buildSystemPrompt(role, page),
        question: parsed.data.question,
        history: parsed.data.history ?? []
      })
    );
    if (!answer) throw new Error("AI returned an empty answer.");
    const ttl = Number(process.env.AI_CACHE_TTL_SECONDS ?? 900) || 900;
    cache.set(key2, { answer, expiresAt: Date.now() + ttl * 1e3 });
    return NextResponse.json({ ok: true, answer });
  } catch (error) {
    console.error(
      "[ai:chat] generation failed",
      error instanceof Error ? error.message : String(error)
    );
    return NextResponse.json({ ok: false, message: "AI is temporarily unavailable." }, { status: 503 });
  }
}

// src/pages/api/tour/progress/route.ts
var route_exports24 = {};
__export(route_exports24, {
  GET: () => GET8,
  POST: () => POST16,
  dynamic: () => dynamic4,
  runtime: () => runtime24
});
init_rpc();
import { z as z2 } from "zod";
var runtime24 = "nodejs";
var dynamic4 = "force-dynamic";
var Body2 = z2.object({
  completed: z2.record(z2.string(), z2.string()).default({}),
  dismissed: z2.record(z2.string(), z2.string()).default({}),
  sidebarCollapsed: z2.boolean().optional()
});
var ENTRY_KEY = /^[a-z0-9][a-z0-9-]{0,79}$/;
function recordOf(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const output = {};
  for (const [key2, item] of Object.entries(value)) {
    if (ENTRY_KEY.test(key2) && typeof item === "string") output[key2] = item;
  }
  return output;
}
function validRecord(value) {
  const entries = Object.entries(value);
  return entries.length <= 200 && entries.every(
    ([key2, item]) => ENTRY_KEY.test(key2) && item.length > 0 && item.length <= 40
  );
}
async function GET8() {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({
      ok: true,
      guest: true,
      completed: {},
      dismissed: {},
      sidebarCollapsed: false
    });
  }
  try {
    const res = await callRpc("get_tour_progress", {
      p_session_token: token
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    }
    return NextResponse.json({
      ok: true,
      completed: recordOf(res.completed),
      dismissed: recordOf(res.dismissed),
      sidebarCollapsed: res.sidebarCollapsed === true
    });
  } catch (error) {
    console.error("[tour:progress:get]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function POST16(request) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: true, guest: true });
  }
  const parsed = Body2.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  const completed = recordOf(parsed.data.completed);
  const dismissed = recordOf(parsed.data.dismissed);
  if (!validRecord(completed) || !validRecord(dismissed)) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  try {
    const res = await callRpc("save_tour_progress", {
      p_session_token: token,
      p_completed: completed,
      p_dismissed: dismissed,
      p_sidebar_collapsed: parsed.data.sidebarCollapsed ?? false
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tour:progress:save]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/notifications/route.ts
var route_exports25 = {};
__export(route_exports25, {
  GET: () => GET9,
  POST: () => POST17,
  dynamic: () => dynamic5,
  runtime: () => runtime25
});
init_rpc();
var runtime25 = "nodejs";
var dynamic5 = "force-dynamic";
async function GET9() {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  try {
    const res = await callRpc(
      "list_notifications",
      { p_session_token: token, p_limit: 100 }
    );
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      notifications: res.notifications ?? [],
      unreadCount: res.unreadCount ?? 0
    });
  } catch (error) {
    console.error("[notifications:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function POST17(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const title = (body.title ?? "").trim();
  if (!title) return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  try {
    const res = await callRpc("broadcast_notification", {
      p_session_token: token,
      p_kind: body.kind || "announcement",
      p_title: title,
      p_body: body.body || "",
      p_link: body.link || "/app"
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, notified: res.notified ?? 0 });
  } catch (error) {
    console.error("[notifications:broadcast]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/notifications/unread/route.ts
var route_exports26 = {};
__export(route_exports26, {
  GET: () => GET10,
  runtime: () => runtime26
});
init_rpc();

// src/lib/scheduler.ts
init_rpc();
var lastRun = 0;
var inFlight = null;
function maybeSweep() {
  const now = Date.now();
  if (inFlight || now - lastRun < 6e4) return;
  lastRun = now;
  inFlight = (async () => {
    try {
      await callRpc("sweep", {});
    } catch {
    } finally {
      inFlight = null;
    }
  })();
}

// src/pages/api/notifications/unread/route.ts
var runtime26 = "nodejs";
async function GET10() {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  maybeSweep();
  try {
    const res = await callRpc("unread_notification_count", {
      p_session_token: token
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    }
    return NextResponse.json({ ok: true, count: res.count ?? 0 });
  } catch (error) {
    console.error("[notifications:unread]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/profile/route.ts
var route_exports27 = {};
__export(route_exports27, {
  GET: () => GET11,
  PATCH: () => PATCH,
  dynamic: () => dynamic6,
  runtime: () => runtime27
});
init_rpc();
var runtime27 = "nodejs";
var dynamic6 = "force-dynamic";
function fail(reason, status = 400) {
  return NextResponse.json({ ok: false, message: messageFor(reason) }, { status });
}
async function GET11() {
  const token = await readSessionToken();
  if (!token) return fail("unauthenticated", 401);
  try {
    const profile = await callRpc("get_my_profile", { p_session_token: token });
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
        canChangeCredentials: Boolean(profile.canChangeCredentials)
      },
      roleSide: account?.isUnitAccount ? "lsg" : "usg",
      governanceModel: account?.governanceModel ?? ""
    });
  } catch (error) {
    console.error("[profile:get]", error);
    return fail("retry", 503);
  }
}
async function PATCH(request) {
  const token = await readSessionToken();
  if (!token) return fail("unauthenticated", 401);
  let body;
  try {
    body = await request.json();
  } catch {
    return fail("invalid_request");
  }
  try {
    const profile = await callRpc("get_my_profile", { p_session_token: token });
    if (!profile.ok) return fail(profile.reason ?? "retry");
    if (body.displayName !== void 0) {
      const res = await callRpc("update_my_profile", {
        p_session_token: token,
        p_display_name: body.displayName.trim()
      });
      if (!res.ok) return fail(res.reason ?? "invalid_name");
    }
    const officerKeys = ["fullName", "campusDepartment", "program", "position"];
    if (officerKeys.some((key2) => body[key2] !== void 0)) {
      const res = await callRpc("update_officer_profile", {
        p_session_token: token,
        p_full_name: body.fullName ?? profile.fullName ?? "",
        p_campus_department: body.campusDepartment ?? profile.campusDepartment ?? "",
        p_program: body.program ?? profile.program ?? "",
        p_position: body.position ?? profile.position ?? ""
      });
      if (!res.ok) return fail(res.reason ?? "invalid_officer_field");
    }
    if (body.email !== void 0) {
      if (!profile.canChangeCredentials) return fail("forbidden", 403);
      if (!body.currentPassword) return fail("wrong_password");
      const res = await callRpc("change_my_email", {
        p_session_token: token,
        p_new_email: body.email.trim(),
        p_password: body.currentPassword
      });
      if (!res.ok) return fail(res.reason ?? "invalid_email");
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[profile:patch]", error);
    return fail("retry", 503);
  }
}

// src/pages/api/profile/avatar/route.ts
var route_exports28 = {};
__export(route_exports28, {
  DELETE: () => DELETE3,
  GET: () => GET12,
  POST: () => POST18,
  PUT: () => PUT,
  dynamic: () => dynamic7,
  runtime: () => runtime28
});
import { randomUUID } from "node:crypto";
init_rpc();

// src/lib/documents.ts
var MAX_FILE_BYTES = 10 * 1024 * 1024;
var UPLOAD_CHUNK_BYTES = 2 * 1024 * 1024;
var UUID_RE4 = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function sanitizeFileName(fileName) {
  const base = fileName.replace(/[\\/]/g, "-").replace(/[\u0000-\u001f\u007f]/g, "").replace(/^\.+/, "").trim();
  return base.length > 128 ? base.slice(0, 128) : base;
}
function buildTaskRequirementStoragePath(args) {
  const { organizationId, taskId, requirementId, version, fileName } = args;
  return `${organizationId}/tasks/${taskId}/reqs/v${version}/${requirementId}/${fileName}`;
}
function buildTaskAssignmentStoragePath(args) {
  const { organizationId, taskId, unitId, version, fileName } = args;
  return `${organizationId}/tasks/${taskId}/response/v${version}/${unitId}/${fileName}`;
}

// src/pages/api/profile/avatar/route.ts
var runtime28 = "nodejs";
var dynamic7 = "force-dynamic";
var AVATAR_MAX_BYTES = 25 * 1024 * 1024;
var MIME_EXT = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif"
};
function fail2(reason, status = 400) {
  return NextResponse.json({ ok: false, message: messageFor(reason) }, { status });
}
function readCount(value) {
  if (value === null || !/^\d+$/.test(value)) return null;
  return Number(value);
}
function toBuffer(raw) {
  if (Buffer.isBuffer(raw)) return raw;
  const text = raw.startsWith("\\x") ? raw.slice(2) : raw;
  return Buffer.from(text, "hex");
}
async function GET12() {
  const token = await readSessionToken();
  if (!token) return fail2("unauthenticated", 401);
  try {
    const profile = await callRpc("get_my_profile", {
      p_session_token: token
    });
    if (!profile.ok) return fail2(profile.reason ?? "retry");
    if (!profile.avatarPath) return fail2("not_found", 404);
    const result = await callRpc("get_my_avatar_bytes", {
      p_session_token: token,
      p_storage_path: profile.avatarPath
    });
    if (!result?.data) return fail2("not_found", 404);
    const ext = profile.avatarPath.split(".").pop() ?? "png";
    const mime = Object.entries(MIME_EXT).find(([, value]) => value === ext)?.[0] ?? "image/png";
    return new NextResponse(new Uint8Array(toBuffer(result.data)), {
      headers: { "Content-Type": mime, "Cache-Control": "private, max-age=300" }
    });
  } catch (error) {
    console.error("[avatar:get]", error);
    return fail2("retry", 503);
  }
}
async function POST18(request) {
  const token = await readSessionToken();
  if (!token) return fail2("unauthenticated", 401);
  let body;
  try {
    body = await request.json();
  } catch {
    return fail2("invalid_request");
  }
  try {
    if (body.action === "claim") {
      const account = await currentAccount();
      if (!account) return fail2("unauthenticated", 401);
      const mime = body.mimeType ?? "";
      const ext = MIME_EXT[mime];
      const size = Number(body.sizeBytes ?? 0);
      const name = (body.fileName ?? "").replace(/[\\/]/g, "-").trim();
      if (!ext || !name || !Number.isSafeInteger(size) || size < 1 || size > AVATAR_MAX_BYTES) {
        return fail2(size > AVATAR_MAX_BYTES ? "file_too_large" : "invalid_file_type");
      }
      const storagePath = `avatars/${account.id}/${randomUUID()}.${ext}`;
      const res = await callRpc("claim_avatar_upload", {
        p_session_token: token,
        p_storage_path: storagePath,
        p_original_name: name,
        p_mime_type: mime,
        p_size_bytes: size
      });
      if (!res.ok) return fail2(res.reason ?? "invalid_request");
      return NextResponse.json({ ok: true, storagePath });
    }
    if (body.action === "commit") {
      const storagePath = body.storagePath ?? "";
      if (!storagePath.startsWith("avatars/")) return fail2("invalid_request");
      const res = await callRpc("set_my_avatar", {
        p_session_token: token,
        p_storage_path: storagePath,
        p_mime_type: "image/png",
        p_size_bytes: 1
      });
      if (!res.ok) return fail2(res.reason ?? "invalid_request");
      return NextResponse.json({ ok: true, avatarPath: storagePath });
    }
    return fail2("invalid_request");
  } catch (error) {
    console.error("[avatar:post]", error);
    return fail2("retry", 503);
  }
}
async function PUT(request) {
  const token = await readSessionToken();
  if (!token) return fail2("unauthenticated", 401);
  const storagePath = request.headers.get("x-smartgov-path") ?? "";
  const offset = readCount(request.headers.get("x-smartgov-offset"));
  const total = readCount(request.headers.get("x-smartgov-total"));
  if (!storagePath.startsWith("avatars/") || offset === null || total === null) {
    return fail2("invalid_request");
  }
  if (total < 1 || total > AVATAR_MAX_BYTES) return fail2("file_too_large");
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length === 0 || bytes.length > UPLOAD_CHUNK_BYTES || offset + bytes.length > total) {
    return fail2("invalid_request");
  }
  try {
    const res = await callRpc(
      "write_document_chunk",
      {
        p_session_token: token,
        p_storage_path: storagePath,
        p_offset: offset,
        p_chunk: "\\x" + bytes.toString("hex"),
        p_total_bytes: total
      }
    );
    if (!res.ok) return fail2(res.reason ?? "invalid_request");
    return NextResponse.json({
      ok: true,
      writtenBytes: res.writtenBytes ?? offset + bytes.length,
      complete: res.complete === true
    });
  } catch (error) {
    console.error("[avatar:put]", error);
    return fail2("retry", 503);
  }
}
async function DELETE3() {
  const token = await readSessionToken();
  if (!token) return fail2("unauthenticated", 401);
  try {
    const res = await callRpc("clear_my_avatar", { p_session_token: token });
    if (!res.ok) return fail2(res.reason ?? "retry");
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[avatar:delete]", error);
    return fail2("retry", 503);
  }
}

// src/pages/api/profile/password/request/route.ts
var route_exports29 = {};
__export(route_exports29, {
  POST: () => POST19,
  dynamic: () => dynamic8,
  runtime: () => runtime29
});
init_rpc();
var runtime29 = "nodejs";
var dynamic8 = "force-dynamic";
var OTP_MINUTES4 = 15;
var IP_LIMIT14 = 6;
var IP_WINDOW_MS14 = 15 * 6e4;
async function POST19(request) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const limit = rateLimit(`profile:password:ip:${clientIp(request)}`, IP_LIMIT14, IP_WINDOW_MS14);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: messageFor("rate_limited") },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  try {
    const profile = await callRpc("get_my_profile", { p_session_token: token });
    if (!profile.ok || !profile.canChangeCredentials) {
      return NextResponse.json({ ok: false, message: "This account cannot change credentials." }, { status: 403 });
    }
    const account = await currentAccount();
    const email = profile.email ?? account?.email ?? "";
    if (!email) return NextResponse.json({ ok: false, message: "No email is on file." }, { status: 400 });
    const code = otpCode();
    const started = await callRpc("begin_password_reset", {
      p_email: email,
      p_otp_hash: hmacOtp(code),
      p_ttl_minutes: OTP_MINUTES4
    });
    if (!started) return NextResponse.json({ ok: true });
    const url2 = `${siteUrl()}/login?mode=change-password&email=${encodeURIComponent(email)}&code=${code}`;
    try {
      await sendBranded(passwordChangeEmail({ to: email, code, minutes: OTP_MINUTES4, url: url2 }));
    } catch (mailError) {
      console.error("[profile:password:mail]", mailError instanceof Error ? mailError.message : "mail failed");
      return NextResponse.json({
        ok: true,
        code: "email_failed",
        message: "The email could not be sent. Try again in a moment."
      });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[profile:password:request]", error);
    return NextResponse.json({ ok: false, message: "We could not start that change right now." }, { status: 500 });
  }
}

// src/pages/api/organization/route.ts
var route_exports30 = {};
__export(route_exports30, {
  POST: () => POST20,
  runtime: () => runtime30
});
init_rpc();
var runtime30 = "nodejs";
var IP_LIMIT15 = 12;
var IP_WINDOW_MS15 = 10 * 6e4;
var GOVERNANCE_MODELS = ["federated", "unitary"];
var MEMBER_ROLES = ["usg_officer", "lsg_officer", "council_officer", "advisor"];
var UNIT_TYPES = ["usg", "lsg", "college", "campus", "department", "council"];
async function POST20(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }
  const limit = rateLimit(`organization:ip:${clientIp(req)}`, IP_LIMIT15, IP_WINDOW_MS15);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, message: "Too many organizations created from this connection. Please try again later." },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
    );
  }
  const text = (value) => value?.trim() ?? "";
  const organizationName = text(body.organizationName);
  const academicYear = text(body.academicYear);
  const universityName = text(body.universityName);
  const charterNumber = text(body.charterNumber);
  const officerName = text(body.officerName);
  const officerEmail = text(body.officerEmail);
  const governanceModel = text(body.governanceModel);
  const officerRole = text(body.officerRole);
  const missing = [];
  if (!organizationName) missing.push("organization name");
  if (!academicYear) missing.push("academic year");
  if (!universityName) missing.push("university name");
  if (!charterNumber) missing.push("charter number");
  if (!officerName) missing.push("officer name");
  if (!officerEmail) missing.push("officer email");
  if (missing.length) {
    return NextResponse.json(
      { ok: false, message: `Missing required field(s): ${missing.join(", ")}.` },
      { status: 400 }
    );
  }
  if (!GOVERNANCE_MODELS.includes(governanceModel)) {
    return NextResponse.json(
      { ok: false, message: "Select a governance model to continue." },
      { status: 400 }
    );
  }
  if (!MEMBER_ROLES.includes(officerRole)) {
    return NextResponse.json({ ok: false, message: "Select your role." }, { status: 400 });
  }
  const canInvite = governanceModel === "federated";
  const validOfficerRole = canInvite ? officerRole === "usg_officer" : officerRole === "council_officer" || officerRole === "advisor";
  if (!validOfficerRole) {
    return NextResponse.json(
      { ok: false, message: "Select a role that matches the governance model." },
      { status: 400 }
    );
  }
  const units = (Array.isArray(body.units) ? body.units : []).map((unit) => ({
    name: text(unit?.name),
    type: text(unit?.type ?? unit?.unitType)
  })).filter((unit) => unit.name !== "");
  if (units.some((unit) => !UNIT_TYPES.includes(unit.type))) {
    return NextResponse.json(
      { ok: false, message: "One of the governance units has a type this system does not recognize." },
      { status: 400 }
    );
  }
  try {
    const created = await callRpc("create_organization", {
      p_payload: {
        slug: text(body.slug),
        organizationName,
        description: text(body.description),
        governanceModel,
        academicYear,
        accent: text(body.accent),
        universityName,
        campusName: text(body.campusName),
        college: text(body.college),
        sealName: text(body.sealName),
        charterNumber,
        officerName,
        officerEmail,
        officerRole,
        units
      }
    });
    return NextResponse.json(created);
  } catch (error) {
    console.error("[organization:create]", error);
    return NextResponse.json(
      { ok: false, message: "We could not create your organization." },
      { status: 500 }
    );
  }
}

// src/pages/api/portal/palette/route.ts
var route_exports31 = {};
__export(route_exports31, {
  GET: () => GET13,
  POST: () => POST21,
  dynamic: () => dynamic9,
  runtime: () => runtime31
});
init_rpc();

// src/portal/theme.ts
var PALETTES = ["navy", "slate", "forest", "plum"];
function isPalette(value) {
  return typeof value === "string" && PALETTES.includes(value);
}

// src/pages/api/portal/palette/route.ts
var runtime31 = "nodejs";
var dynamic9 = "force-dynamic";
function fail3(reason, status = 400) {
  return NextResponse.json({ ok: false, message: messageFor(reason) }, { status });
}
async function GET13() {
  const token = await readSessionToken();
  if (!token) return fail3("unauthenticated", 401);
  try {
    const res = await callRpc("get_my_palette", { p_session_token: token });
    if (!res.ok) return fail3(res.reason ?? "retry");
    return NextResponse.json({ ok: true, palette: isPalette(res.palette) ? res.palette : "navy" });
  } catch (error) {
    console.error("[palette:get]", error);
    return fail3("retry", 503);
  }
}
async function POST21(request) {
  const token = await readSessionToken();
  if (!token) return fail3("unauthenticated", 401);
  let body;
  try {
    body = await request.json();
  } catch {
    return fail3("invalid_request");
  }
  if (!isPalette(body.palette)) return fail3("invalid_request");
  try {
    const res = await callRpc("save_my_palette", {
      p_session_token: token,
      p_palette: body.palette
    });
    if (!res.ok) return fail3(res.reason ?? "retry");
    return NextResponse.json({ ok: true, palette: body.palette });
  } catch (error) {
    console.error("[palette:save]", error);
    return fail3("retry", 503);
  }
}

// src/pages/api/portal/session/route.ts
var route_exports32 = {};
__export(route_exports32, {
  GET: () => GET14,
  dynamic: () => dynamic10,
  runtime: () => runtime32
});
init_rpc();

// src/lib/auth/workspace.ts
init_rpc();
async function resolveWorkspaceRole(token) {
  const sessionToken = token ?? await readSessionToken();
  const data = await callRpc("account_workspace_role", {
    p_session_token: sessionToken
  });
  if (!data.ok || data.side !== "usg" && data.side !== "lsg") return null;
  const isUnitAccount = Boolean(data.isUnitAccount);
  return {
    side: data.side === "usg" ? "usg" : "lsg",
    isAdmin: Boolean(data.isAdmin),
    canInvite: !isUnitAccount && Boolean(data.canInvite),
    permissions: Array.isArray(data.permissions) ? data.permissions : [],
    unitId: data.unitId ?? null,
    unitName: data.unitName ?? null,
    accountScope: data.accountScope ?? "",
    accountKind: data.accountKind ?? "",
    isCentral: Boolean(data.isCentral),
    isUnitAccount,
    governanceModel: data.governanceModel ?? null
  };
}

// src/pages/api/portal/session/route.ts
var runtime32 = "nodejs";
var dynamic10 = "force-dynamic";
async function GET14() {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const account = await currentAccount();
  if (!account) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const role = await resolveWorkspaceRole();
  if (!role) {
    return NextResponse.json({ ok: false, message: "Your workspace could not be resolved." }, { status: 403 });
  }
  async function read(fn, args, fallback) {
    try {
      return await callRpc(fn, args);
    } catch (error) {
      console.error(`[portal:session] ${fn} failed`, error);
      return fallback;
    }
  }
  const [dashboard, unitChart, notificationResult] = await Promise.all([
    read(
      "list_dashboard",
      { p_session_token: token },
      {
        ok: false,
        proposals: [],
        documents: [],
        budgets: [],
        tasks: [],
        timeline: [],
        counts: {}
      }
    ),
    read("unit_chart", { p_session_token: token }, { ok: true, units: [] }),
    read(
      "list_notifications",
      { p_session_token: token, p_limit: 50 },
      { ok: true, notifications: [], unreadCount: 0 }
    )
  ]);
  const budget = role.side === "lsg" ? await read(
    "lsg_budget_dashboard",
    { p_session_token: token },
    { ok: false, periods: [] }
  ) : null;
  return NextResponse.json({
    ok: true,
    serverNow: (/* @__PURE__ */ new Date()).toISOString(),
    governanceModel: account.governanceModel ?? "",
    accountKind: account.accountKind ?? "",
    account,
    role,
    dashboard,
    units: unitChart.ok === false ? [] : unitChart.units ?? [],
    notifications: notificationResult.notifications ?? [],
    unreadCount: notificationResult.unreadCount ?? 0,
    budget
  });
}

// src/pages/api/reports/executive/route.ts
var route_exports33 = {};
__export(route_exports33, {
  GET: () => GET15,
  dynamic: () => dynamic11,
  runtime: () => runtime33
});
init_rpc();
var runtime33 = "nodejs";
var dynamic11 = "force-dynamic";
var PENDING = /* @__PURE__ */ new Set(["submitted", "returned"]);
function isCancelled(event) {
  return Boolean(event.cancelledAt) || event.status === "cancelled";
}
function isOnCalendar(event) {
  if (isCancelled(event)) return false;
  if (event.status === "rejected" || event.status === "not_honored" || event.honorStatus === "not_honored") {
    return false;
  }
  return event.status === "honored" || event.honorStatus === "honored";
}
function todayStart() {
  const date = /* @__PURE__ */ new Date();
  date.setHours(0, 0, 0, 0);
  return date;
}
function asNumber(value) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}
function countStatus(proposals, status) {
  return proposals.filter((item) => item.status === status).length;
}
function proposalTotals(proposals) {
  const approved = countStatus(proposals, "approved");
  const rejected = countStatus(proposals, "rejected");
  const pending = proposals.filter((item) => PENDING.has(item.status)).length;
  const returned = countStatus(proposals, "returned");
  const draft = countStatus(proposals, "draft");
  const decided = approved + rejected;
  return {
    proposals: proposals.length,
    approved,
    pending,
    returned,
    rejected,
    draft,
    approvalRate: decided > 0 ? Math.round(approved / decided * 100) : 0
  };
}
function eventTotals(events) {
  const today = todayStart();
  const live = events.filter((event) => !isCancelled(event));
  const calendar = events.filter(isOnCalendar);
  return {
    events: events.length,
    upcomingEvents: calendar.filter(
      (event) => /* @__PURE__ */ new Date(`${event.eventDate.slice(0, 10)}T00:00:00`) >= today
    ).length,
    completedEvents: calendar.filter(
      (event) => /* @__PURE__ */ new Date(`${event.eventDate.slice(0, 10)}T00:00:00`) < today
    ).length,
    cancelledEvents: events.length - live.length
  };
}
async function GET15(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const url2 = new URL(request.url);
  const requestedPeriod = url2.searchParams.get("periodId");
  try {
    const periodsRes = await callRpc("list_budget_periods", {
      p_session_token: token
    });
    if (!periodsRes.ok) {
      return NextResponse.json({ ok: false, message: messageFor(periodsRes.reason) }, { status: 400 });
    }
    const periods = periodsRes.periods ?? [];
    const period = periods.find((item) => item.id === requestedPeriod) ?? periods.find((item) => item.isDefault) ?? periods[0] ?? null;
    const [proposalsRes, eventsRes, unitsRes] = await Promise.all([
      callRpc("list_proposals", { p_session_token: token }),
      callRpc("list_events", { p_session_token: token }),
      callRpc("list_budget_units", {
        p_session_token: token,
        p_period_id: period?.id ?? null
      })
    ]);
    if (!proposalsRes.ok) {
      return NextResponse.json({ ok: false, message: messageFor(proposalsRes.reason) }, { status: 400 });
    }
    if (!eventsRes.ok) {
      return NextResponse.json({ ok: false, message: messageFor(eventsRes.reason) }, { status: 400 });
    }
    const proposals = proposalsRes.proposals ?? [];
    const events = eventsRes.events ?? [];
    const proposalSummary = proposalTotals(proposals);
    const eventSummary = eventTotals(events);
    const generatedAt = (/* @__PURE__ */ new Date()).toISOString();
    const upcoming = events.filter(isOnCalendar).filter((event) => /* @__PURE__ */ new Date(`${event.eventDate.slice(0, 10)}T00:00:00`) >= todayStart()).sort((a, b) => a.eventDate.localeCompare(b.eventDate));
    if (unitsRes.ok) {
      const budgetsRes2 = await callRpc(
        "list_budget_requests_filtered",
        {
          p_session_token: token,
          p_period_id: period?.id ?? null,
          p_campus: null,
          p_unit_type: null,
          p_unit_id: null,
          p_status: null
        }
      );
      if (!budgetsRes2.ok) {
        return NextResponse.json({ ok: false, message: messageFor(budgetsRes2.reason) }, { status: 400 });
      }
      const budgets2 = budgetsRes2.budgets ?? [];
      const units = (unitsRes.units ?? []).filter((unit) => unit.unitType !== "usg");
      const today = todayStart();
      const councils = units.map((unit) => {
        const unitProposals = proposals.filter((item) => item.unitId === unit.unitId);
        const unitEvents = events.filter((event) => event.unitId === unit.unitId && isOnCalendar(event));
        return {
          unitId: unit.unitId,
          unitName: unit.unitName ?? unit.campusName ?? "Council",
          unitType: unit.unitType ?? "lsg",
          campusName: unit.campusName ?? null,
          proposals: unitProposals.length,
          approved: countStatus(unitProposals, "approved"),
          pending: unitProposals.filter((item) => PENDING.has(item.status)).length,
          returned: countStatus(unitProposals, "returned"),
          rejected: countStatus(unitProposals, "rejected"),
          allocated: asNumber(unit.allocated),
          committed: asNumber(unit.committed),
          spent: asNumber(unit.spent),
          remaining: asNumber(unit.remainingAllocation),
          events: unitEvents.length,
          upcomingEvents: unitEvents.filter(
            (event) => /* @__PURE__ */ new Date(`${event.eventDate.slice(0, 10)}T00:00:00`) >= today
          ).length
        };
      });
      const allocated2 = asNumber(period?.allocatedTotal);
      const spent2 = asNumber(period?.spentTotal);
      return NextResponse.json({
        ok: true,
        scope: "organization",
        generatedAt,
        countBasis: "All time",
        periods,
        period,
        totals: {
          ...proposalSummary,
          ...eventSummary,
          budgetTotal: asNumber(period?.totalAmount),
          allocated: allocated2,
          committed: asNumber(period?.committedTotal),
          spent: spent2,
          utilization: allocated2 > 0 ? Math.round(spent2 / allocated2 * 100) : 0,
          requests: budgets2.length,
          pendingRequests: budgets2.filter(
            (item) => item.status === "under_review" || item.status === "submitted"
          ).length
        },
        councils,
        recentProposals: proposals.slice(0, 10),
        proposalRows: proposals,
        upcomingEvents: upcoming.slice(0, 8)
      });
    }
    if (unitsRes.reason !== "forbidden") {
      return NextResponse.json({ ok: false, message: messageFor(unitsRes.reason) }, { status: 400 });
    }
    const [overview, budgetsRes] = await Promise.all([
      callRpc("get_unit_budget_overview", {
        p_session_token: token,
        p_unit_id: null,
        p_period_id: period?.id ?? null
      }),
      callRpc("list_unit_budget_requests", {
        p_session_token: token,
        p_unit_id: null,
        p_period_id: period?.id ?? null
      })
    ]);
    const allocated = asNumber(overview.ok ? overview.allocated : 0);
    const spent = asNumber(overview.ok ? overview.spent : 0);
    const budgets = budgetsRes.ok ? budgetsRes.budgets ?? [] : [];
    return NextResponse.json({
      ok: true,
      scope: "unit",
      generatedAt,
      countBasis: "All time",
      periods,
      period,
      totals: {
        ...proposalSummary,
        ...eventSummary,
        // A council sees its own allocation, never the university-wide pool.
        budgetTotal: allocated,
        allocated,
        committed: asNumber(overview.ok ? overview.committed : 0),
        spent,
        utilization: allocated > 0 ? Math.round(spent / allocated * 100) : 0,
        requests: budgets.length,
        pendingRequests: budgets.filter(
          (item) => item.status === "under_review" || item.status === "submitted"
        ).length
      },
      councils: [],
      recentProposals: proposals.slice(0, 10),
      proposalRows: proposals,
      upcomingEvents: upcoming.slice(0, 8)
    });
  } catch (error) {
    console.error("[reports:executive]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/tasks/[id]/close/route.ts
var route_exports34 = {};
__export(route_exports34, {
  POST: () => POST22,
  runtime: () => runtime34
});
init_rpc();
var runtime34 = "nodejs";
async function POST22(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind === "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { id } = await ctx.params;
  try {
    const res = await callRpc("close_task", {
      p_session_token: token,
      p_task_id: id,
      p_note: ""
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:close]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/tasks/[id]/comments/route.ts
var route_exports35 = {};
__export(route_exports35, {
  DELETE: () => DELETE4,
  GET: () => GET16,
  PATCH: () => PATCH2,
  POST: () => POST23,
  dynamic: () => dynamic12,
  runtime: () => runtime35
});
init_rpc();
var runtime35 = "nodejs";
var dynamic12 = "force-dynamic";
async function GET16(_request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const res = await callRpc("list_task_thread", {
      p_session_token: token,
      p_task_id: id
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    const comments = Array.isArray(res.messages) ? [...res.messages] : [];
    const account = await currentAccount();
    if (account?.accountKind === "lsg") {
      try {
        const own = await callRpc(
          "list_my_private_task_comments",
          { p_session_token: token, p_task_id: id }
        );
        if (own.ok && Array.isArray(own.comments)) comments.push(...own.comments);
      } catch {
      }
    }
    comments.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    return NextResponse.json({ ok: true, comments });
  } catch (error) {
    console.error("[tasks:comments:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function DELETE4(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.messageId) return NextResponse.json({ ok: false, message: "Invalid comment." }, { status: 400 });
  try {
    const res = await callRpc("delete_task_comment", {
      p_session_token: token,
      p_message_id: body.messageId
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:comments:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function PATCH2(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!body.messageId || !text) {
    return NextResponse.json({ ok: false, message: "Invalid comment." }, { status: 400 });
  }
  try {
    const res = await callRpc("edit_task_comment", {
      p_session_token: token,
      p_message_id: body.messageId,
      p_body: text
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:comments:edit]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function POST23(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!text) return NextResponse.json({ ok: false, message: "Write a comment first." }, { status: 400 });
  try {
    const res = await callRpc("post_task_comment", {
      p_session_token: token,
      p_task_id: id,
      p_body: text,
      p_private: body.private === true
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:comments:post]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/tasks/[id]/decide/route.ts
var route_exports36 = {};
__export(route_exports36, {
  POST: () => POST24,
  runtime: () => runtime36
});
init_rpc();
var runtime36 = "nodejs";
async function POST24(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind === "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.unitId || !body.verdict) {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }
  try {
    const res = await callRpc("decide_task_response", {
      p_session_token: token,
      p_task_id: id,
      p_unit_id: body.unitId,
      p_verdict: body.verdict,
      p_note: body.note ?? ""
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, result: res.result });
  } catch (error) {
    console.error("[tasks:decide]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/tasks/[id]/decision/route.ts
var route_exports37 = {};
__export(route_exports37, {
  POST: () => POST25,
  runtime: () => runtime37
});
init_rpc();
var runtime37 = "nodejs";
async function POST25(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind === "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.unitId) return NextResponse.json({ ok: false, message: "No unit selected." }, { status: 400 });
  try {
    const res = await callRpc("send_task_decision", {
      p_session_token: token,
      p_task_id: id,
      p_unit_id: body.unitId,
      p_overall_remark: body.overallRemark ?? ""
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, result: res.result });
  } catch (error) {
    console.error("[tasks:decision]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/tasks/[id]/discard/route.ts
var route_exports38 = {};
__export(route_exports38, {
  POST: () => POST26,
  runtime: () => runtime38
});
init_rpc();
var runtime38 = "nodejs";
async function POST26(_request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind === "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { id } = await ctx.params;
  try {
    const res = await callRpc("discard_task", { p_session_token: token, p_task_id: id });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:discard]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/tasks/[id]/files/route.ts
var route_exports39 = {};
__export(route_exports39, {
  DELETE: () => DELETE5,
  GET: () => GET17,
  PATCH: () => PATCH3,
  POST: () => POST27,
  dynamic: () => dynamic13,
  runtime: () => runtime39
});
init_rpc();
var runtime39 = "nodejs";
var dynamic13 = "force-dynamic";
async function GET17(_request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const res = await callRpc("list_task_response_files", {
      p_session_token: token,
      p_task_id: id
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, files: res.files ?? [] });
  } catch (error) {
    console.error("[tasks:files:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function PATCH3(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.storagePath) return NextResponse.json({ ok: false, message: "Invalid file." }, { status: 400 });
  try {
    const res = await callRpc("update_task_response_file", {
      p_session_token: token,
      p_task_id: id,
      p_storage_path: body.storagePath,
      p_caption: body.caption ?? ""
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:files:edit]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function DELETE5(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.storagePath) return NextResponse.json({ ok: false, message: "Invalid file." }, { status: 400 });
  try {
    const res = await callRpc("delete_task_response_file", {
      p_session_token: token,
      p_task_id: id,
      p_storage_path: body.storagePath
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:files:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function POST27(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.storagePath || !body.originalName || typeof body.sizeBytes !== "number") {
    return NextResponse.json({ ok: false, message: "Invalid file." }, { status: 400 });
  }
  try {
    const res = await callRpc("attach_task_response_file", {
      p_session_token: token,
      p_task_id: id,
      p_storage_path: body.storagePath,
      p_original_name: body.originalName,
      p_mime_type: body.mimeType ?? "",
      p_size_bytes: body.sizeBytes,
      p_caption: body.caption ?? null
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:files:attach]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/tasks/[id]/open/route.ts
var route_exports40 = {};
__export(route_exports40, {
  POST: () => POST28,
  runtime: () => runtime40
});
init_rpc();
var runtime40 = "nodejs";
async function POST28(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind === "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.unitId) return NextResponse.json({ ok: false, message: "No unit selected." }, { status: 400 });
  try {
    const res = await callRpc("mark_task_opened_by_usg", {
      p_session_token: token,
      p_task_id: id,
      p_unit_id: body.unitId
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:open]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/tasks/[id]/post-files/route.ts
var route_exports41 = {};
__export(route_exports41, {
  DELETE: () => DELETE6,
  GET: () => GET18,
  POST: () => POST29,
  dynamic: () => dynamic14,
  runtime: () => runtime41
});
init_rpc();
var runtime41 = "nodejs";
var dynamic14 = "force-dynamic";
async function GET18(_request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const res = await callRpc("list_task_post_files", {
      p_session_token: token,
      p_task_id: id
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, files: res.files ?? [] });
  } catch (error) {
    console.error("[tasks:post-files:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function POST29(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind === "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.storagePath || !body.originalName) {
    return NextResponse.json({ ok: false, message: "Invalid file." }, { status: 400 });
  }
  try {
    const res = await callRpc("attach_task_post_file", {
      p_session_token: token,
      p_task_id: id,
      p_storage_path: body.storagePath,
      p_original_name: body.originalName,
      p_mime_type: body.mimeType ?? "",
      p_size_bytes: typeof body.sizeBytes === "number" ? body.sizeBytes : 0
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:post-files:attach]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function DELETE6(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind === "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.storagePath) {
    return NextResponse.json({ ok: false, message: "Invalid file." }, { status: 400 });
  }
  try {
    const res = await callRpc("delete_task_post_file", {
      p_session_token: token,
      p_task_id: id,
      p_storage_path: body.storagePath
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:post-files:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/tasks/[id]/publish/route.ts
var route_exports42 = {};
__export(route_exports42, {
  POST: () => POST30,
  runtime: () => runtime42
});
init_rpc();
var runtime42 = "nodejs";
async function POST30(_request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind === "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { id } = await ctx.params;
  try {
    const res = await callRpc("publish_task", { p_session_token: token, p_task_id: id });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:publish]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/tasks/[id]/requirements/[reqId]/answer/route.ts
var route_exports43 = {};
__export(route_exports43, {
  POST: () => POST31,
  runtime: () => runtime43
});
init_rpc();
var runtime43 = "nodejs";
async function POST31(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind !== "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { reqId } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const unitId = body.unitId ?? account.unitId;
  if (!unitId) return NextResponse.json({ ok: false, message: "No unit selected." }, { status: 400 });
  try {
    const res = await callRpc("submit_requirement_answer", {
      p_session_token: token,
      p_requirement_id: reqId,
      p_unit_id: unitId,
      p_link_url: body.linkUrl ?? null,
      p_storage_path: body.storagePath ?? null,
      p_original_name: body.originalName ?? null,
      p_mime_type: body.mimeType ?? null,
      p_size_bytes: body.sizeBytes ?? null
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:answer]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/tasks/[id]/requirements/[reqId]/file/route.ts
var route_exports44 = {};
__export(route_exports44, {
  GET: () => GET19,
  runtime: () => runtime44
});
init_rpc();

// src/lib/large-objects.ts
init_server_only();
import { Readable } from "node:stream";
import { Pool as Pool2 } from "pg";
var pool2 = null;
function db() {
  const url2 = process.env.POSTGRES_URL || process.env.DATABASE_URL;
  if (!url2) {
    throw new Error(
      "POSTGRES_URL or DATABASE_URL is not set, so document bytes cannot be read. Check .env.local."
    );
  }
  if (!pool2) {
    pool2 = new Pool2({
      connectionString: url2,
      max: 2,
      ssl: url2.includes("localhost") || url2.includes("127.0.0.1") ? false : { rejectUnauthorized: false }
    });
    pool2.on("error", (error) => {
      console.error("[large-objects] idle client error", error);
    });
  }
  return pool2;
}
function parseOid(value) {
  const asText2 = typeof value === "number" ? String(value) : typeof value === "string" ? value : null;
  if (!asText2 || !/^\d+$/.test(asText2)) return null;
  const oid = Number(asText2);
  return oid > 0 && oid <= 4294967295 ? oid : null;
}
async function readLargeObject(oid) {
  const parsed = parseOid(oid);
  if (parsed === null) throw new Error("That document reference is not valid.");
  const client = await db().connect();
  try {
    const { rows } = await client.query(
      "select lo_get($1::oid) as body",
      [parsed]
    );
    const buffer = rows[0]?.body ?? null;
    if (!buffer || buffer.length === 0) {
      return { stream: Readable.from([]), sizeBytes: 0 };
    }
    return { stream: Readable.from(buffer), sizeBytes: buffer.length };
  } finally {
    client.release();
  }
}
function contentDispositionFor(fileName) {
  const base = fileName.split(/[\\/]/).pop() ?? "document";
  const safe = base.replace(/[^\w .()-]/g, "_").replace(/\s+/g, " ").trim();
  const fallback = safe.length > 0 ? safe.slice(0, 120) : "document";
  return `attachment; filename="${fallback}"`;
}

// src/pages/api/tasks/[id]/requirements/[reqId]/file/route.ts
var runtime44 = "nodejs";
function statusForReason(reason) {
  if (reason === "unauthenticated") return 401;
  if (reason === "rate_limited") return 429;
  if (reason === "forbidden") return 403;
  return 400;
}
async function GET19(req, ctx) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const { reqId } = await ctx.params;
  const url2 = new URL(req.url);
  const unitId = url2.searchParams.get("unitId");
  if (!unitId) {
    return NextResponse.json({ ok: false, message: "Missing unit." }, { status: 400 });
  }
  try {
    const res = await callRpc("get_task_requirement_file", {
      p_session_token: token,
      p_requirement_id: reqId,
      p_unit_id: unitId
    });
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, message: messageFor(res.reason) },
        { status: statusForReason(res.reason) }
      );
    }
    if (res.largeObjectOid === void 0) {
      return NextResponse.json(
        { ok: false, message: messageFor("not_found") },
        { status: 404 }
      );
    }
    const { stream, sizeBytes } = await readLargeObject(res.largeObjectOid);
    return new NextResponse(stream, {
      status: 200,
      headers: {
        "Content-Type": res.mimeType || "application/octet-stream",
        "Content-Length": String(res.sizeBytes ?? sizeBytes),
        "Content-Disposition": contentDispositionFor(res.originalName ?? "document"),
        "Cache-Control": "private, no-store"
      }
    });
  } catch (error) {
    console.error("[tasks:file]", error);
    return NextResponse.json(
      { ok: false, message: "We could not fetch that file." },
      { status: 500 }
    );
  }
}

// src/pages/api/tasks/[id]/requirements/[reqId]/review/route.ts
var route_exports45 = {};
__export(route_exports45, {
  POST: () => POST32,
  runtime: () => runtime45
});
init_rpc();
var runtime45 = "nodejs";
async function POST32(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind === "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { reqId } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.unitId) return NextResponse.json({ ok: false, message: "No unit selected." }, { status: 400 });
  if (!body.verdict) return NextResponse.json({ ok: false, message: "Verdict required." }, { status: 400 });
  try {
    const res = await callRpc("review_requirement_answer", {
      p_session_token: token,
      p_requirement_id: reqId,
      p_unit_id: body.unitId,
      p_verdict: body.verdict,
      p_note: body.note ?? ""
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, verdict: res.verdict });
  } catch (error) {
    console.error("[tasks:review]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/tasks/[id]/route.ts
var route_exports46 = {};
__export(route_exports46, {
  DELETE: () => DELETE7,
  GET: () => GET20,
  PATCH: () => PATCH4,
  dynamic: () => dynamic15,
  runtime: () => runtime46
});
init_rpc();
var runtime46 = "nodejs";
var dynamic15 = "force-dynamic";
function isUsg(account) {
  return Boolean(account && account.accountKind !== "lsg");
}
async function GET20(_request, ctx) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const account = await currentAccount();
  if (!account) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const { id } = await ctx.params;
  try {
    const res = await callRpc("task_detail", {
      p_session_token: token,
      p_task_id: id
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    }
    if (!isUsg(account)) {
      try {
        const list = await callRpc("list_unit_tasks", {
          p_session_token: token,
          p_status: null,
          p_due_from: null,
          p_due_to: null,
          p_overdue: false,
          p_search: null
        });
        let openedByUsgAt = null;
        if (Array.isArray(list)) {
          const row = list.find(
            (r) => r?.task_id === id || r?.taskId === id
          );
          openedByUsgAt = row?.opened_by_usg_at ?? row?.openedByUsgAt ?? null;
        }
        if (openedByUsgAt) {
          const task = res.task ?? {};
          task.openedByUsgAt = openedByUsgAt;
          res.task = task;
          res.openedByUsgAt = openedByUsgAt;
          if (Array.isArray(res.assignments)) {
            res.assignments = res.assignments.map((a) => {
              if (a.unitId === account.unitId || a.mine === true) {
                return { ...a, openedByUsgAt };
              }
              return a;
            });
          }
        }
      } catch {
      }
    }
    return NextResponse.json(res);
  } catch (error) {
    console.error("[tasks:detail]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function DELETE7(_request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || !isUsg(account)) {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { id } = await ctx.params;
  try {
    const res = await callRpc("delete_task_post", {
      p_session_token: token,
      p_task_id: id
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function PATCH4(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || !isUsg(account)) {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (typeof body.title !== "string" || body.title.trim().length < 1) {
    return NextResponse.json({ ok: false, message: "A title is required." }, { status: 400 });
  }
  try {
    const res = await callRpc("update_task_post", {
      p_session_token: token,
      p_task_id: id,
      p_title: body.title.trim(),
      p_details: typeof body.details === "string" ? body.details : "",
      p_due_date: body.dueDate || null
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:patch]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/tasks/[id]/stage/route.ts
var route_exports47 = {};
__export(route_exports47, {
  POST: () => POST33,
  runtime: () => runtime47
});
init_rpc();
var runtime47 = "nodejs";
async function POST33(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind === "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.unitId || !body.stage) {
    return NextResponse.json({ ok: false, message: "Invalid request." }, { status: 400 });
  }
  try {
    const res = await callRpc("set_task_stage", {
      p_session_token: token,
      p_task_id: id,
      p_unit_id: body.unitId,
      p_stage: body.stage
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:stage]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/tasks/[id]/submit/route.ts
var route_exports48 = {};
__export(route_exports48, {
  POST: () => POST34,
  runtime: () => runtime48
});
init_rpc();
var runtime48 = "nodejs";
async function POST34(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind !== "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const unitId = body.unitId ?? account.unitId;
  if (!unitId) return NextResponse.json({ ok: false, message: "No unit selected." }, { status: 400 });
  try {
    const res = await callRpc("submit_for_review", {
      p_session_token: token,
      p_task_id: id,
      p_unit_id: unitId
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, submittedAt: res.submitted_at, late: res.late });
  } catch (error) {
    console.error("[tasks:submit]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/tasks/[id]/withdraw/route.ts
var route_exports49 = {};
__export(route_exports49, {
  POST: () => POST35,
  runtime: () => runtime49
});
init_rpc();
var runtime49 = "nodejs";
async function POST35(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const account = await currentAccount();
  if (!account || account.accountKind !== "lsg") {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const unitId = body.unitId ?? account.unitId;
  if (!unitId) return NextResponse.json({ ok: false, message: "No unit selected." }, { status: 400 });
  try {
    const res = await callRpc("withdraw_submission", {
      p_session_token: token,
      p_task_id: id,
      p_unit_id: unitId,
      p_reason: body.reason ?? ""
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[tasks:withdraw]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/tasks/route.ts
var route_exports50 = {};
__export(route_exports50, {
  GET: () => GET21,
  POST: () => POST36,
  dynamic: () => dynamic16,
  runtime: () => runtime50
});
init_rpc();
var runtime50 = "nodejs";
var dynamic16 = "force-dynamic";
function isUsg2(account) {
  return Boolean(account && account.accountKind !== "lsg");
}
async function GET21(request) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const account = await currentAccount();
  if (!account) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const url2 = new URL(request.url);
  try {
    if (isUsg2(account)) {
      const res2 = await callRpc("list_tasks", {
        p_session_token: token
      });
      if (!res2.ok) {
        return NextResponse.json({ ok: false, message: messageFor(res2.reason) }, { status: 400 });
      }
      const rows = Array.isArray(res2.tasks) ? res2.tasks : [];
      const tasks = rows.map((row) => {
        const assignments = Array.isArray(row?.assignments) ? row.assignments : [];
        const submitted = assignments.filter(
          (a) => !["draft", "pending"].includes(String(a?.status ?? "").toLowerCase())
        ).length;
        return {
          ...row,
          doneUnits: submitted,
          totalUnits: assignments.length || Number(row?.totalUnits ?? 0)
        };
      });
      return NextResponse.json({ ok: true, scope: res2.scope ?? "organization", tasks });
    }
    const status = url2.searchParams.get("status") ?? "";
    const dueFrom = url2.searchParams.get("dueFrom");
    const dueTo = url2.searchParams.get("dueTo");
    const overdue = url2.searchParams.get("overdue") === "true";
    const search = url2.searchParams.get("search") ?? "";
    const res = await callRpc("list_unit_tasks", {
      p_session_token: token,
      p_status: status || null,
      p_due_from: dueFrom || null,
      p_due_to: dueTo || null,
      p_overdue: overdue,
      p_search: search || null
    });
    if (Array.isArray(res)) {
      return NextResponse.json({ ok: true, tasks: res });
    }
    if (res && typeof res === "object" && "ok" in res && !res.ok) {
      return NextResponse.json(
        { ok: false, message: messageFor(res.reason) },
        { status: 400 }
      );
    }
    return NextResponse.json({ ok: true, tasks: Array.isArray(res) ? res : [] });
  } catch (error) {
    console.error("[tasks:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function POST36(request) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const account = await currentAccount();
  if (!account || !isUsg2(account)) {
    return NextResponse.json({ ok: false, message: "Your account is not allowed to do that." }, { status: 403 });
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Invalid request body." }, { status: 400 });
  }
  const unitIds = Array.isArray(body.unitIds) ? body.unitIds : null;
  if (!unitIds || unitIds.length === 0) {
    return NextResponse.json({ ok: false, message: "Choose at least one unit." }, { status: 400 });
  }
  for (const u of unitIds) {
    if (typeof u !== "string" || !/^[0-9a-f-]{36}$/i.test(u)) {
      return NextResponse.json({ ok: false, message: "Choose valid units." }, { status: 400 });
    }
  }
  const requirements = Array.isArray(body.requirements) ? body.requirements : [];
  try {
    const res = await callRpc(
      "create_task_draft",
      {
        p_session_token: token,
        p_title: String(body.title ?? ""),
        p_details: String(body.details ?? ""),
        p_due_date: body.dueDate ?? null,
        p_due_time: body.dueTime ?? null,
        p_due_timezone: body.dueTimezone ?? null,
        p_priority: body.priority ?? "normal",
        p_auto_close: Boolean(body.autoClose),
        p_unit_ids: unitIds,
        p_requirements: requirements
      }
    );
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    }
    return NextResponse.json({ ok: true, taskId: res.taskId, assignedUnits: res.assignedUnits, requirements: res.requirements });
  } catch (error) {
    console.error("[tasks:create]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/surveys/route.ts
var route_exports51 = {};
__export(route_exports51, {
  GET: () => GET22,
  POST: () => POST37,
  dynamic: () => dynamic17,
  runtime: () => runtime51
});
init_rpc();

// src/lib/surveys/access.ts
function normalizeAccessMode(mode) {
  const value = (mode ?? "").trim();
  if (value === "email_list") return "email_otp";
  if (value === "email_otp" || value === "authenticated" || value === "public") return value;
  return "public";
}

// src/pages/api/surveys/route.ts
var runtime51 = "nodejs";
var dynamic17 = "force-dynamic";
async function GET22() {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  try {
    const res = await callRpc("list_surveys", { p_session_token: token });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, surveys: res.surveys ?? [] });
  } catch (error) {
    console.error("[surveys:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function POST37(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.title || !body.title.trim()) {
    return NextResponse.json({ ok: false, message: "Give the survey a title." }, { status: 400 });
  }
  try {
    const res = await callRpc("create_survey", {
      p_session_token: token,
      p_title: body.title.trim(),
      p_description: body.description ?? "",
      p_access_mode: normalizeAccessMode(body.accessMode),
      p_allowed_emails: body.allowedEmails ?? [],
      p_response_limit: body.responseLimit ?? null,
      p_deadline: body.deadline ?? null
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, surveyId: res.surveyId });
  } catch (error) {
    console.error("[surveys:create]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/surveys/[id]/route.ts
var route_exports52 = {};
__export(route_exports52, {
  DELETE: () => DELETE8,
  GET: () => GET23,
  PATCH: () => PATCH5,
  dynamic: () => dynamic18,
  runtime: () => runtime52
});
init_rpc();
var runtime52 = "nodejs";
var dynamic18 = "force-dynamic";
async function GET23(_request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const res = await callRpc("get_survey", {
      p_session_token: token,
      p_survey_id: id,
      p_access_email: null,
      p_access_proof: null
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    const canDelete = await callRpc("can_delete_survey", { p_session_token: token, p_survey_id: id }).catch(() => false);
    return NextResponse.json({ ...res, canDelete: Boolean(canDelete) });
  } catch (error) {
    console.error("[surveys:get]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function PATCH5(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.title || !body.title.trim()) {
    return NextResponse.json({ ok: false, message: "Give the survey a title." }, { status: 400 });
  }
  try {
    const res = await callRpc("update_survey", {
      p_session_token: token,
      p_survey_id: id,
      p_title: body.title.trim(),
      p_description: body.description ?? "",
      p_access_mode: normalizeAccessMode(body.accessMode),
      p_allowed_emails: body.allowedEmails ?? [],
      p_response_limit: body.responseLimit ?? null,
      p_deadline: body.deadline ?? null
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[surveys:update]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function DELETE8(_request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const res = await callRpc("delete_survey", { p_session_token: token, p_survey_id: id });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[surveys:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/surveys/[id]/questions/route.ts
var route_exports53 = {};
__export(route_exports53, {
  POST: () => POST38,
  dynamic: () => dynamic19,
  runtime: () => runtime53
});
init_rpc();
var runtime53 = "nodejs";
var dynamic19 = "force-dynamic";
async function POST38(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.title || !body.title.trim()) {
    return NextResponse.json({ ok: false, message: "Give the question a title." }, { status: 400 });
  }
  try {
    if (body.section === "identity") {
      const res2 = await callRpc("add_survey_field", {
        p_session_token: token,
        p_survey_id: id,
        p_title: body.title.trim(),
        p_field_type: body.qtype ?? "short_text",
        p_required: body.required ?? false,
        p_order_index: body.orderIndex ?? 0
      });
      if (!res2.ok) return NextResponse.json({ ok: false, message: messageFor(res2.reason) }, { status: 400 });
      return NextResponse.json({ ok: true, questionId: res2.questionId });
    }
    const res = await callRpc("add_survey_question", {
      p_session_token: token,
      p_survey_id: id,
      p_qtype: body.qtype ?? "short_text",
      p_title: body.title.trim(),
      p_description: body.description ?? "",
      p_required: body.required ?? false,
      p_options: body.options ?? [],
      p_scale_min: body.scaleMin ?? null,
      p_scale_max: body.scaleMax ?? null,
      p_scale_label_low: body.scaleLabelLow ?? null,
      p_scale_label_high: body.scaleLabelHigh ?? null,
      p_order_index: body.orderIndex ?? 0,
      p_show_if: body.showIf ?? null
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, questionId: res.questionId });
  } catch (error) {
    console.error("[surveys:question:add]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/surveys/[id]/questions/[qid]/route.ts
var route_exports54 = {};
__export(route_exports54, {
  DELETE: () => DELETE9,
  PATCH: () => PATCH6,
  dynamic: () => dynamic20,
  runtime: () => runtime54
});
init_rpc();
var runtime54 = "nodejs";
var dynamic20 = "force-dynamic";
async function PATCH6(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { qid } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.title || !body.title.trim()) {
    return NextResponse.json({ ok: false, message: "Give the question a title." }, { status: 400 });
  }
  try {
    const res = await callRpc("update_survey_question", {
      p_session_token: token,
      p_question_id: qid,
      p_qtype: body.qtype ?? "short_text",
      p_title: body.title.trim(),
      p_description: body.description ?? "",
      p_required: body.required ?? false,
      p_options: body.options ?? [],
      p_scale_min: body.scaleMin ?? null,
      p_scale_max: body.scaleMax ?? null,
      p_scale_label_low: body.scaleLabelLow ?? null,
      p_scale_label_high: body.scaleLabelHigh ?? null,
      p_order_index: body.orderIndex ?? 0,
      p_show_if: body.showIf ?? null
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[surveys:question:update]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function DELETE9(_request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { qid } = await ctx.params;
  try {
    const res = await callRpc("delete_survey_question", { p_session_token: token, p_question_id: qid });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[surveys:question:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/surveys/[id]/status/route.ts
var route_exports55 = {};
__export(route_exports55, {
  POST: () => POST39,
  dynamic: () => dynamic21,
  runtime: () => runtime55
});
init_rpc();
var runtime55 = "nodejs";
var dynamic21 = "force-dynamic";
async function POST39(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const action = body.action === "close" ? "close" : "publish";
  try {
    const res = await callRpc(action === "close" ? "close_survey" : "publish_survey", {
      p_session_token: token,
      p_survey_id: id
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, status: action === "close" ? "closed" : "open" });
  } catch (error) {
    console.error("[surveys:status]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/surveys/[id]/results/route.ts
var route_exports56 = {};
__export(route_exports56, {
  GET: () => GET24,
  dynamic: () => dynamic22,
  runtime: () => runtime56
});
init_rpc();
var runtime56 = "nodejs";
var dynamic22 = "force-dynamic";
async function GET24(_request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const [summary, rows] = await Promise.all([
      callRpc("survey_results", { p_session_token: token, p_survey_id: id }),
      callRpc("list_survey_responses", { p_session_token: token, p_survey_id: id })
    ]);
    if (!summary.ok) return NextResponse.json({ ok: false, message: messageFor(summary.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      totalResponses: summary.totalResponses ?? 0,
      questions: summary.questions ?? [],
      responses: rows.ok ? rows.responses ?? [] : []
    });
  } catch (error) {
    console.error("[surveys:results]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/surveys/[id]/export/route.ts
var route_exports57 = {};
__export(route_exports57, {
  GET: () => GET25,
  dynamic: () => dynamic23,
  runtime: () => runtime57
});
init_rpc();

// src/lib/surveys/xlsx.ts
import JSZip from "jszip";
function esc2(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function col(index) {
  let n = index;
  let out = "";
  while (n >= 0) {
    out = String.fromCharCode(65 + n % 26) + out;
    n = Math.floor(n / 26) - 1;
  }
  return out;
}
function cell(ref, value, styleId) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return `<c r="${ref}" s="${styleId}"><v>${value}</v></c>`;
  }
  return `<c r="${ref}" s="${styleId}" t="inlineStr"><is><t xml:space="preserve">${esc2(String(value ?? ""))}</t></is></c>`;
}
function sheetXml(spec) {
  const lastCol = col(Math.max(0, spec.header.length - 1));
  const lastRow = spec.rows.length + 1;
  const widths = spec.header.map((h, i) => {
    const sample = spec.rows.reduce((max, r) => Math.max(max, String(r[i] ?? "").length), h.length);
    return `<col min="${i + 1}" max="${i + 1}" width="${Math.min(60, Math.max(12, sample + 4))}" customWidth="1"/>`;
  }).join("");
  const headerCells = spec.header.map((h, i) => cell(`${col(i)}1`, h, 1)).join("");
  const bodyRows = spec.rows.map((row, r) => {
    const idx = r + 2;
    const cells = row.map((value, c) => cell(`${col(c)}${idx}`, value, 0)).join("");
    return `<row r="${idx}">${cells}</row>`;
  }).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
<cols>${widths}</cols>
<sheetData><row r="1">${headerCells}</row>${bodyRows}</sheetData>
<autoFilter ref="A1:${lastCol}${lastRow}"/>
</worksheet>`;
}
var STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF16324F"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;
async function buildXlsx(spec) {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`);
  zip.file("_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`);
  zip.file("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="${esc2(spec.name.slice(0, 30) || "Responses")}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`);
  zip.file("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`);
  zip.file("xl/styles.xml", STYLES);
  zip.file("xl/worksheets/sheet1.xml", sheetXml(spec));
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

// src/pages/api/surveys/[id]/export/route.ts
var runtime57 = "nodejs";
var dynamic23 = "force-dynamic";
function asText(value) {
  if (value === null || value === void 0) return "";
  if (Array.isArray(value)) return value.map((v) => String(v)).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
async function GET25(_request, ctx) {
  const token = await readSessionToken();
  if (!token) return new Response("Sign in to continue.", { status: 401 });
  const { id } = await ctx.params;
  try {
    const [detail2, rows] = await Promise.all([
      callRpc("get_survey", {
        p_session_token: token,
        p_survey_id: id,
        p_access_email: null,
        p_access_proof: null
      }),
      callRpc("list_survey_responses", {
        p_session_token: token,
        p_survey_id: id
      })
    ]);
    if (!detail2.ok) return new Response("Survey not found.", { status: 404 });
    const questions = (detail2.questions ?? []).slice().sort((a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0));
    const responses = rows.ok ? rows.responses ?? [] : [];
    const header = ["#", "Respondent email", "Submitted at", ...questions.map((q) => q.title)];
    const body = responses.map((r, index) => [
      index + 1,
      r.respondentEmail ?? "",
      r.submittedAt ? new Date(r.submittedAt).toLocaleString("en-PH") : "",
      ...questions.map((q) => asText(r.answers?.[q.id]))
    ]);
    const buffer = await buildXlsx({
      name: "Responses",
      header,
      rows: body
    });
    const safe = String(detail2.survey?.title ?? "survey").replace(/[^A-Za-z0-9 _-]/g, "").trim() || "survey";
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${safe} responses.xlsx"`,
        "Cache-Control": "no-store"
      }
    });
  } catch (error) {
    console.error("[surveys:export]", error);
    return new Response("Could not build the spreadsheet.", { status: 503 });
  }
}

// src/pages/api/surveys/[id]/viewers/route.ts
var route_exports58 = {};
__export(route_exports58, {
  GET: () => GET26,
  POST: () => POST40,
  dynamic: () => dynamic24,
  runtime: () => runtime58
});
init_rpc();
var runtime58 = "nodejs";
var dynamic24 = "force-dynamic";
async function GET26(_request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  await ctx.params;
  try {
    const res = await callRpc("list_org_accounts", { p_session_token: token });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    const accounts = (res.accounts ?? []).filter((a) => a.accountKind !== "owner");
    return NextResponse.json({ ok: true, accounts });
  } catch (error) {
    console.error("[surveys:viewers:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function POST40(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  try {
    const res = await callRpc("update_survey_viewers", {
      p_session_token: token,
      p_survey_id: id,
      p_viewer_ids: body.viewerIds ?? []
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[surveys:viewers:set]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/public/surveys/[id]/route.ts
var route_exports59 = {};
__export(route_exports59, {
  GET: () => GET27,
  POST: () => POST41,
  dynamic: () => dynamic25,
  runtime: () => runtime59
});
init_rpc();
var runtime59 = "nodejs";
var dynamic25 = "force-dynamic";
async function GET27(request, ctx) {
  const { id } = await ctx.params;
  const url2 = new URL(request.url);
  const email = url2.searchParams.get("email") ?? "";
  const proof = url2.searchParams.get("proof") ?? url2.searchParams.get("invite") ?? "";
  const token = await readSessionToken();
  try {
    const res = await callRpc("get_survey", {
      p_session_token: token,
      p_survey_id: id,
      p_access_email: email || null,
      p_access_proof: proof || null
    });
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  } catch (error) {
    console.error("[public:survey:get]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function POST41(request, ctx) {
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const token = await readSessionToken();
  try {
    if (body.action === "invite") {
      const email = (body.email ?? "").trim().toLowerCase();
      const res2 = await callRpc("create_survey_invite", {
        p_survey_id: id,
        p_email: email
      });
      if (res2.ok && res2.token) {
        const survey = res2.survey ?? {};
        const origin = new URL(request.url).origin;
        const url2 = `${origin}/survey/${id}?invite=${String(res2.token)}`;
        try {
          await sendBranded(
            surveyInviteEmail({
              to: email,
              surveyTitle: survey.title ?? "Survey",
              surveyDescription: survey.description ?? "",
              url: url2
            })
          );
        } catch (error) {
          console.error("[public:survey:invite-mail]", error);
          return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
        }
      }
      return NextResponse.json(res2, { status: res2.ok ? 200 : 400 });
    }
    if (body.action === "otp") {
      const res2 = await callRpc("create_survey_otp", {
        p_survey_id: id,
        p_email: (body.email ?? "").trim().toLowerCase()
      });
      return NextResponse.json(res2, { status: res2.ok ? 200 : 400 });
    }
    if (body.action === "verify") {
      const res2 = await callRpc("verify_survey_otp", {
        p_survey_id: id,
        p_email: (body.email ?? "").trim().toLowerCase(),
        p_code: (body.code ?? "").trim()
      });
      return NextResponse.json(res2, { status: res2.ok ? 200 : 400 });
    }
    const res = await callRpc("submit_survey_response", {
      p_session_token: token,
      p_survey_id: id,
      p_access_email: (body.email ?? "").trim().toLowerCase() || null,
      p_answers: body.answers ?? {},
      p_access_proof: body.proof || null
    });
    return NextResponse.json(res, { status: res.ok ? 200 : 400 });
  } catch (error) {
    console.error("[public:survey:post]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/survey-requests/route.ts
var route_exports60 = {};
__export(route_exports60, {
  GET: () => GET28,
  POST: () => POST42,
  dynamic: () => dynamic26,
  runtime: () => runtime60
});
init_rpc();
var runtime60 = "nodejs";
var dynamic26 = "force-dynamic";
async function GET28() {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  try {
    const res = await callRpc("list_survey_requests", {
      p_session_token: token
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, requests: res.requests ?? [], isOwner: Boolean(res.isOwner) });
  } catch (error) {
    console.error("[survey-requests:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function POST42(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  try {
    const res = await callRpc("create_survey_request", {
      p_session_token: token,
      p_title: body.title ?? "",
      p_reason: body.reason ?? "",
      p_scope: body.scope ?? ""
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, requestId: res.requestId });
  } catch (error) {
    console.error("[survey-requests:create]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/survey-requests/[id]/route.ts
var route_exports61 = {};
__export(route_exports61, {
  GET: () => GET29,
  PATCH: () => PATCH7,
  dynamic: () => dynamic27,
  runtime: () => runtime61
});
init_rpc();
var runtime61 = "nodejs";
var dynamic27 = "force-dynamic";
async function GET29(_request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const res = await callRpc("get_survey_request", {
      p_session_token: token,
      p_request_id: id
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json(res);
  } catch (error) {
    console.error("[survey-requests:get]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function PATCH7(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  try {
    const res = await callRpc("update_survey_request", {
      p_session_token: token,
      p_request_id: id,
      p_title: body.title ?? "",
      p_reason: body.reason ?? "",
      p_scope: body.scope ?? ""
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[survey-requests:update]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/survey-requests/[id]/files/route.ts
var route_exports62 = {};
__export(route_exports62, {
  DELETE: () => DELETE10,
  POST: () => POST43,
  dynamic: () => dynamic28,
  runtime: () => runtime62
});
init_rpc();
var runtime62 = "nodejs";
var dynamic28 = "force-dynamic";
async function POST43(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.storagePath || !body.originalName || typeof body.sizeBytes !== "number") {
    return NextResponse.json({ ok: false, message: "Invalid file." }, { status: 400 });
  }
  try {
    const res = await callRpc("attach_survey_request_file", {
      p_session_token: token,
      p_request_id: id,
      p_storage_path: body.storagePath,
      p_original_name: body.originalName,
      p_mime_type: body.mimeType ?? "",
      p_size_bytes: body.sizeBytes
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[survey-requests:files:attach]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function DELETE10(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.storagePath) return NextResponse.json({ ok: false, message: "Invalid file." }, { status: 400 });
  try {
    const res = await callRpc("delete_survey_request_file", {
      p_session_token: token,
      p_request_id: id,
      p_storage_path: body.storagePath
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[survey-requests:files:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/survey-requests/[id]/stage/route.ts
var route_exports63 = {};
__export(route_exports63, {
  POST: () => POST44,
  dynamic: () => dynamic29,
  runtime: () => runtime63
});
init_rpc();
var runtime63 = "nodejs";
var dynamic29 = "force-dynamic";
async function POST44(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const rpc = body.action === "decision" ? "start_survey_request_decision" : "start_survey_request_review";
  try {
    const res = await callRpc(rpc, { p_session_token: token, p_request_id: id });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[survey-requests:stage]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/survey-requests/[id]/decision/route.ts
var route_exports64 = {};
__export(route_exports64, {
  POST: () => POST45,
  dynamic: () => dynamic30,
  runtime: () => runtime64
});
init_rpc();
var runtime64 = "nodejs";
var dynamic30 = "force-dynamic";
async function POST45(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  try {
    const res = await callRpc("decide_survey_request", {
      p_session_token: token,
      p_request_id: id,
      p_approve: Boolean(body.approve),
      p_note: body.note ?? ""
    });
    if (!res.ok) {
      const message = res.reason === "note_required" ? "Add a reason before denying." : messageFor(res.reason);
      return NextResponse.json({ ok: false, message }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[survey-requests:decision]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/survey-requests/[id]/link/route.ts
var route_exports65 = {};
__export(route_exports65, {
  POST: () => POST46,
  dynamic: () => dynamic31,
  runtime: () => runtime65
});
init_rpc();
var runtime65 = "nodejs";
var dynamic31 = "force-dynamic";
async function POST46(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.surveyId) return NextResponse.json({ ok: false, message: "Invalid survey." }, { status: 400 });
  try {
    const res = await callRpc("link_survey_request", {
      p_session_token: token,
      p_request_id: id,
      p_survey_id: body.surveyId
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[survey-requests:link]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/units/route.ts
var route_exports66 = {};
__export(route_exports66, {
  GET: () => GET30,
  dynamic: () => dynamic32,
  runtime: () => runtime66
});
init_rpc();
var runtime66 = "nodejs";
var dynamic32 = "force-dynamic";
async function GET30() {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const account = await currentAccount();
  if (!account) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  try {
    const res = await callRpc("unit_chart", {
      p_session_token: token
    });
    if (!res || !res.ok) {
      return NextResponse.json(
        { ok: false, message: messageFor(res?.reason) },
        { status: 403 }
      );
    }
    const units = (res.units ?? []).filter((unit) => unit && unit.unitType !== "usg").map((unit) => ({ id: unit.id, name: unit.name, unitType: unit.unitType }));
    return NextResponse.json({ units });
  } catch (error) {
    console.error("[units:list]", error);
    return NextResponse.json(
      { ok: false, message: messageFor("retry") },
      { status: 503 }
    );
  }
}

// src/pages/api/uploads/route.ts
var route_exports67 = {};
__export(route_exports67, {
  POST: () => POST47
});
init_rpc();
function fail4(reason, status = 400) {
  return NextResponse.json({ ok: false, message: messageFor(reason) }, { status });
}
function okWith(body, status = 200) {
  return NextResponse.json({ ok: true, ...body }, { status });
}
function readCount2(value) {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) {
    return value;
  }
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return null;
}
async function handleChunk(req, token) {
  const path3 = req.headers.get("x-smartgov-path");
  const offsetHeader = req.headers.get("x-smartgov-offset");
  const totalHeader = req.headers.get("x-smartgov-total");
  if (!path3 || offsetHeader === null || !totalHeader) {
    return fail4("invalid_request");
  }
  const offset = readCount2(offsetHeader);
  const total = readCount2(totalHeader);
  if (offset === null || total === null) return fail4("invalid_request");
  if (total < 1 || total > MAX_FILE_BYTES) return fail4("file_too_large");
  const bytes = Buffer.from(await req.arrayBuffer());
  if (bytes.length === 0) return fail4("invalid_request");
  if (offset + bytes.length > total) return fail4("invalid_request");
  if (bytes.length > UPLOAD_CHUNK_BYTES) return fail4("file_too_large");
  const result = await callRpc(
    "write_document_chunk",
    {
      p_session_token: token,
      p_storage_path: path3,
      p_offset: offset,
      p_chunk: "\\x" + bytes.toString("hex"),
      p_total_bytes: total
    }
  );
  if (!result.ok) return fail4(result.reason ?? "retry");
  return okWith({ writtenBytes: result.writtenBytes, complete: result.complete === true });
}
async function resolveUnitId(token) {
  try {
    const res = await callRpc(
      "my_unit",
      { p_session_token: token }
    );
    if (typeof res.unitId === "string" && res.unitId) return res.unitId;
    if (typeof res.unit?.id === "string" && res.unit.id) return res.unit.id;
    if (typeof res.id === "string" && res.id) return res.id;
  } catch {
    return "";
  }
  return "";
}
async function handleJson(req, token) {
  let body;
  try {
    body = await req.json();
  } catch {
    return fail4("invalid_request");
  }
  const action = body.action;
  const storagePath = typeof body.storagePath === "string" ? body.storagePath : null;
  if (action === "abort") {
    if (!storagePath) return fail4("invalid_request");
    const result = await callRpc("discard_document_upload", {
      p_session_token: token,
      p_storage_path: storagePath
    });
    return okWith({ aborted: result.ok === true });
  }
  if (action === "claim") {
    const fileName = typeof body.fileName === "string" ? sanitizeFileName(body.fileName) : "";
    const sizeBytes = readCount2(body.sizeBytes);
    const taskId = typeof body.taskId === "string" ? body.taskId : "";
    const requirementId = typeof body.requirementId === "string" ? body.requirementId : "";
    const version = readCount2(body.version);
    const target = body.target === "task_assignment" ? "task_assignment" : body.target === "task_requirement" ? "task_requirement" : null;
    if (!target || !fileName || sizeBytes === null) return fail4("invalid_request");
    if (sizeBytes < 1 || sizeBytes > MAX_FILE_BYTES) return fail4(sizeBytes < 1 ? "invalid_request" : "file_too_large");
    if (version === null || version < 1 || version > 50) return fail4("invalid_request");
    if (!UUID_RE4.test(taskId)) return fail4("invalid_request");
    const account = await currentAccount();
    if (!account?.organizationId) return fail4("no_organization", 403);
    if (target === "task_requirement") {
      if (!UUID_RE4.test(requirementId)) return fail4("invalid_request");
      const path4 = buildTaskRequirementStoragePath({
        organizationId: account.organizationId,
        taskId,
        requirementId,
        version,
        fileName
      });
      const result2 = await callRpc(
        "claim_task_requirement_upload",
        {
          p_session_token: token,
          p_storage_path: path4,
          p_original_name: fileName,
          p_mime_type: typeof body.mimeType === "string" ? body.mimeType : "",
          p_size_bytes: sizeBytes
        }
      );
      if (!result2.ok) return fail4(result2.reason ?? "retry");
      return okWith({ storagePath: result2.storagePath ?? path4, writtenBytes: result2.writtenBytes ?? 0 });
    }
    let unitId = typeof body.unitId === "string" ? body.unitId : "";
    if (!UUID_RE4.test(unitId)) {
      unitId = await resolveUnitId(token);
    }
    if (!UUID_RE4.test(unitId)) return fail4("invalid_request");
    const path3 = buildTaskAssignmentStoragePath({
      organizationId: account.organizationId,
      taskId,
      unitId,
      version,
      fileName
    });
    const result = await callRpc(
      "claim_task_assignment_upload",
      {
        p_session_token: token,
        p_storage_path: path3,
        p_original_name: fileName,
        p_mime_type: typeof body.mimeType === "string" ? body.mimeType : "",
        p_size_bytes: sizeBytes
      }
    );
    if (!result.ok) return fail4(result.reason ?? "retry");
    return okWith({ storagePath: result.storagePath ?? path3, writtenBytes: result.writtenBytes ?? 0 });
  }
  if (action === "commit") {
    const actualBytes = readCount2(body.actualBytes);
    if (!storagePath || actualBytes === null) return fail4("invalid_request");
    const result = await callRpc("confirm_document_upload", {
      p_session_token: token,
      p_storage_path: storagePath,
      p_actual_bytes: actualBytes
    });
    if (!result.ok) return fail4(result.reason ?? "retry");
    return okWith({ storagePath, actualBytes });
  }
  return fail4("invalid_request");
}
async function POST47(req) {
  const token = await readSessionToken();
  if (!token) return fail4("unauthenticated", 401);
  try {
    return req.headers.get("x-smartgov-offset") !== null ? await handleChunk(req, token) : await handleJson(req, token);
  } catch (error) {
    console.error("document upload failed", error);
    return fail4("retry", 503);
  }
}

// src/pages/api/events/route.ts
var route_exports68 = {};
__export(route_exports68, {
  GET: () => GET31,
  POST: () => POST48,
  dynamic: () => dynamic33,
  runtime: () => runtime67
});
init_rpc();
var runtime67 = "nodejs";
var dynamic33 = "force-dynamic";
async function GET31() {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  try {
    const res = await callRpc("list_events", { p_session_token: token });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, events: res.events ?? [] });
  } catch (error) {
    console.error("[events:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function POST48(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (title.length < 3) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_title") }, { status: 400 });
  }
  if (!body.eventDate) {
    return NextResponse.json({ ok: false, message: "Pick a date for the event." }, { status: 400 });
  }
  try {
    const res = await callRpc("create_event_v2", {
      p_session_token: token,
      p_title: title,
      p_description: typeof body.description === "string" ? body.description.trim() : "",
      p_event_date: body.eventDate,
      p_event_time: body.eventTime || null,
      p_timezone: body.timezone || "Asia/Manila",
      p_venue: typeof body.venue === "string" ? body.venue.trim() : "",
      p_scope: body.scope || "university",
      p_unit_ids: Array.isArray(body.unitIds) ? body.unitIds.filter(Boolean) : [],
      p_unit_types: Array.isArray(body.unitTypes) ? body.unitTypes.filter(Boolean) : [],
      p_files: Array.isArray(body.files) ? body.files : [],
      p_link_request: body.linkRequest || null,
      p_claim_note: body.claimNote || null
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, id: res.id });
  } catch (error) {
    console.error("[events:create]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/events/[id]/route.ts
var route_exports69 = {};
__export(route_exports69, {
  DELETE: () => DELETE11,
  PATCH: () => PATCH8,
  dynamic: () => dynamic34,
  runtime: () => runtime68
});
init_rpc();
var runtime68 = "nodejs";
var dynamic34 = "force-dynamic";
async function PATCH8(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (title.length < 3) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_title") }, { status: 400 });
  }
  if (!body.eventDate) {
    return NextResponse.json({ ok: false, message: "Pick a date for the event." }, { status: 400 });
  }
  try {
    const res = await callRpc("update_event", {
      p_session_token: token,
      p_event_id: id,
      p_title: title,
      p_description: typeof body.description === "string" ? body.description.trim() : "",
      p_event_date: body.eventDate,
      p_event_time: body.eventTime || null,
      p_timezone: body.timezone || "Asia/Manila",
      p_venue: typeof body.venue === "string" ? body.venue.trim() : ""
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[events:update]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function DELETE11(_request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const res = await callRpc("delete_event", {
      p_session_token: token,
      p_event_id: id
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[events:delete]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/events/[id]/decision/route.ts
var route_exports70 = {};
__export(route_exports70, {
  POST: () => POST49,
  dynamic: () => dynamic35,
  runtime: () => runtime69
});
init_rpc();
var runtime69 = "nodejs";
var dynamic35 = "force-dynamic";
async function POST49(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const decision = body.decision === "honored" || body.decision === "approve" ? "honored" : body.decision === "not_honored" || body.decision === "deny" ? "not_honored" : "";
  if (!decision) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  if (decision === "not_honored" && (body.note ?? "").trim().length < 3) {
    return NextResponse.json({ ok: false, message: "Write a reason for denying this event." }, { status: 400 });
  }
  try {
    const res = await callRpc("decide_event", {
      p_session_token: token,
      p_event_id: id,
      p_decision: decision,
      p_note: (body.note ?? "").trim()
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, honorStatus: res.honorStatus ?? decision });
  } catch (error) {
    console.error("[events:decision]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/events/[id]/cancel/route.ts
var route_exports71 = {};
__export(route_exports71, {
  POST: () => POST50,
  dynamic: () => dynamic36,
  runtime: () => runtime70
});
init_rpc();
var runtime70 = "nodejs";
var dynamic36 = "force-dynamic";
async function POST50(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const reason = (body.reason ?? "").trim();
  if (reason.length < 3) {
    return NextResponse.json({ ok: false, message: "Write a short reason for cancelling." }, { status: 400 });
  }
  try {
    const res = await callRpc("cancel_event", {
      p_session_token: token,
      p_event_id: id,
      p_reason: reason
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[events:cancel]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/events/[id]/budget/route.ts
var route_exports72 = {};
__export(route_exports72, {
  GET: () => GET32,
  POST: () => POST51,
  dynamic: () => dynamic37,
  runtime: () => runtime71
});
init_rpc();
var runtime71 = "nodejs";
var dynamic37 = "force-dynamic";
function isPeriodClosed(error) {
  const text = error instanceof Error ? error.message : String(error);
  return /period_closed/i.test(text);
}
function failure(error, context) {
  console.error(`[${context}]`, error);
  if (isPeriodClosed(error)) {
    return NextResponse.json({ ok: false, message: messageFor("period_closed") }, { status: 400 });
  }
  return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
}
async function GET32(_request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  try {
    const list = await callRpc("list_budgets", { p_session_token: token });
    if (!list.ok) {
      return NextResponse.json({ ok: false, message: messageFor(list.reason) }, { status: 400 });
    }
    const match = (list.budgets ?? []).find((budget) => budget.eventId === id);
    if (!match?.id) return NextResponse.json({ ok: true, request: null });
    const detail2 = await callRpc("budget_detail", {
      p_session_token: token,
      p_budget_id: match.id
    });
    if (!detail2.ok) {
      return NextResponse.json({ ok: false, message: messageFor(detail2.reason) }, { status: 400 });
    }
    const items = Array.isArray(detail2.items) ? detail2.items : [];
    return NextResponse.json({
      ok: true,
      request: {
        id: detail2.id ?? match.id,
        eventId: detail2.eventId ?? id,
        eventTitle: detail2.eventTitle ?? null,
        eventDate: detail2.eventDate ?? null,
        title: detail2.title ?? "",
        justification: detail2.justification ?? null,
        status: detail2.status ?? null,
        unitId: detail2.unitId ?? null,
        unitName: detail2.unitName ?? null,
        requestedTotal: Number(detail2.requestedTotal ?? 0),
        approvedTotal: detail2.approvedTotal ?? null,
        decisionRemark: detail2.decisionRemark ?? null,
        createdAt: detail2.createdAt ?? null,
        items
      }
    });
  } catch (error) {
    return failure(error, "events:budget:get");
  }
}
async function POST51(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const title = (body.title ?? "").trim();
  if (title.length < 4) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_title") }, { status: 400 });
  }
  const items = (Array.isArray(body.items) ? body.items : []).map((item) => ({
    label: String(item.label ?? "").trim(),
    quantity: Number(item.quantity ?? 0),
    unit_cost: Number(item.unitCost ?? item.unit_cost ?? 0)
  })).filter((item) => item.label && Number.isFinite(item.quantity) && item.quantity > 0 && Number.isFinite(item.unit_cost) && item.unit_cost >= 0);
  if (items.length === 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_items") }, { status: 400 });
  }
  try {
    const role = await resolveWorkspaceRole(token);
    if (!role) {
      return NextResponse.json({ ok: false, message: "Your workspace could not be resolved." }, { status: 403 });
    }
    const rpcName = role.side === "usg" ? "public_submit_event_budget" : "submit_event_budget";
    const res = await callRpc(rpcName, {
      p_session_token: token,
      p_event_id: id,
      p_title: title,
      p_justification: (body.justification ?? "").trim(),
      p_items: items
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      budgetId: res.id ?? res.budgetId,
      requestedTotal: res.requestedTotal,
      eventId: res.eventId ?? id
    });
  } catch (error) {
    return failure(error, "events:budget");
  }
}

// src/pages/api/overview/route.ts
var route_exports73 = {};
__export(route_exports73, {
  GET: () => GET33,
  dynamic: () => dynamic38,
  runtime: () => runtime72
});
init_rpc();
var runtime72 = "nodejs";
var dynamic38 = "force-dynamic";
function todayStart2() {
  const date = /* @__PURE__ */ new Date();
  date.setHours(0, 0, 0, 0);
  return date;
}
function isCancelled2(event) {
  return Boolean(event.cancelledAt) || event.status === "cancelled";
}
function isPendingProposal(status) {
  return status === "submitted" || status === "returned";
}
function isPendingRequest(status) {
  return status === "under_review" || status === "submitted";
}
function asNumber2(value) {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}
async function GET33(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const url2 = new URL(request.url);
  const requestedPeriod = url2.searchParams.get("periodId");
  try {
    const periodsRes = await callRpc("list_budget_periods", {
      p_session_token: token
    });
    if (!periodsRes.ok) {
      return NextResponse.json({ ok: false, message: messageFor(periodsRes.reason) }, { status: 400 });
    }
    const periods = periodsRes.periods ?? [];
    const period = periods.find((item) => item.id === requestedPeriod) ?? periods.find((item) => item.isDefault) ?? periods[0] ?? null;
    const [proposalsRes, eventsRes, unitsRes, notificationsRes] = await Promise.all([
      callRpc("list_proposals", { p_session_token: token }),
      callRpc("list_events", { p_session_token: token }),
      callRpc("list_budget_units", {
        p_session_token: token,
        p_period_id: period?.id ?? null
      }),
      // The RPC returns `count`; older callers looked for `unreadCount`.
      callRpc("unread_notification_count", {
        p_session_token: token
      })
    ]);
    if (!proposalsRes.ok) return NextResponse.json({ ok: false, message: messageFor(proposalsRes.reason) }, { status: 400 });
    if (!eventsRes.ok) return NextResponse.json({ ok: false, message: messageFor(eventsRes.reason) }, { status: 400 });
    const proposals = proposalsRes.proposals ?? [];
    const events = eventsRes.events ?? [];
    const unreadCount = notificationsRes.ok ? asNumber2(notificationsRes.count) : 0;
    const today = todayStart2();
    const upcoming = events.filter((event) => !isCancelled2(event)).filter((event) => /* @__PURE__ */ new Date(`${event.eventDate.slice(0, 10)}T00:00:00`) >= today).sort((a, b) => a.eventDate.localeCompare(b.eventDate));
    if (unitsRes.ok) {
      const budgetsRes = await callRpc(
        "list_budget_requests_filtered",
        {
          p_session_token: token,
          p_period_id: period?.id ?? null,
          p_campus: null,
          p_unit_type: null,
          p_unit_id: null,
          p_status: null
        }
      );
      if (!budgetsRes.ok) {
        return NextResponse.json({ ok: false, message: messageFor(budgetsRes.reason) }, { status: 400 });
      }
      const units = (unitsRes.units ?? []).filter((unit) => unit.unitType !== "usg");
      const councils = units.map((unit) => {
        const unitProposals = proposals.filter((item) => item.unitId === unit.unitId);
        return {
          unitId: unit.unitId,
          unitName: unit.unitName ?? unit.campusName ?? "Council",
          unitType: unit.unitType ?? "lsg",
          campusName: unit.campusName ?? null,
          proposals: unitProposals.length,
          approved: unitProposals.filter((item) => item.status === "approved").length,
          pending: unitProposals.filter((item) => isPendingProposal(item.status)).length,
          allocated: asNumber2(unit.allocated),
          spent: asNumber2(unit.spent),
          remaining: asNumber2(unit.remainingAllocation)
        };
      });
      const budgets2 = budgetsRes.budgets ?? [];
      const allocated2 = asNumber2(period?.allocatedTotal);
      return NextResponse.json({
        ok: true,
        scope: "organization",
        periods,
        period,
        totals: {
          proposals: proposals.length,
          approved: proposals.filter((item) => item.status === "approved").length,
          pending: proposals.filter((item) => isPendingProposal(item.status)).length,
          events: events.length,
          upcomingEvents: upcoming.length,
          budgetTotal: asNumber2(period?.totalAmount),
          allocated: allocated2,
          spent: asNumber2(period?.spentTotal),
          utilization: allocated2 > 0 ? Math.round(asNumber2(period?.spentTotal) / allocated2 * 100) : 0,
          requests: budgets2.length,
          pendingRequests: budgets2.filter((item) => isPendingRequest(item.status)).length,
          unreadNotifications: unreadCount
        },
        councils,
        upcomingEvents: upcoming.slice(0, 5),
        recentProposals: proposals.slice(0, 5)
      });
    }
    if (unitsRes.reason !== "forbidden") {
      return NextResponse.json({ ok: false, message: messageFor(unitsRes.reason) }, { status: 400 });
    }
    const [lsgBudgetRes, budgetRequestsRes] = await Promise.all([
      callRpc("lsg_budget_dashboard", { p_session_token: token }),
      callRpc("list_unit_budget_requests", {
        p_session_token: token,
        p_unit_id: null,
        p_period_id: period?.id ?? null
      })
    ]);
    if (!lsgBudgetRes.ok) {
      return NextResponse.json({ ok: false, message: messageFor(lsgBudgetRes.reason) }, { status: 400 });
    }
    const ownProposals = proposals.filter((item) => item.status !== "draft");
    const allocated = asNumber2(lsgBudgetRes.allocated);
    const spent = asNumber2(lsgBudgetRes.spent ?? lsgBudgetRes.totalSpent);
    const budgets = budgetRequestsRes.ok ? budgetRequestsRes.budgets ?? [] : [];
    return NextResponse.json({
      ok: true,
      scope: "unit",
      periods,
      period,
      totals: {
        proposals: ownProposals.length,
        approved: ownProposals.filter((item) => item.status === "approved").length,
        pending: ownProposals.filter((item) => isPendingProposal(item.status)).length,
        events: events.length,
        upcomingEvents: upcoming.length,
        budgetTotal: allocated,
        allocated,
        spent,
        utilization: allocated > 0 ? Math.round(spent / allocated * 100) : 0,
        requests: asNumber2(lsgBudgetRes.requestCount ?? budgets.length),
        pendingRequests: budgets.filter((item) => isPendingRequest(item.status)).length,
        unreadNotifications: unreadCount
      },
      councils: [],
      upcomingEvents: upcoming.slice(0, 5),
      recentProposals: ownProposals.slice(0, 5)
    });
  } catch (error) {
    console.error("[overview]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/audit/route.ts
var route_exports74 = {};
__export(route_exports74, {
  GET: () => GET34,
  dynamic: () => dynamic39,
  runtime: () => runtime73
});
init_rpc();
var runtime73 = "nodejs";
var dynamic39 = "force-dynamic";
function summarize(detail2) {
  if (!detail2 || typeof detail2 !== "object") return "";
  const parts = [];
  for (const [key2, value] of Object.entries(detail2)) {
    if (value === null || value === void 0 || value === "") continue;
    if (typeof value === "object") continue;
    const label = key2.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
    parts.push(`${label}: ${String(value)}`);
  }
  return parts.join(" \xB7 ");
}
async function GET34(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const url2 = new URL(request.url);
  const limit = Number(url2.searchParams.get("limit") ?? 200);
  try {
    const res = await callRpc("list_audit_log", {
      p_session_token: token,
      p_limit: Number.isFinite(limit) ? Math.min(Math.max(limit, 1), 500) : 200
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    const auditLog = (res.entries ?? []).map((entry) => {
      const scope = (entry.actorScope ?? "").toLowerCase();
      const actorRole = !scope || scope === "owner" || scope === "usg" || scope === "central" ? "usg_president" : "lsg_president";
      const actorLabel = !scope || scope === "central" ? "Central" : scope === "owner" || scope === "usg" ? "USG" : "LSG";
      return {
        id: entry.id,
        actorId: entry.actorId ?? "",
        actorName: entry.actorName ?? entry.actorEmail ?? (actorLabel === "Central" ? "Central system" : "Unknown"),
        actorRole,
        actorLabel,
        action: entry.action,
        entityType: entry.targetType ?? "unknown",
        entityId: entry.targetId ?? "",
        summary: summarize(entry.detail),
        createdAt: entry.createdAt
      };
    });
    return NextResponse.json({ ok: true, auditLog });
  } catch (error) {
    console.error("[audit:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/compliance/route.ts
var route_exports75 = {};
__export(route_exports75, {
  GET: () => GET35,
  dynamic: () => dynamic40,
  runtime: () => runtime74
});
init_rpc();
var runtime74 = "nodejs";
var dynamic40 = "force-dynamic";
var PENDING2 = /* @__PURE__ */ new Set(["submitted", "returned"]);
function clamp(value) {
  return Math.max(0, Math.min(100, Math.round(value)));
}
function daysSince(iso) {
  if (!iso) return 0;
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return 0;
  return Math.max(0, Math.floor((Date.now() - then) / 864e5));
}
function buildRow(input) {
  const { unitId, name, shortName, campus, proposals, tasks, budget } = input;
  const approved = proposals.filter((item) => item.status === "approved").length;
  const rejected = proposals.filter((item) => item.status === "rejected").length;
  const pending = proposals.filter((item) => PENDING2.has(item.status));
  const decided = approved + rejected;
  const approvalRate = decided > 0 ? approved / decided * 100 : 100;
  let proposalOverdue = 0;
  for (const item of pending) proposalOverdue = Math.max(proposalOverdue, daysSince(item.createdAt) - 14);
  const assignments = tasks.flatMap(
    (task) => (task.assignments ?? []).filter((assignment) => assignment.unitId === unitId).map((assignment) => ({ status: assignment.status ?? "", overdue: Boolean(task.overdue), daysLeft: task.daysLeft ?? null }))
  );
  const overdueTasks = assignments.filter((assignment) => assignment.overdue && assignment.status !== "done");
  const taskOverdueDays = overdueTasks.reduce((max, item) => Math.max(max, Math.abs(Math.min(0, item.daysLeft ?? 0))), 0);
  const overdueDays = Math.max(proposalOverdue, taskOverdueDays);
  const score = clamp(approvalRate - pending.length * 10 - overdueDays * 2 - overdueTasks.length * 5);
  return {
    councilId: unitId,
    councilName: name,
    shortName,
    campus,
    reqAssigned: assignments.length,
    reqApproved: assignments.filter((assignment) => assignment.status === "done").length,
    reqInProgress: assignments.filter((assignment) => ["submitted", "review"].includes(assignment.status)).length,
    reqPendingOrOverdue: overdueTasks.length,
    subTotal: proposals.length,
    subApproved: approved,
    subRevisions: proposals.filter((item) => item.status === "returned").length,
    structureStatus: approved > 0 ? "Approved" : "Not Filed",
    budgetAllocated: Number(budget?.allocated ?? 0),
    budgetReleased: Number(budget?.committed ?? 0),
    budgetSpent: Number(budget?.spent ?? 0),
    overdueDays,
    score,
    standing: score >= 80 ? "On track" : score >= 50 ? "Needs follow-up" : "At risk"
  };
}
async function GET35() {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  try {
    const [proposalsRes, tasksRes, unitsRes, chartRes] = await Promise.all([
      callRpc("list_proposals", { p_session_token: token }),
      callRpc("list_tasks", { p_session_token: token }),
      callRpc("list_budget_units", {
        p_session_token: token,
        p_period_id: null
      }),
      callRpc("unit_chart", { p_session_token: token })
    ]);
    if (!proposalsRes.ok) {
      return NextResponse.json({ ok: false, message: messageFor(proposalsRes.reason) }, { status: 400 });
    }
    const proposals = proposalsRes.proposals ?? [];
    const tasks = tasksRes.ok ? tasksRes.tasks ?? [] : [];
    const chart = chartRes.ok ? chartRes.units ?? [] : [];
    if (unitsRes.ok) {
      const units = (unitsRes.units ?? []).filter((unit) => unit.unitType !== "usg");
      const compliance = units.map(
        (unit) => buildRow({
          unitId: unit.unitId,
          name: unit.unitName ?? "Council",
          shortName: unit.unitName ?? "Council",
          campus: unit.campusName ?? "",
          proposals: proposals.filter((item) => item.unitId === unit.unitId),
          tasks,
          budget: unit
        })
      );
      return NextResponse.json({ ok: true, scope: "organization", compliance });
    }
    if (unitsRes.reason !== "forbidden") {
      return NextResponse.json({ ok: false, message: messageFor(unitsRes.reason) }, { status: 400 });
    }
    const overview = await callRpc("get_unit_budget_overview", {
      p_session_token: token,
      p_unit_id: null,
      p_period_id: null
    });
    const unitId = overview.unitId ?? chart[0]?.id;
    if (!unitId) {
      return NextResponse.json({ ok: true, scope: "unit", compliance: [] });
    }
    const own = chart.find((unit) => unit.id === unitId);
    const row = buildRow({
      unitId,
      name: own?.name ?? "My council",
      shortName: own?.name ?? "My council",
      campus: own?.campus ?? "",
      proposals: proposals.filter((item) => item.unitId === unitId),
      tasks,
      budget: {
        unitId,
        allocated: Number(overview.allocated ?? 0),
        committed: Number(overview.committed ?? 0),
        spent: Number(overview.spent ?? 0)
      }
    });
    return NextResponse.json({ ok: true, scope: "unit", compliance: [row] });
  } catch (error) {
    console.error("[compliance:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/compliance/[councilId]/remind/route.ts
var route_exports76 = {};
__export(route_exports76, {
  POST: () => POST52,
  dynamic: () => dynamic41,
  runtime: () => runtime75
});
init_rpc();
var runtime75 = "nodejs";
var dynamic41 = "force-dynamic";
async function POST52(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { councilId } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const message = (body.message ?? "").trim() || "Please review your outstanding compliance items.";
  try {
    const res = await callRpc("remind_council", {
      p_session_token: token,
      p_unit_id: councilId === "all" ? null : councilId,
      p_message: message
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, notified: res.notified ?? 0 });
  } catch (error) {
    console.error("[compliance:remind]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/alerts/route.ts
var route_exports77 = {};
__export(route_exports77, {
  GET: () => GET36,
  dynamic: () => dynamic42,
  runtime: () => runtime76
});
init_rpc();
var runtime76 = "nodejs";
var dynamic42 = "force-dynamic";
var STUCK_CATEGORIES = /* @__PURE__ */ new Set(["In Verification", "Verification Stuck", "stuck"]);
function formatDate(iso) {
  if (!iso) return "\u2014";
  try {
    return new Date(iso).toLocaleString("en-PH", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  } catch {
    return iso;
  }
}
function daysOld(iso) {
  if (!iso) return 0;
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return 0;
  return Math.max(0, Math.floor((Date.now() - then) / 864e5));
}
function daysUntil(iso) {
  if (!iso) return Number.NaN;
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return Number.NaN;
  return Math.ceil((then - Date.now()) / 864e5);
}
async function GET36() {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  try {
    const [settingsRes, tasksRes, unitsRes, notificationsRes] = await Promise.all([
      callRpc("get_alert_settings", { p_session_token: token }),
      callRpc("list_tasks", { p_session_token: token }),
      callRpc("unit_chart", { p_session_token: token }),
      callRpc("list_notifications", { p_session_token: token, p_limit: 100 })
    ]);
    const settings = settingsRes.ok ? settingsRes.settings : void 0;
    const tasks = tasksRes.ok ? tasksRes.tasks ?? [] : [];
    const units = unitsRes.ok ? unitsRes.units ?? [] : [];
    const notifications = notificationsRes.ok ? notificationsRes.notifications ?? [] : [];
    const settingsResUsg = settingsRes.ok;
    const tasksResUsg = tasksRes.ok;
    const unitsResUsg = unitsRes.ok;
    const notificationsResUsg = notificationsRes.ok;
    if (!settingsResUsg && settingsRes.reason === "forbidden") {
      const ownNotifications = notifications.filter((n) => !n.readAt).slice(0, 20).map((n) => ({
        id: n.id,
        category: n.kind,
        severity: "medium",
        councilId: "",
        councilName: "",
        title: n.title,
        detail: n.body ?? "",
        linkPath: n.link ?? "",
        createdAt: n.createdAt
      }));
      return NextResponse.json({
        ok: true,
        scope: "unit",
        alerts: ownNotifications,
        settings: {
          verificationStuckDays: 5,
          liquidationOverdueDays: 7,
          upcomingDeadlineDays: 3
        },
        unreadCount: ownNotifications.length
      });
    }
    if (!settingsResUsg) return NextResponse.json({ ok: false, message: messageFor(settingsRes.reason) }, { status: 400 });
    if (!tasksResUsg) return NextResponse.json({ ok: false, message: messageFor(tasksRes.reason) }, { status: 400 });
    if (!unitsResUsg) return NextResponse.json({ ok: false, message: messageFor(unitsRes.reason) }, { status: 400 });
    if (!notificationsResUsg) return NextResponse.json({ ok: false, message: messageFor(notificationsRes.reason) }, { status: 400 });
    const stuckDays = settings.verificationStuckDays ?? 5;
    const unitById = new Map(units.map((u) => [u.id, u]));
    const unitName = (id) => id ? unitById.get(id)?.name ?? "" : "";
    const alerts = [];
    for (const task of tasks) {
      const councilId = task.unitId ?? "";
      const councilName = unitName(task.unitId);
      if (STUCK_CATEGORIES.has(task.status ?? "")) {
        const age = daysOld(task.createdAt);
        if (age >= stuckDays) {
          alerts.push({
            id: `verif-${task.id}`,
            category: "verification_stuck",
            severity: age >= stuckDays * 2 ? "high" : "medium",
            councilId,
            councilName,
            title: "Verification stuck",
            detail: `"${task.title}" has been in verification for ${age} day${age === 1 ? "" : "s"}`,
            linkPath: `/app/verification/${task.id}`,
            createdAt: task.createdAt ?? ""
          });
        }
      }
      if (task.dueDate && !task.status) {
        const daysLeft = daysUntil(task.dueDate);
        const upcomingDays = settings.upcomingDeadlineDays ?? 3;
        if (Number.isFinite(daysLeft) && daysLeft >= 1 && daysLeft <= upcomingDays) {
          alerts.push({
            id: `deadline-${task.id}`,
            category: "upcoming_deadline",
            severity: daysLeft <= 1 ? "high" : "medium",
            councilId,
            councilName,
            title: "Deadline approaching",
            detail: `"${task.title}" is due ${formatDate(task.dueDate)}`,
            linkPath: `/app/tasks/${task.id}`,
            createdAt: task.createdAt ?? ""
          });
        }
      }
    }
    for (const n of notifications) {
      if (n.readAt) continue;
      alerts.push({
        id: `notify-${n.id}`,
        category: "notification",
        severity: n.kind === "urgent" || n.kind === "critical" ? "high" : "medium",
        councilId: "",
        councilName: "",
        title: n.title,
        detail: n.body ?? "",
        linkPath: n.link || "",
        createdAt: n.createdAt
      });
    }
    alerts.sort((a, b) => a.severity === b.severity ? 0 : a.severity === "high" ? -1 : 1);
    return NextResponse.json({
      ok: true,
      scope: "organization",
      alerts,
      settings,
      unreadCount: alerts.filter((a) => a.category === "notification").length
    });
  } catch (error) {
    console.error("[alerts:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/alerts/settings/route.ts
var route_exports78 = {};
__export(route_exports78, {
  GET: () => GET37,
  PATCH: () => PATCH9,
  dynamic: () => dynamic43,
  runtime: () => runtime77
});
init_rpc();
var runtime77 = "nodejs";
var dynamic43 = "force-dynamic";
async function GET37() {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  try {
    const res = await callRpc("get_alert_settings", {
      p_session_token: token
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, settings: res.settings });
  } catch (error) {
    console.error("[alerts:settings]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function PATCH9(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const stuck = Number(body.verificationStuckDays ?? 5);
  const overdue = Number(body.liquidationOverdueDays ?? 7);
  const upcoming = Number(body.upcomingDeadlineDays ?? 3);
  if (!Number.isFinite(stuck) || stuck < 1 || stuck > 90) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  if (!Number.isFinite(overdue) || overdue < 1 || overdue > 180) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  if (!Number.isFinite(upcoming) || upcoming < 1 || upcoming > 90) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  try {
    const res = await callRpc("set_alert_settings", {
      p_session_token: token,
      p_verification_stuck_days: stuck,
      p_liquidation_overdue_days: overdue,
      p_upcoming_deadline_days: upcoming
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      settings: { verificationStuckDays: stuck, liquidationOverdueDays: overdue, upcomingDeadlineDays: upcoming }
    });
  } catch (error) {
    console.error("[alerts:settings]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/budget/allocations/route.ts
var route_exports79 = {};
__export(route_exports79, {
  POST: () => POST53,
  PUT: () => PUT2,
  dynamic: () => dynamic44,
  runtime: () => runtime78
});
init_rpc();
var runtime78 = "nodejs";
var dynamic44 = "force-dynamic";
async function POST53(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.periodId || !body.unitId) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  const amount = Number(body.amount ?? 0);
  if (!Number.isFinite(amount) || amount < 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_amount") }, { status: 400 });
  }
  const note = (body.note ?? "").trim();
  if (note.length < 2) {
    return NextResponse.json({ ok: false, message: messageFor("remark_required") }, { status: 400 });
  }
  try {
    const res = await callRpc(
      "set_budget_allocation",
      {
        p_session_token: token,
        p_period_id: body.periodId,
        p_unit_id: body.unitId,
        p_amount: amount,
        p_note: note
      }
    );
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      allocatedAmount: res.allocatedAmount,
      previousAmount: res.previousAmount
    });
  } catch (error) {
    console.error("[budget:allocations:set]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function PUT2(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  if (!body.periodId || !Array.isArray(body.items) || body.items.length === 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  const note = (body.note ?? "").trim();
  if (note.length < 2) {
    return NextResponse.json({ ok: false, message: messageFor("remark_required") }, { status: 400 });
  }
  const items = body.items.filter((item) => item.unitId).map((item) => ({ unitId: item.unitId, amount: Number(item.amount ?? 0) }));
  if (items.length === 0 || items.some((item) => !Number.isFinite(item.amount) || item.amount < 0)) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_amount") }, { status: 400 });
  }
  try {
    const res = await callRpc("bulk_set_budget_allocations", {
      p_session_token: token,
      p_period_id: body.periodId,
      p_items: items,
      p_note: note
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, updated: res.updated });
  } catch (error) {
    console.error("[budget:allocations:bulk]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/budget/expenses/route.ts
var route_exports80 = {};
__export(route_exports80, {
  GET: () => GET38,
  POST: () => POST54,
  dynamic: () => dynamic45,
  runtime: () => runtime79
});
init_rpc();
var runtime79 = "nodejs";
var dynamic45 = "force-dynamic";
async function GET38(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const url2 = new URL(request.url);
  const periodId = url2.searchParams.get("periodId");
  const unitId = url2.searchParams.get("unitId");
  try {
    const usg = await callRpc("list_usg_expenses", {
      p_session_token: token,
      p_period_id: periodId
    });
    if (usg.ok) {
      return NextResponse.json({ ok: true, scope: "organization", expenses: usg.expenses ?? [] });
    }
    const lsg = await callRpc("list_unit_budget_expenses", {
      p_session_token: token,
      p_unit_id: unitId,
      p_period_id: periodId
    });
    if (!lsg.ok) {
      return NextResponse.json({ ok: false, message: messageFor(lsg.reason) }, { status: 400 });
    }
    return NextResponse.json({ ok: true, scope: "unit", expenses: lsg.expenses ?? [] });
  } catch (error) {
    console.error("[budget:expenses:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function POST54(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const amount = Number(body.amount ?? 0);
  if (!Number.isFinite(amount) || amount <= 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_amount") }, { status: 400 });
  }
  const description = (body.description ?? "").trim();
  if (!description) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  try {
    if (body.requestId) {
      const res2 = await callRpc(
        "record_budget_expense_by_request",
        {
          p_session_token: token,
          p_request_id: body.requestId,
          p_amount: amount,
          p_description: description,
          p_receipt_file: body.receiptFile || null
        }
      );
      if (!res2.ok) return NextResponse.json({ ok: false, message: messageFor(res2.reason) }, { status: 400 });
      return NextResponse.json({
        ok: true,
        id: res2.id,
        actualSpent: res2.actualSpent,
        remaining: res2.remaining
      });
    }
    const res = await callRpc("create_usg_expense", {
      p_session_token: token,
      p_period_id: body.periodId || null,
      p_amount: amount,
      p_description: description,
      p_receipt_file: body.receiptFile || null
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, id: res.id });
  } catch (error) {
    console.error("[budget:expenses:create]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/budget/overview/route.ts
var route_exports81 = {};
__export(route_exports81, {
  GET: () => GET39,
  dynamic: () => dynamic46,
  runtime: () => runtime80
});
init_rpc();
var runtime80 = "nodejs";
var dynamic46 = "force-dynamic";
async function GET39(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const url2 = new URL(request.url);
  const requestedPeriod = url2.searchParams.get("periodId");
  try {
    const periodsRes = await callRpc("list_budget_periods", { p_session_token: token });
    if (!periodsRes.ok) {
      return NextResponse.json({ ok: false, message: messageFor(periodsRes.reason) }, { status: 400 });
    }
    const periods = periodsRes.periods ?? [];
    const period = periods.find((item) => item.id === requestedPeriod) ?? periods.find((item) => item.isDefault) ?? periods[0] ?? null;
    const unitsRes = await callRpc("list_budget_units", {
      p_session_token: token,
      p_period_id: period?.id ?? null
    });
    if (!unitsRes.ok && unitsRes.reason !== "forbidden") {
      return NextResponse.json({
        ok: true,
        scope: "organization",
        periods,
        period,
        units: [],
        budgets: [],
        summary: {
          totalAmount: period?.totalAmount ?? 0,
          allocatedTotal: period?.allocatedTotal ?? 0,
          committedTotal: period?.committedTotal ?? 0,
          spentTotal: period?.spentTotal ?? 0,
          remaining: Math.max(0, (period?.totalAmount ?? 0) - (period?.allocatedTotal ?? 0)),
          requestCount: 0,
          pendingCount: 0,
          approvedCount: 0
        }
      });
    }
    if (unitsRes.ok) {
      const budgetsRes2 = await callRpc("list_budget_requests_filtered", {
        p_session_token: token,
        p_period_id: period?.id ?? null,
        p_campus: null,
        p_unit_type: null,
        p_unit_id: null,
        p_status: null
      });
      if (!budgetsRes2.ok) {
        return NextResponse.json({ ok: false, message: messageFor(budgetsRes2.reason) }, { status: 400 });
      }
      const budgets = budgetsRes2.budgets ?? [];
      const pendingCount = budgets.filter((item) => item.status === "under_review").length;
      const approvedCount = budgets.filter((item) => item.status === "approved").length;
      return NextResponse.json({
        ok: true,
        scope: "organization",
        periods,
        period,
        units: unitsRes.units ?? [],
        budgets,
        summary: {
          totalAmount: period?.totalAmount ?? 0,
          allocatedTotal: period?.allocatedTotal ?? 0,
          committedTotal: period?.committedTotal ?? 0,
          spentTotal: period?.spentTotal ?? 0,
          remaining: Math.max(0, (period?.totalAmount ?? 0) - (period?.allocatedTotal ?? 0)),
          requestCount: period?.requestCount ?? budgets.length,
          pendingCount,
          approvedCount
        }
      });
    }
    const dashboard = await callRpc("lsg_budget_dashboard", { p_session_token: token });
    if (!dashboard.ok) {
      return NextResponse.json({ ok: false, message: messageFor(dashboard.reason) }, { status: 400 });
    }
    const overview = await callRpc("get_unit_budget_overview", {
      p_session_token: token,
      p_unit_id: null,
      p_period_id: period?.id ?? null
    });
    const budgetsRes = await callRpc("list_unit_budget_requests", {
      p_session_token: token,
      p_unit_id: null,
      p_period_id: period?.id ?? null
    });
    const expensesRes = await callRpc("list_unit_budget_expenses", {
      p_session_token: token,
      p_unit_id: null,
      p_period_id: period?.id ?? null
    });
    return NextResponse.json({
      ok: true,
      scope: "unit",
      periods,
      period,
      units: overview.ok ? [
        {
          unitId: overview.unitId,
          allocated: overview.allocated ?? 0,
          requested: overview.requested ?? 0,
          approved: overview.approved ?? 0,
          spent: overview.spent ?? 0,
          committed: overview.committed ?? 0,
          remainingAllocation: overview.remainingAllocation ?? 0,
          remainingApproved: overview.remainingApproved ?? 0
        }
      ] : [],
      budgets: budgetsRes.ok ? budgetsRes.budgets ?? [] : [],
      expenses: expensesRes.ok ? expensesRes.expenses ?? [] : [],
      summary: {
        totalAmount: period?.totalAmount ?? dashboard.period?.totalAmount ?? 0,
        allocatedTotal: overview.ok ? overview.allocated ?? 0 : dashboard.allocated ?? 0,
        committedTotal: overview.ok ? overview.committed ?? 0 : dashboard.committed ?? 0,
        spentTotal: overview.ok ? overview.spent ?? 0 : dashboard.totalSpent ?? 0,
        remaining: overview.ok ? overview.remainingAllocation ?? 0 : dashboard.remaining ?? 0,
        requestCount: overview.ok ? overview.requestCount ?? 0 : dashboard.requestCount ?? 0,
        pendingCount: 0,
        approvedCount: budgetsRes.ok ? (budgetsRes.budgets ?? []).filter((item) => item.status === "approved").length : dashboard.approvedCount ?? 0
      }
    });
  } catch (error) {
    console.error("[budget:overview]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/budget/periods/route.ts
var route_exports82 = {};
__export(route_exports82, {
  GET: () => GET40,
  POST: () => POST55,
  dynamic: () => dynamic47,
  runtime: () => runtime81
});
init_rpc();
var runtime81 = "nodejs";
var dynamic47 = "force-dynamic";
async function GET40() {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  try {
    const res = await callRpc("list_budget_periods", {
      p_session_token: token
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, periods: res.periods ?? [] });
  } catch (error) {
    console.error("[budget:periods:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}
async function POST55(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const label = (body.label ?? "").trim();
  if (!label) return NextResponse.json({ ok: false, message: messageFor("invalid_title") }, { status: 400 });
  if (!body.startsOn || !body.endsOn) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_dates") }, { status: 400 });
  }
  const totalAmount = Number(body.totalAmount ?? 0);
  if (!Number.isFinite(totalAmount) || totalAmount < 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_amount") }, { status: 400 });
  }
  try {
    const res = await callRpc("create_budget_period", {
      p_session_token: token,
      p_label: label,
      p_starts_on: body.startsOn,
      p_ends_on: body.endsOn,
      p_total_amount: totalAmount,
      p_status: body.status || "open"
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true, id: res.id });
  } catch (error) {
    console.error("[budget:periods:create]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/budget/periods/[id]/route.ts
var route_exports83 = {};
__export(route_exports83, {
  PATCH: () => PATCH10,
  dynamic: () => dynamic48,
  runtime: () => runtime82
});
init_rpc();
var runtime82 = "nodejs";
var dynamic48 = "force-dynamic";
async function PATCH10(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const label = (body.label ?? "").trim();
  if (!label) return NextResponse.json({ ok: false, message: messageFor("invalid_title") }, { status: 400 });
  if (!body.startsOn || !body.endsOn) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_dates") }, { status: 400 });
  }
  const totalAmount = Number(body.totalAmount ?? 0);
  if (!Number.isFinite(totalAmount) || totalAmount < 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_amount") }, { status: 400 });
  }
  try {
    const res = await callRpc("update_budget_period", {
      p_session_token: token,
      p_period_id: id,
      p_label: label,
      p_starts_on: body.startsOn,
      p_ends_on: body.endsOn,
      p_total_amount: totalAmount,
      p_status: body.status || "open"
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("[budget:periods:update]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/budget/requests/route.ts
var route_exports84 = {};
__export(route_exports84, {
  GET: () => GET41,
  POST: () => POST56,
  dynamic: () => dynamic49,
  runtime: () => runtime83
});
init_rpc();
var runtime83 = "nodejs";
var dynamic49 = "force-dynamic";
function withEventLink(row) {
  return {
    ...row,
    eventId: row.eventId ?? null,
    eventTitle: row.eventTitle ?? null,
    eventDate: row.eventDate ?? null
  };
}
function isPeriodClosed2(error) {
  const text = error instanceof Error ? error.message : String(error);
  return /period_closed/i.test(text);
}
function failure2(error, context) {
  console.error(`[${context}]`, error);
  if (isPeriodClosed2(error)) {
    return NextResponse.json({ ok: false, message: messageFor("period_closed") }, { status: 400 });
  }
  return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
}
async function GET41(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const url2 = new URL(request.url);
  const periodId = url2.searchParams.get("periodId");
  const unitId = url2.searchParams.get("unitId");
  try {
    const usg = await callRpc("list_budget_requests_filtered", {
      p_session_token: token,
      p_period_id: periodId,
      p_campus: null,
      p_unit_type: null,
      p_unit_id: unitId,
      p_status: null
    });
    if (usg.ok) {
      return NextResponse.json({
        ok: true,
        scope: "organization",
        requests: (usg.budgets ?? []).map(withEventLink)
      });
    }
    const lsg = await callRpc("list_unit_budget_requests", {
      p_session_token: token,
      p_unit_id: unitId,
      p_period_id: periodId
    });
    if (!lsg.ok) {
      return NextResponse.json({ ok: false, message: messageFor(lsg.reason) }, { status: 400 });
    }
    return NextResponse.json({
      ok: true,
      scope: "unit",
      requests: (lsg.budgets ?? []).map(withEventLink)
    });
  } catch (error) {
    return failure2(error, "budget:requests:list");
  }
}
async function POST56(request) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const title = (body.title ?? "").trim();
  if (title.length < 4) return NextResponse.json({ ok: false, message: messageFor("invalid_title") }, { status: 400 });
  const items = (body.items ?? []).filter((item) => (item.label ?? "").trim().length > 0).map((item) => ({
    label: (item.label ?? "").trim(),
    quantity: Number(item.quantity ?? 1),
    unit_cost: Number(item.unitCost ?? item.unit_cost ?? 0)
  }));
  if (items.length === 0) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  if (items.some((item) => !Number.isFinite(item.quantity) || item.quantity <= 0 || !Number.isFinite(item.unit_cost) || item.unit_cost < 0)) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_amount") }, { status: 400 });
  }
  if (body.eventId && body.proposalId) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  try {
    const role = await resolveWorkspaceRole(token);
    if (!role) {
      return NextResponse.json({ ok: false, message: "Your workspace could not be resolved." }, { status: 403 });
    }
    const usgEvent = role.side === "usg" && Boolean(body.eventId);
    const rpcName = usgEvent ? "public_submit_event_budget" : "submit_unit_budget_request";
    const args = usgEvent ? {
      p_session_token: token,
      p_event_id: body.eventId,
      p_title: title,
      p_justification: (body.justification ?? "").trim(),
      p_items: items
    } : {
      p_session_token: token,
      p_unit_id: body.unitId || null,
      p_period_id: body.periodId || null,
      p_title: title,
      p_justification: (body.justification ?? "").trim(),
      p_items: items,
      p_event_id: body.eventId || null,
      p_proposal_id: body.proposalId || null
    };
    const res = await callRpc(rpcName, args);
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      budgetId: res.id ?? res.budgetId,
      requestedTotal: res.requestedTotal,
      unitId: res.unitId,
      eventId: res.eventId ?? body.eventId ?? null
    });
  } catch (error) {
    return failure2(error, "budget:requests:create");
  }
}

// src/pages/api/budget/requests/[id]/decide/route.ts
var route_exports85 = {};
__export(route_exports85, {
  POST: () => POST57,
  dynamic: () => dynamic50,
  runtime: () => runtime84
});
init_rpc();
var runtime84 = "nodejs";
var dynamic50 = "force-dynamic";
async function POST57(request, ctx) {
  const token = await readSessionToken();
  if (!token) return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  const { id } = await ctx.params;
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const decision = (body.decision ?? "").trim().toLowerCase();
  if (!["approved", "returned", "rejected"].includes(decision)) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_request") }, { status: 400 });
  }
  const remark = (body.remark ?? "").trim();
  if (decision !== "approved" && remark.length < 2) {
    return NextResponse.json({ ok: false, message: messageFor("remark_required") }, { status: 400 });
  }
  const approvedTotal = Number(body.approvedTotal ?? 0);
  if (decision === "approved" && (!Number.isFinite(approvedTotal) || approvedTotal < 0)) {
    return NextResponse.json({ ok: false, message: messageFor("invalid_amount") }, { status: 400 });
  }
  try {
    const res = await callRpc("review_budget", {
      p_session_token: token,
      p_budget_id: id,
      p_decision: decision,
      p_approved_total: decision === "approved" ? approvedTotal : null,
      p_remark: remark
    });
    if (!res.ok) return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    return NextResponse.json({
      ok: true,
      id: res.id,
      status: res.status,
      approvedTotal: res.approvedTotal,
      requestedTotal: res.requestedTotal
    });
  } catch (error) {
    console.error("[budget:requests:decide]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// server/routes.generated.ts
var routeModules = [
  { path: "/activate", module: route_exports },
  { path: "/api/auth/forgot-password", module: route_exports2 },
  { path: "/api/auth/login", module: route_exports3 },
  { path: "/api/auth/logout", module: route_exports4 },
  { path: "/api/auth/me", module: route_exports5 },
  { path: "/api/auth/register", module: route_exports6 },
  { path: "/api/auth/resend-owner-code", module: route_exports7 },
  { path: "/api/auth/reset-password", module: route_exports8 },
  { path: "/api/cron/tick", module: route_exports9 },
  { path: "/api/dev/outbox", module: route_exports10 },
  { path: "/api/events", module: route_exports68 },
  { path: "/api/events/:id", module: route_exports69 },
  { path: "/api/events/:id/decision", module: route_exports70 },
  { path: "/api/events/:id/cancel", module: route_exports71 },
  { path: "/api/events/:id/budget", module: route_exports72 },
  { path: "/api/overview", module: route_exports73 },
  { path: "/api/audit", module: route_exports74 },
  { path: "/api/compliance", module: route_exports75 },
  { path: "/api/compliance/:councilId/remind", module: route_exports76 },
  { path: "/api/alerts", module: route_exports77 },
  { path: "/api/alerts/settings", module: route_exports78 },
  { path: "/api/budget/allocations", module: route_exports79 },
  { path: "/api/budget/expenses", module: route_exports80 },
  { path: "/api/budget/overview", module: route_exports81 },
  { path: "/api/budget/periods", module: route_exports82 },
  { path: "/api/budget/periods/:id", module: route_exports83 },
  { path: "/api/budget/requests", module: route_exports84 },
  { path: "/api/budget/requests/:id/decide", module: route_exports85 },
  { path: "/api/invites/accept", module: route_exports11 },
  { path: "/api/invites/cancel", module: route_exports12 },
  { path: "/api/invites/probe", module: route_exports13 },
  { path: "/api/invites/resend", module: route_exports14 },
  { path: "/api/invites/resend-code", module: route_exports15 },
  { path: "/api/invites", module: route_exports16 },
  { path: "/api/invites/verify-otp", module: route_exports17 },
  { path: "/api/locations", module: route_exports18 },
  { path: "/api/notifications/clear", module: route_exports19 },
  { path: "/api/notifications/:id/delete", module: route_exports20 },
  { path: "/api/notifications/:id/read", module: route_exports21 },
  { path: "/api/notifications/read-all", module: route_exports22 },
  { path: "/api/ai/chat", module: route_exports23 },
  { path: "/api/tour/progress", module: route_exports24 },
  { path: "/api/notifications", module: route_exports25 },
  { path: "/api/notifications/unread", module: route_exports26 },
  { path: "/api/profile", module: route_exports27 },
  { path: "/api/profile/avatar", module: route_exports28 },
  { path: "/api/profile/password/request", module: route_exports29 },
  { path: "/api/organization", module: route_exports30 },
  { path: "/api/portal/palette", module: route_exports31 },
  { path: "/api/portal/session", module: route_exports32 },
  { path: "/api/reports/executive", module: route_exports33 },
  { path: "/api/tasks/:id/close", module: route_exports34 },
  { path: "/api/tasks/:id/comments", module: route_exports35 },
  { path: "/api/tasks/:id/decide", module: route_exports36 },
  { path: "/api/tasks/:id/decision", module: route_exports37 },
  { path: "/api/tasks/:id/discard", module: route_exports38 },
  { path: "/api/tasks/:id/files", module: route_exports39 },
  { path: "/api/tasks/:id/open", module: route_exports40 },
  { path: "/api/tasks/:id/post-files", module: route_exports41 },
  { path: "/api/tasks/:id/publish", module: route_exports42 },
  { path: "/api/tasks/:id/requirements/:reqId/answer", module: route_exports43 },
  { path: "/api/tasks/:id/requirements/:reqId/file", module: route_exports44 },
  { path: "/api/tasks/:id/requirements/:reqId/review", module: route_exports45 },
  { path: "/api/tasks/:id", module: route_exports46 },
  { path: "/api/tasks/:id/stage", module: route_exports47 },
  { path: "/api/tasks/:id/submit", module: route_exports48 },
  { path: "/api/tasks/:id/withdraw", module: route_exports49 },
  { path: "/api/tasks", module: route_exports50 },
  { path: "/api/surveys", module: route_exports51 },
  { path: "/api/surveys/:id", module: route_exports52 },
  { path: "/api/surveys/:id/questions", module: route_exports53 },
  { path: "/api/surveys/:id/questions/:qid", module: route_exports54 },
  { path: "/api/surveys/:id/status", module: route_exports55 },
  { path: "/api/surveys/:id/results", module: route_exports56 },
  { path: "/api/surveys/:id/export", module: route_exports57 },
  { path: "/api/surveys/:id/viewers", module: route_exports58 },
  { path: "/api/public/surveys/:id", module: route_exports59 },
  { path: "/api/survey-requests", module: route_exports60 },
  { path: "/api/survey-requests/:id", module: route_exports61 },
  { path: "/api/survey-requests/:id/files", module: route_exports62 },
  { path: "/api/survey-requests/:id/stage", module: route_exports63 },
  { path: "/api/survey-requests/:id/decision", module: route_exports64 },
  { path: "/api/survey-requests/:id/link", module: route_exports65 },
  { path: "/api/units", module: route_exports66 },
  { path: "/api/uploads", module: route_exports67 }
];

// server/routes.compat.ts
init_rpc();
import mammoth from "mammoth";
import multer from "multer";
var SESSION_COOKIE2 = "sgov_session";
function escapeHtml(value) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function sanitizePreviewHtml(value) {
  return value.replace(/<\s*(script|style|iframe|object|embed)[\s\S]*?<\s*\/\s*\1\s*>/gi, "").replace(/<\s*(script|style|iframe|object|embed)[^>]*\/?>/gi, "").replace(/\son[a-z]+\s*=\s*"[^"]*"/gi, "").replace(/\son[a-z]+\s*=\s*'[^']*'/gi, "").replace(/\son[a-z]+\s*=\s*[^\s>]+/gi, "").replace(/(href|src)\s*=\s*"(\s*javascript:[^"]*)"/gi, '$1="#"').replace(/(href|src)\s*=\s*'(\s*javascript:[^']*)'/gi, "$1='#'");
}
var upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }
});
async function readBody2(req) {
  const body = req.body;
  if (Buffer.isBuffer(body)) {
    try {
      return JSON.parse(body.toString("utf8")) || {};
    } catch {
      return {};
    }
  }
  if (typeof body === "string") {
    try {
      return JSON.parse(body) || {};
    } catch {
      return {};
    }
  }
  if (body && typeof body === "object" && Object.keys(body).length > 0) {
    if (typeof body.payload === "string") {
      try {
        const parsed = JSON.parse(body.payload);
        return { ...parsed, ...body };
      } catch {
        return body;
      }
    }
    return body;
  }
  const rawBody = req.rawBody;
  if (rawBody) {
    try {
      const str = typeof rawBody === "string" ? rawBody : Buffer.from(rawBody).toString("utf8");
      return str ? JSON.parse(str) : {};
    } catch {
      return {};
    }
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    });
    req.on("end", () => {
      try {
        const data = Buffer.concat(chunks).toString("utf8");
        resolve(data ? JSON.parse(data) : {});
      } catch {
        resolve({});
      }
    });
    req.on("error", reject);
  });
}
function getTokenFromReq(req) {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const match = cookieHeader.match(
    new RegExp(`(?:^|; )${SESSION_COOKIE2}=([^;]+)`)
  );
  return match ? match[1] : null;
}
async function authedHandler(req, res, handler) {
  try {
    const token = getTokenFromReq(req);
    if (!token) {
      res.status(401).json({ ok: false, message: "Sign in to continue." });
      return;
    }
    const rows = await callRpc("resolve_account", {
      p_token: token
    });
    if (!rows) {
      res.status(401).json({ ok: false, message: "Sign in to continue." });
      return;
    }
    const row = Array.isArray(rows) ? rows[0] : rows;
    if (!row) {
      res.status(401).json({ ok: false, message: "Sign in to continue." });
      return;
    }
    const account = {
      id: row.id,
      email: row.email,
      displayName: row.display_name,
      accountKind: row.account_kind,
      accountScope: row.account_scope,
      organizationId: row.organization_id,
      universityName: row.university_name,
      campusName: row.campus_name,
      unitId: row.unit_id,
      governanceModel: row.governance_model,
      isUnitAccount: row.is_unit_account
    };
    const role = await resolveWorkspaceRole(token);
    if (!role) {
      res.status(403).json({ ok: false, message: "Your workspace could not be resolved." });
      return;
    }
    const result = await handler(token, account, role);
    if (result === null) return;
    const status = result.status ?? (result.ok ? 200 : 400);
    res.status(status).json(result.ok ? { ok: true, ...result.data } : { ok: false, message: result.message });
  } catch (error) {
    console.error("[compat api] error:", error);
    res.status(500).json({ ok: false, message: "Something went wrong. Please try again." });
  }
}
function registerHealthRoute(app) {
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
}
function registerSubmissionsRoute(app) {
  app.get("/api/submissions", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const isUsg3 = account.accountKind !== "lsg";
      const url2 = new URL(`http://localhost${req.originalUrl}`);
      const councilId = url2.searchParams.get("councilId") || void 0;
      const status = url2.searchParams.get("status") || void 0;
      const q = url2.searchParams.get("q") || void 0;
      if (isUsg3) {
        const res2 = await callRpc("list_tasks", {
          p_session_token: token
        });
        if (!res2.ok) return { ok: false, message: messageFor(res2.reason), status: 400 };
        let tasks = Array.isArray(res2.tasks) ? res2.tasks : [];
        if (councilId && councilId !== "all") {
          tasks = tasks.filter((t) => t.unitId === councilId || t.councilId === councilId);
        }
        if (status && status !== "All") {
          tasks = tasks.filter((t) => t.status === status);
        }
        if (q) {
          const ql = q.toLowerCase();
          tasks = tasks.filter(
            (t) => (t.title || "").toLowerCase().includes(ql) || (t.refCode || "").toLowerCase().includes(ql)
          );
        }
        return {
          ok: true,
          data: { submissions: tasks.map((t) => normalizeSubmission(t, account)) }
        };
      }
      const res3 = await callRpc("list_unit_tasks", {
        p_session_token: token,
        p_status: status || null,
        p_due_from: null,
        p_due_to: null,
        p_overdue: false,
        p_search: q || null
      });
      if (Array.isArray(res3)) {
        let tasks = res3;
        if (councilId && councilId !== "all") {
          tasks = tasks.filter((t) => t.unitId === councilId || t.councilId === councilId);
        }
        return { ok: true, data: { submissions: tasks.map((t) => normalizeSubmission(t, account)) } };
      }
      if (res3 && typeof res3 === "object" && "ok" in res3 && !res3.ok) {
        return { ok: false, message: messageFor(res3.reason), status: 400 };
      }
      return { ok: true, data: { submissions: [] } };
    });
  });
  app.get("/api/submissions/:id", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const res2 = await callRpc("task_detail", {
        p_session_token: token,
        p_task_id: req.params.id
      });
      if (!res2.ok) return { ok: false, message: messageFor(res2.reason), status: 404 };
      return { ok: true, data: { submission: normalizeSubmission(res2.task || res2, account), documents: [] } };
    });
  });
  app.delete("/api/submissions/:id", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const res2 = await callRpc("withdraw_submission", {
        p_session_token: token,
        p_task_id: req.params.id,
        p_unit_id: account.unitId,
        p_reason: "Withdrawn via dashboard"
      });
      if (!res2.ok) return { ok: false, message: messageFor(res2.reason), status: 400 };
      return { ok: true, data: { ok: true } };
    });
  });
}
function registerAlertsRoute(app) {
  app.get("/api/alerts", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const alerts = [];
      const isUsg3 = account.accountKind !== "lsg";
      try {
        const res2 = await callRpc("list_tasks", {
          p_session_token: token
        });
        if (res2.ok && Array.isArray(res2.tasks)) {
          res2.tasks.forEach((t) => {
            if (t.status === "In Verification") {
              alerts.push({
                id: `alert-verif-${t.id}`,
                category: "verification_stuck",
                severity: "medium",
                councilId: t.unitId || account.unitId || "",
                councilName: t.unitName || "Unknown Council",
                title: "Verification stuck",
                detail: `"${t.title}" has been in verification for several days`,
                linkPath: `/app/verification/${t.id}`
              });
            }
          });
        }
      } catch {
      }
      const settings = {
        verificationStuckDays: 5,
        liquidationOverdueDays: 7,
        upcomingDeadlineDays: 3
      };
      return { ok: true, data: { alerts, settings } };
    });
  });
  app.patch("/api/alerts/settings", async (req, res) => {
    await authedHandler(req, res, async (_token, _account, _role) => {
      const { verificationStuckDays, liquidationOverdueDays, upcomingDeadlineDays } = req.body || {};
      return {
        ok: true,
        data: {
          settings: {
            verificationStuckDays: verificationStuckDays ?? 5,
            liquidationOverdueDays: liquidationOverdueDays ?? 7,
            upcomingDeadlineDays: upcomingDeadlineDays ?? 3
          }
        }
      };
    });
  });
}
function registerComplianceRoute(app) {
  app.get("/api/compliance", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const isUsg3 = account.accountKind !== "lsg";
      const url2 = new URL(`http://localhost${req.originalUrl}`);
      const councilId = url2.searchParams.get("councilId") || void 0;
      const unitsResult = await callRpc("unit_chart", {
        p_session_token: token
      });
      const units = Array.isArray(unitsResult.units) ? unitsResult.units : [];
      const tasksResult = await callRpc("list_tasks", {
        p_session_token: token
      });
      const tasks = Array.isArray(tasksResult.tasks) ? tasksResult.tasks : [];
      const rows = units.filter((u) => !councilId || u.id === councilId).map((u) => {
        const uTasks = tasks.filter(
          (t) => t.unitId === u.id || t.councilId === u.id
        );
        const assigned = uTasks.length;
        const approved = uTasks.filter((t) => t.status === "Approved").length;
        const inProgress = uTasks.filter(
          (t) => t.status === "Received" || t.status === "In Verification"
        ).length;
        const pendingOrOverdue = uTasks.filter(
          (t) => t.status === "Draft" || t.status === "Revision Requested"
        ).length;
        return {
          councilId: u.id,
          councilName: u.name || "Unknown Council",
          shortName: u.shortName || u.name || "Unknown",
          campus: u.campus || "",
          reqAssigned: assigned,
          reqApproved: approved,
          reqInProgress: inProgress,
          reqPendingOrOverdue: pendingOrOverdue,
          subTotal: uTasks.length,
          subApproved: approved,
          subRevisions: uTasks.filter((t) => t.status === "Revision Requested").length,
          structureId: void 0,
          structureTitle: void 0,
          structureStatus: "Not Filed",
          budgetAllocated: 0,
          budgetReleased: 0,
          budgetSpent: 0,
          overdueDays: 0,
          score: assigned > 0 ? Math.round(approved / assigned * 100) : 100,
          standing: pendingOrOverdue > 0 ? "At risk" : inProgress > 0 ? "Needs follow-up" : "On track"
        };
      });
      return { ok: true, data: { compliance: rows } };
    });
  });
  app.post("/api/compliance/:councilId/remind", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      return {
        ok: true,
        data: { ok: true, message: "Reminder sent." }
      };
    });
  });
}
function registerAuditRoute(app) {
  app.get("/api/audit", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      try {
        const res2 = await callRpc("list_audit_log", {
          p_session_token: token
        });
        const logs = Array.isArray(res2.logs) ? res2.logs : [];
        return {
          ok: true,
          data: {
            auditLog: logs.map((l) => ({
              id: l.id,
              councilId: l.organization_id || account.unitId || "",
              action: l.action || "unknown",
              actorId: l.actor_id || account.id || "",
              actorName: l.actor_name || account.displayName || "Unknown",
              actorRole: account.accountKind || "lsg_president",
              entityType: l.target_type || "unknown",
              entityId: l.target_id || "",
              summary: l.detail || "",
              createdBy: l.actor_id || account.id || "",
              createdAt: l.created_at || (/* @__PURE__ */ new Date()).toISOString(),
              updatedAt: l.updated_at || (/* @__PURE__ */ new Date()).toISOString()
            }))
          }
        };
      } catch {
        return { ok: true, data: { auditLog: [] } };
      }
    });
  });
}
function registerDocumentsRoute(app) {
  app.get("/api/documents", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const url2 = new URL(`http://localhost${req.originalUrl}`);
      const councilId = url2.searchParams.get("councilId") || void 0;
      const submissionId = url2.searchParams.get("submissionId") || void 0;
      let sql = `
        SELECT du.storage_path, du.original_name, du.mime_type, du.size_bytes,
               du.created_at, du.uploaded_by, du.requirement_item,
               isub.id as submission_id, isub.submitted_at,
               a.display_name as uploaded_by_name
        FROM smartgov.document_uploads du
        LEFT JOIN smartgov.item_submissions isub
          ON isub.storage_path = du.storage_path
        LEFT JOIN smartgov.accounts a
          ON a.id = du.uploaded_by
        WHERE du.organization_id = $1
          AND du.confirmed_at IS NOT NULL
      `;
      const params = [account.organizationId];
      if (submissionId) {
        sql += ` AND du.storage_path LIKE $${params.length + 1}`;
        params.push(`%/${submissionId}/%`);
      }
      if (councilId && councilId !== "all") {
        sql += ` AND du.requirement_item = $${params.length + 1}`;
        params.push(councilId);
      }
      sql += ` ORDER BY du.created_at DESC LIMIT 100`;
      try {
        const rows = await query(sql, params);
        return {
          ok: true,
          data: {
            documents: rows.map((d) => ({
              id: d.submission_id || d.storage_path,
              councilId: d.requirement_item || account.unitId || "",
              submissionId: d.submission_id || "",
              name: d.original_name || "Untitled Document",
              size: d.size_bytes || 0,
              mime: d.mime_type || "application/octet-stream",
              uploadedBy: d.uploaded_by || account.id || "",
              uploadedByName: d.uploaded_by_name || account.displayName || "Unknown",
              uploadedAt: d.created_at || (/* @__PURE__ */ new Date()).toISOString(),
              currentVersion: 1,
              tags: [],
              classificationLabel: "General",
              versions: [
                {
                  version: 1,
                  fileName: d.original_name || "Untitled Document",
                  storedPath: d.storage_path || "",
                  size: d.size_bytes || 0,
                  mime: d.mime_type || "application/octet-stream",
                  uploadedBy: d.uploaded_by || account.id || "",
                  uploadedByName: d.uploaded_by_name || account.displayName || "Unknown",
                  uploadedAt: d.created_at || (/* @__PURE__ */ new Date()).toISOString()
                }
              ]
            }))
          }
        };
      } catch {
        return { ok: true, data: { documents: [] } };
      }
    });
  });
  app.post(
    "/api/documents/upload",
    upload.single("file"),
    async (req, res) => {
      await authedHandler(req, res, async (token, account, role) => {
        const file = req.file;
        const submissionId = req.body.submissionId;
        const slotKey = req.body.slotKey;
        if (!file || !submissionId) {
          return { ok: false, message: "File and submissionId are required.", status: 400 };
        }
        const slotSegment = (slotKey || "default").replace(/[^A-Za-z0-9._-]/g, "_");
        const storagePath = `${account.organizationId}/proposals/${submissionId}/v1/${submissionId}/${slotSegment}/${file.originalname}`;
        try {
          const existing = await query(
            `SELECT large_object_oid FROM smartgov.document_uploads
             WHERE storage_path = $1 AND organization_id = $2`,
            [storagePath, account.organizationId]
          );
          let oid;
          if (existing.length > 0 && existing[0].large_object_oid) {
            oid = existing[0].large_object_oid;
          } else {
            const lobRows = await query("SELECT lo_create(0) as oid");
            oid = lobRows[0]?.oid;
            if (!oid) {
              return { ok: false, message: "Failed to create storage object.", status: 500 };
            }
          }
          await query("SELECT lo_put($1::oid, 0, $2::bytea)", [oid, file.buffer]);
          await query(
            `INSERT INTO smartgov.document_uploads
               (storage_path, organization_id, uploaded_by, original_name,
                mime_type, size_bytes, large_object_oid, confirmed_at, written_bytes)
             VALUES ($1, $2, $3, $4, $5, $6, $7, now(), $8)
             ON CONFLICT (storage_path) DO UPDATE SET
               organization_id = EXCLUDED.organization_id,
               uploaded_by = EXCLUDED.uploaded_by,
               original_name = EXCLUDED.original_name,
               mime_type = EXCLUDED.mime_type,
               size_bytes = EXCLUDED.size_bytes,
               large_object_oid = EXCLUDED.large_object_oid,
               confirmed_at = EXCLUDED.confirmed_at,
               written_bytes = EXCLUDED.written_bytes`,
            [
              storagePath,
              account.organizationId,
              account.id,
              file.originalname,
              file.mimetype,
              file.buffer.length,
              oid,
              file.buffer.length
            ]
          );
          return {
            ok: true,
            data: {
              document: {
                // `storage_path` is the primary key of `document_uploads` and the id
                // `/api/documents/preview` and `/download` look the row up by, so it is
                // the only value the client can hand back to actually read the file.
                id: storagePath,
                storagePath,
                name: file.originalname,
                slotKey: slotKey || "",
                size: file.buffer.length,
                mime: file.mimetype,
                uploadedByName: account.displayName || "Unknown",
                uploadedAt: (/* @__PURE__ */ new Date()).toISOString()
              }
            }
          };
        } catch (error) {
          console.error("[doc upload] error:", error);
          return { ok: false, message: "Upload failed.", status: 500 };
        }
      });
    }
  );
  app.post(
    "/api/documents/upload-chunk",
    upload.single("file"),
    async (req, res) => {
      await authedHandler(req, res, async (_token, account) => {
        const file = req.file;
        const body = req.body;
        const { submissionId, slotKey, fileName } = body;
        const mimeType = body.mimeType || "application/octet-stream";
        const fileSize = Number(body.fileSize);
        const offset = Number(body.offset);
        if (!file || !submissionId || !fileName) {
          return { ok: false, message: "Missing upload details.", status: 400 };
        }
        if (!Number.isFinite(fileSize) || fileSize < 1 || fileSize > 26214400) {
          return { ok: false, message: "That file is larger than the 25 MB limit.", status: 400 };
        }
        if (!Number.isFinite(offset) || offset < 0 || offset + file.buffer.length > fileSize) {
          return { ok: false, message: "Invalid upload chunk.", status: 400 };
        }
        const slotSegment = (slotKey || "default").replace(/[^A-Za-z0-9._-]/g, "_");
        const storagePath = `${account.organizationId}/proposals/${submissionId}/v1/${submissionId}/${slotSegment}/${fileName}`;
        try {
          const existing = await query(
            `SELECT large_object_oid FROM smartgov.document_uploads WHERE storage_path = $1 AND organization_id = $2`,
            [storagePath, account.organizationId]
          );
          let oid = existing[0]?.large_object_oid;
          if (!oid) {
            const lobRows = await query("SELECT lo_create(0) as oid");
            oid = lobRows[0]?.oid;
            if (!oid) return { ok: false, message: "Failed to create storage object.", status: 500 };
            await query(
              `INSERT INTO smartgov.document_uploads (storage_path, organization_id, uploaded_by, original_name, mime_type, size_bytes, large_object_oid, confirmed_at, written_bytes)
               VALUES ($1, $2, $3, $4, $5, $6, $7, null, 0)`,
              [storagePath, account.organizationId, account.id, fileName, mimeType, fileSize, oid]
            );
          }
          await query("SELECT lo_put($1::oid, $2::int, $3::bytea)", [oid, offset, file.buffer]);
          const written = offset + file.buffer.length;
          const done = written >= fileSize;
          await query(
            `UPDATE smartgov.document_uploads
                SET written_bytes = $3,
                    size_bytes = CASE WHEN $4 THEN $5::bigint ELSE size_bytes END,
                    original_name = $6,
                    mime_type = $7,
                    confirmed_at = CASE WHEN $4 THEN now() ELSE confirmed_at END
              WHERE storage_path = $1 AND organization_id = $2`,
            [storagePath, account.organizationId, written, done, fileSize, fileName, mimeType]
          );
          return {
            ok: true,
            data: {
              done,
              offset: written,
              document: done ? {
                id: storagePath,
                storagePath,
                name: fileName,
                slotKey: slotKey || "",
                size: fileSize,
                mime: mimeType,
                uploadedByName: account.displayName || "Unknown",
                uploadedAt: (/* @__PURE__ */ new Date()).toISOString()
              } : void 0
            }
          };
        } catch (error) {
          console.error("[doc upload-chunk] error:", error);
          return { ok: false, message: `Upload failed: ${error.message}`, status: 500 };
        }
      });
    }
  );
  app.get("/api/documents/preview", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      try {
        const docId = req.query.id;
        if (!docId) {
          return { ok: false, message: "Document ID is required.", status: 400 };
        }
        const rows = await query(
          `SELECT du.storage_path, du.original_name, du.mime_type, du.size_bytes,
                  du.large_object_oid
           FROM smartgov.document_uploads du
           LEFT JOIN smartgov.item_submissions isub
             ON isub.storage_path = du.storage_path
           WHERE du.storage_path = $1
             AND du.organization_id = $2
             AND du.confirmed_at IS NOT NULL
           LIMIT 1`,
          [docId, account.organizationId]
        );
        if (rows.length === 0) {
          return { ok: false, message: "Document not found.", status: 404 };
        }
        const doc = rows[0];
        if (!doc.large_object_oid) {
          return { ok: false, message: "Document content not available.", status: 404 };
        }
        const blobRows = await query(
          `SELECT lo_get($1::oid) as data`,
          [doc.large_object_oid]
        );
        if (blobRows.length === 0 || !blobRows[0].data) {
          return { ok: false, message: "Document content is empty.", status: 404 };
        }
        const buffer = Buffer.from(blobRows[0].data, "latin1");
        res.setHeader("Content-Type", doc.mime_type || "application/octet-stream");
        res.setHeader("Content-Length", String(buffer.length));
        res.setHeader("Cache-Control", "private, max-age=300");
        res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(doc.original_name || "document")}"`);
        res.status(200).send(buffer);
        return null;
      } catch (error) {
        console.error("[doc preview] error:", error);
        return { ok: false, message: "Preview failed.", status: 500 };
      }
    });
  });
  app.get("/api/documents/preview-html", async (req, res) => {
    await authedHandler(req, res, async (token, account) => {
      try {
        const docId = req.query.id;
        if (!docId) {
          return { ok: false, message: "Document ID is required.", status: 400 };
        }
        const rows = await query(
          `SELECT du.storage_path, du.original_name, du.mime_type, du.large_object_oid
           FROM smartgov.document_uploads du
           WHERE du.storage_path = $1
             AND du.organization_id = $2
             AND du.confirmed_at IS NOT NULL
           LIMIT 1`,
          [docId, account.organizationId]
        );
        if (rows.length === 0) {
          return { ok: false, message: "Document not found.", status: 404 };
        }
        const doc = rows[0];
        if (!doc.large_object_oid) {
          return { ok: false, message: "Document content not available.", status: 404 };
        }
        const blobRows = await query(`SELECT lo_get($1::oid) as data`, [doc.large_object_oid]);
        if (blobRows.length === 0 || !blobRows[0].data) {
          return { ok: false, message: "Document content is empty.", status: 404 };
        }
        const buffer = Buffer.isBuffer(blobRows[0].data) ? blobRows[0].data : Buffer.from(blobRows[0].data, "latin1");
        const name = String(doc.original_name || "document");
        const lower = name.toLowerCase();
        const mime = String(doc.mime_type || "").toLowerCase();
        if (lower.endsWith(".docx") || mime.includes("wordprocessingml")) {
          const converted = await mammoth.convertToHtml({ buffer });
          return {
            ok: true,
            data: { html: sanitizePreviewHtml(converted.value || ""), name }
          };
        }
        if (lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".csv") || mime.startsWith("text/")) {
          const text = buffer.toString("utf8").slice(0, 2e5);
          return {
            ok: true,
            data: { html: `<pre>${escapeHtml(text)}</pre>`, name }
          };
        }
        return { ok: false, message: "This file type cannot be previewed.", status: 415 };
      } catch (error) {
        console.error("[doc preview-html] error:", error);
        return { ok: false, message: "Preview failed.", status: 500 };
      }
    });
  });
  app.get("/api/documents/download", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      try {
        const docId = req.query.id;
        if (!docId) {
          return { ok: false, message: "Document ID is required.", status: 400 };
        }
        const rows = await query(
          `SELECT du.storage_path, du.original_name, du.mime_type, du.size_bytes,
                  du.large_object_oid
           FROM smartgov.document_uploads du
           LEFT JOIN smartgov.item_submissions isub
             ON isub.storage_path = du.storage_path
           WHERE du.storage_path = $1
             AND du.organization_id = $2
             AND du.confirmed_at IS NOT NULL
           LIMIT 1`,
          [docId, account.organizationId]
        );
        if (rows.length === 0) {
          return { ok: false, message: "Document not found.", status: 404 };
        }
        const doc = rows[0];
        if (!doc.large_object_oid) {
          return { ok: false, message: "Document content not available.", status: 404 };
        }
        const blobRows = await query(
          `SELECT lo_get($1::oid) as data`,
          [doc.large_object_oid]
        );
        if (blobRows.length === 0 || !blobRows[0].data) {
          return { ok: false, message: "Document content is empty.", status: 404 };
        }
        const buffer = Buffer.from(blobRows[0].data, "latin1");
        res.setHeader("Content-Type", doc.mime_type || "application/octet-stream");
        res.setHeader("Content-Length", String(buffer.length));
        res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(doc.original_name || "document")}"`);
        res.status(200).send(buffer);
        return null;
      } catch (error) {
        console.error("[doc download] error:", error);
        return { ok: false, message: "Download failed.", status: 500 };
      }
    });
  });
  app.post("/api/documents/classify", async (_req, res) => {
    res.json({ ok: true, data: { classification: { tags: ["General"], category: "General", confidence: 0 } } });
  });
}
var STRUCTURE_LAYOUT = {
  template: "hierarchy",
  orientation: "vertical",
  theme: "parchment",
  showPhotos: true,
  showTitles: true,
  tierSpacing: 1,
  nodeSize: "md"
};
var MAX_SEATS_PER_COMMITTEE = 40;
var MAX_TIER = 12;
function toBool(value) {
  if (typeof value === "boolean") return value;
  if (typeof value === "string") return value.trim().toLowerCase() === "true";
  return Boolean(value);
}
function parseDocIdList(value) {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === "string" && value.trim()) {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      return [];
    }
  }
  return [];
}
function structureSeatKey(node, index) {
  const raw = typeof node?.id === "string" ? node.id.trim() : "";
  if (raw.length >= 1 && raw.length <= 60) return raw;
  return `seat-${index + 1}`;
}
function buildStructureDocument(rootNode, title, supportingDocIds) {
  const seats = [];
  const usedKeys = /* @__PURE__ */ new Set();
  const uniqueKey = (node, index) => {
    const base = structureSeatKey(node, index);
    let key2 = base;
    let suffix = 2;
    while (usedKeys.has(key2)) {
      const tail = `-${suffix++}`;
      key2 = `${base.slice(0, 60 - tail.length)}${tail}`;
    }
    usedKeys.add(key2);
    return key2;
  };
  const walk = (node, depth, parentKey) => {
    if (!node || typeof node !== "object") return;
    const key2 = uniqueKey(node, seats.length);
    seats.push({ node, key: key2, depth, parentKey });
    const children = Array.isArray(node.children) ? node.children : [];
    for (const child of children) walk(child, depth + 1, key2);
  };
  walk(rootNode, 0, null);
  const committeeName = (title || "Council").trim().slice(0, 120) || "Council";
  const committees = [];
  for (let start = 0; start < seats.length; start += MAX_SEATS_PER_COMMITTEE) {
    const chunk = seats.slice(start, start + MAX_SEATS_PER_COMMITTEE);
    const isFirst = committees.length === 0;
    committees.push({
      key: `executive-${committees.length + 1}`,
      name: isFirst ? committeeName : `${committeeName} (${committees.length + 1})`.slice(0, 120),
      isUnit: isFirst,
      positions: chunk.map((seat, index) => {
        const position = typeof seat.node.position === "string" && seat.node.position.trim() ? seat.node.position.trim().slice(0, 80) : "Officer";
        return {
          key: seat.key,
          title: position,
          tier: Math.max(0, Math.min(MAX_TIER, seat.depth)),
          order: Math.min(999, index),
          maxHolders: 1,
          ...seat.parentKey ? { parentKey: seat.parentKey } : {},
          holders: []
        };
      })
    });
  }
  if (committees.length === 0) {
    committees.push({
      key: "executive-1",
      name: committeeName,
      isUnit: true,
      positions: [
        { key: "seat-1", title: "Officer", tier: 0, order: 0, maxHolders: 1, holders: [] }
      ]
    });
  }
  return {
    schemaVersion: 2,
    layout: STRUCTURE_LAYOUT,
    committees,
    supportingDocIds: Array.isArray(supportingDocIds) ? supportingDocIds.map(String) : [],
    rootNode: rootNode && typeof rootNode === "object" ? rootNode : {}
  };
}
function emptyStructureNode() {
  return {
    id: "root",
    name: "",
    courseYearSection: "",
    studentNumber: "",
    position: "Officer",
    dateAppointed: "",
    termEndDate: "",
    children: []
  };
}
function extractRootNode(document) {
  const doc = document && typeof document === "object" ? document : {};
  if (doc.rootNode && typeof doc.rootNode === "object") return doc.rootNode;
  const committees = Array.isArray(doc.committees) ? doc.committees : [];
  const positions = [];
  for (const committee of committees) {
    if (Array.isArray(committee?.positions)) positions.push(...committee.positions);
  }
  if (positions.length === 0) return emptyStructureNode();
  const nodes = /* @__PURE__ */ new Map();
  positions.forEach((position, index) => {
    const key2 = String(position?.key ?? index);
    const holder = Array.isArray(position?.holders) && position.holders.length > 0 ? position.holders[0] : position?.holder && typeof position.holder === "object" ? position.holder : null;
    const fullName = holder ? holder.fullName || [holder.firstName, holder.middleName, holder.lastName].filter(Boolean).join(" ") : "";
    nodes.set(key2, {
      id: key2,
      name: fullName || "",
      courseYearSection: holder?.courseYearSection || "",
      studentNumber: holder?.studentNumber || "",
      position: position?.title || "Officer",
      dateAppointed: holder?.dateAppointed || "",
      termEndDate: holder?.termEndDate || "",
      children: []
    });
  });
  let root = null;
  positions.forEach((position, index) => {
    const key2 = String(position?.key ?? index);
    const node = nodes.get(key2);
    const parentKey = position?.parentKey ? String(position.parentKey) : "";
    const parent = parentKey ? nodes.get(parentKey) : null;
    if (parent) parent.children.push(node);
    else if (!root) root = node;
  });
  return root ?? Array.from(nodes.values())[0] ?? emptyStructureNode();
}
function mapStructureStatus(value) {
  const status = String(value ?? "").toLowerCase();
  if (status === "approved") return "Approved";
  if (status === "rejected") return "Rejected";
  if (status === "returned") return "Revision Requested";
  if (status === "submitted") return "Received";
  if (status === "draft") return "Draft";
  return "Received";
}
function structureYearRange(startsOn, endsOn) {
  const start = startsOn ? new Date(startsOn) : null;
  const end = endsOn ? new Date(endsOn) : null;
  const startYear = start && !Number.isNaN(start.getTime()) ? start.getUTCFullYear() : null;
  if (!startYear) return "";
  const endYear = end && !Number.isNaN(end.getTime()) ? end.getUTCFullYear() : startYear + 1;
  return `${startYear}-${endYear}`;
}
function parseStructureYearRange(value) {
  const cleaned = String(value ?? "").replace(/[\u2013\u2014]/g, "-").trim();
  const match = cleaned.match(/^(\d{4})(?:\s*-\s*(\d{4}))?/);
  if (match) {
    const startYear = Number(match[1]);
    const endYear = match[2] ? Number(match[2]) : startYear + 1;
    return { startsOn: `${startYear}-06-01`, endsOn: `${endYear}-05-31` };
  }
  const now = (/* @__PURE__ */ new Date()).getFullYear();
  return { startsOn: `${now}-06-01`, endsOn: `${now + 1}-05-31` };
}
function normalizeStructureRow(entry) {
  if (!entry || typeof entry !== "object") return {};
  if ("unit_id" in entry || "term_label" in entry) return entry;
  return {
    id: entry.id,
    unit_id: entry.unitId,
    author_kind: entry.authorKind,
    created_by: entry.createdBy,
    status: entry.status,
    revision: entry.revision,
    template_key: entry.templateKey,
    term_label: entry.termLabel,
    starts_on: entry.startsOn,
    ends_on: entry.endsOn,
    document: entry.document,
    note: entry.note,
    submitted_by: entry.submittedBy,
    submitted_at: entry.submittedAt,
    decided_by: entry.decidedBy,
    decided_at: entry.decidedAt,
    decision_remark: entry.decisionRemark,
    renews_id: entry.renewsId,
    created_at: entry.createdAt,
    updated_at: entry.updatedAt,
    unit_name: entry.unitName,
    unit_type: entry.unitType,
    submitted_by_name: entry.submittedBy,
    decided_by_name: entry.decidedBy
  };
}
function toFrontendStructure(entry) {
  const row = normalizeStructureRow(entry);
  const document = row.document && typeof row.document === "object" ? row.document : {};
  const authorKind = String(row.author_kind ?? "").toLowerCase();
  const unitType = String(row.unit_type ?? "").toLowerCase();
  const isUsgStructure = authorKind === "usg" || unitType === "usg";
  const rawStatus = String(row.status ?? "").toLowerCase();
  return {
    id: row.id,
    createdBy: row.created_by || "",
    councilId: row.unit_id,
    refCode: `GS-${String(row.id ?? "").slice(0, 8).toUpperCase()}`,
    title: row.term_label || "Untitled Structure",
    academicYear: structureYearRange(row.starts_on, row.ends_on),
    summary: row.note || "",
    isUsgStructure,
    authorKind,
    unitType,
    updateCount: row.revision || 0,
    lastUpdatedNote: row.note || "",
    status: mapStructureStatus(row.status),
    submitterName: row.submitted_by_name || "Unknown",
    submittedAt: row.submitted_at ?? void 0,
    reviewStep: rawStatus === "submitted" ? 1 : 4,
    reviewStartedAt: row.submitted_at ?? void 0,
    stepEnteredAt: row.decided_at ?? row.submitted_at ?? void 0,
    declinedAtStep: null,
    reviewerComment: row.decision_remark || "",
    assignedReviewerId: void 0,
    assignedReviewerName: void 0,
    decidedByName: row.decided_by_name || void 0,
    decidedAt: row.decided_at ?? void 0,
    rootNode: extractRootNode(document),
    supportingDocIds: Array.isArray(document.supportingDocIds) ? document.supportingDocIds.map((value) => String(value)) : [],
    checklist: Array.isArray(document.checklist) ? document.checklist : [],
    timeline: Array.isArray(document.timeline) ? document.timeline : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}
async function resolveStructureUnitId(account) {
  if (account?.unitId) return account.unitId;
  const rows = await query(
    `SELECT id FROM public.governance_units
      WHERE organization_id = $1 AND unit_type = 'usg'
      ORDER BY created_at
      LIMIT 1`,
    [account?.organizationId]
  );
  return rows[0]?.id ?? null;
}
var STRUCTURE_ROW_SELECT = `
  SELECT s.id, s.unit_id, s.author_kind, s.created_by, s.status, s.revision,
         s.template_key, s.term_label, s.starts_on, s.ends_on, s.document, s.note,
         s.submitted_by, s.submitted_at, s.decided_by, s.decided_at,
         s.decision_remark, s.renews_id, s.created_at, s.updated_at,
         gu.name as unit_name, gu.unit_type as unit_type,
         a1.display_name as submitted_by_name,
         a2.display_name as decided_by_name
    FROM smartgov.gov_structures s
    LEFT JOIN public.governance_units gu ON gu.id = s.unit_id
    LEFT JOIN smartgov.accounts a1 ON a1.id = s.submitted_by
    LEFT JOIN smartgov.accounts a2 ON a2.id = s.decided_by
`;
function isUsgSideAccount(account, role) {
  if (role?.side === "usg") return true;
  return !account?.isUnitAccount && account?.accountKind !== "lsg";
}
function isUsgStructureRow(row) {
  return String(row.author_kind ?? "").toLowerCase() === "usg" || String(row.unit_type ?? "").toLowerCase() === "usg";
}
function canReadStructure(account, role, row) {
  if (isUsgSideAccount(account, role)) return true;
  if (row.created_by === account?.id) return true;
  return String(row.status ?? "").toLowerCase() === "approved";
}
function canWriteStructure(account, role, row) {
  if (isUsgSideAccount(account, role)) return isUsgStructureRow(row);
  return row.created_by === account?.id && !isUsgStructureRow(row);
}
async function loadStructureRow(organizationId, structureId) {
  const rows = await query(
    `SELECT s.id, s.unit_id, s.author_kind, s.status, s.created_by, s.updated_at, gu.unit_type
       FROM smartgov.gov_structures s
       LEFT JOIN public.governance_units gu ON gu.id = s.unit_id
      WHERE s.id = $1 AND s.organization_id = $2`,
    [structureId, organizationId]
  );
  return rows[0] ?? null;
}
async function readStructure(organizationId, structureId) {
  const rows = await query(`${STRUCTURE_ROW_SELECT} WHERE s.id = $1 AND s.organization_id = $2`, [
    structureId,
    organizationId
  ]);
  return rows[0] ? toFrontendStructure(rows[0]) : null;
}
function registerStructureRoutes(app) {
  app.get("/api/structures", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const url2 = new URL(`http://localhost${req.originalUrl}`);
      const councilId = url2.searchParams.get("councilId") || void 0;
      const isUsg3 = account.accountKind !== "lsg";
      try {
        if (isUsg3) {
          const queueResult = await callRpc("list_structure_queue", {
            p_session_token: token
          });
          if (!queueResult.ok) {
            return { ok: false, message: "Failed to load structures.", status: 400 };
          }
          const allStructures = [
            ...Array.isArray(queueResult.pending) ? queueResult.pending : [],
            ...Array.isArray(queueResult.decided) ? queueResult.decided : [],
            ...Array.isArray(queueResult.drafts) ? queueResult.drafts : []
          ];
          const filtered = councilId && councilId !== "all" ? allStructures.filter((s) => s.unitId === councilId) : allStructures;
          return {
            ok: true,
            data: {
              structures: filtered.map((s) => toFrontendStructure(s))
            }
          };
        } else {
          const queueResult = await callRpc("list_structure_queue", {
            p_session_token: token
          });
          const structures = [];
          if (queueResult.ok) {
            const queued = [
              ...Array.isArray(queueResult.pending) ? queueResult.pending : [],
              ...Array.isArray(queueResult.decided) ? queueResult.decided : [],
              ...Array.isArray(queueResult.drafts) ? queueResult.drafts : []
            ].map((entry) => toFrontendStructure(entry));
            for (const structure of queued) {
              if (!structures.some((item) => item.id === structure.id)) {
                structures.push(structure);
              }
            }
          }
          const usgResult = await query(
            `${STRUCTURE_ROW_SELECT}
             WHERE s.organization_id = $1
               AND (s.author_kind = 'usg' OR gu.unit_type = 'usg')
               AND s.status = 'approved'
             ORDER BY s.created_at DESC
             LIMIT 1`,
            [account.organizationId]
          );
          if (usgResult.length > 0) {
            const usgFrontend = toFrontendStructure(usgResult[0]);
            if (!structures.some((item) => item.id === usgFrontend.id)) {
              structures.push(usgFrontend);
            }
          }
          return { ok: true, data: { structures } };
        }
      } catch {
        return { ok: true, data: { structures: [] } };
      }
    });
  });
  app.get("/api/structures/:id", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      try {
        const row = await loadStructureRow(account.organizationId, req.params.id);
        if (!row || !canReadStructure(account, role, row)) {
          return { ok: false, message: "Structure not found.", status: 404 };
        }
        const structure = await readStructure(account.organizationId, req.params.id);
        if (!structure) {
          return { ok: false, message: "Structure not found.", status: 404 };
        }
        const supportingIds = Array.isArray(structure.supportingDocIds) ? structure.supportingDocIds : [];
        const docRows = await query(
          `SELECT du.storage_path, du.original_name, du.mime_type, du.size_bytes,
                  du.created_at, du.uploaded_by, a.display_name as uploaded_by_name
           FROM smartgov.document_uploads du
           LEFT JOIN smartgov.accounts a ON a.id = du.uploaded_by
           WHERE du.organization_id = $1 AND du.confirmed_at IS NOT NULL
             AND du.storage_path NOT LIKE '%/officer_photo_%'
             AND (
               du.storage_path = ANY($2::text[])
               OR du.storage_path LIKE $3
             )
           ORDER BY du.created_at DESC`,
          [account.organizationId, supportingIds, `%/${req.params.id}/%`]
        );
        return {
          ok: true,
          data: {
            structure,
            documents: docRows.map((d) => ({
              id: d.storage_path,
              name: d.original_name,
              size: d.size_bytes || 0,
              mime: d.mime_type || "application/octet-stream",
              uploadedBy: d.uploaded_by || account.id,
              uploadedByName: d.uploaded_by_name || "Unknown",
              uploadedAt: d.created_at || (/* @__PURE__ */ new Date()).toISOString(),
              currentVersion: 1,
              tags: [],
              classificationLabel: "General",
              versions: [
                {
                  version: 1,
                  fileName: d.original_name,
                  storedPath: d.storage_path,
                  size: d.size_bytes || 0,
                  mime: d.mime_type || "application/octet-stream",
                  uploadedBy: d.uploaded_by || account.id,
                  uploadedByName: d.uploaded_by_name || "Unknown",
                  uploadedAt: d.created_at || (/* @__PURE__ */ new Date()).toISOString()
                }
              ]
            }))
          }
        };
      } catch {
        return { ok: false, message: "Failed to load structure.", status: 500 };
      }
    });
  });
  app.post("/api/structures", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody2(req);
      const { title, academicYear, summary, rootNode: rootNodeRaw, supportingDocIds, submitNow } = body;
      let rootNode = rootNodeRaw;
      if (typeof rootNodeRaw === "string") {
        try {
          rootNode = JSON.parse(rootNodeRaw);
        } catch {
          rootNode = {};
        }
      }
      if (!title || !rootNode) {
        return { ok: false, message: "Title and structure are required.", status: 400 };
      }
      const isLsg = account.accountKind === "lsg";
      if (isLsg && account.unitId) {
        const existingActive = await query(
          `SELECT id, status FROM smartgov.gov_structures
           WHERE organization_id = $1 AND unit_id = $2
             AND status in ('draft','submitted','returned','approved')
           LIMIT 1`,
          [account.organizationId, account.unitId]
        );
        if (existingActive.length > 0) {
          const status = String(existingActive[0].status || "").toLowerCase();
          const label = status === "approved" ? "an approved Government Structure" : status === "submitted" ? "a submitted Government Structure" : status === "returned" ? "a Government Structure waiting for revision" : "a Government Structure draft";
          return {
            ok: false,
            message: `You already have ${label}. Delete it first to create a new one.`,
            status: 400
          };
        }
      }
      const unitId = await resolveStructureUnitId(account);
      if (!unitId) {
        return { ok: false, message: "No unit available for this account.", status: 400 };
      }
      if (!isLsg) {
        const existingUsg = await query(
          `SELECT id FROM smartgov.gov_structures
           WHERE organization_id = $1 AND unit_id = $2
             AND status in ('draft','submitted','returned','approved')
           LIMIT 1`,
          [account.organizationId, unitId]
        );
        if (existingUsg.length > 0) {
          return {
            ok: false,
            message: "You already have a USG Government Structure. Edit it instead.",
            status: 400
          };
        }
      }
      const { startsOn, endsOn } = parseStructureYearRange(academicYear);
      const document = buildStructureDocument(
        rootNode,
        title,
        parseDocIdList(supportingDocIds)
      );
      const shouldSubmit = toBool(submitNow);
      try {
        const result = await callRpc("save_structure_draft_v2", {
          p_session_token: token,
          p_unit_id: unitId,
          p_template_key: "",
          p_term_label: title,
          p_starts_on: startsOn,
          p_ends_on: endsOn,
          p_document: document,
          p_note: summary || ""
        }).catch((error) => {
          if (error?.code === "23505") {
            return {
              ok: false,
              reason: "conflict",
              detail: "You already have a Government Structure in progress. Delete it first to create a new one."
            };
          }
          throw error;
        });
        if (!result.ok) {
          return {
            ok: false,
            message: result.detail || result.reason || "Failed to create structure.",
            status: 400
          };
        }
        const structureId = result.structureId;
        if (shouldSubmit) {
          const submitResult = await callRpc("submit_structure", {
            p_session_token: token,
            p_structure_id: structureId,
            p_note: ""
          });
          if (!submitResult.ok) {
            return {
              ok: false,
              message: submitResult.detail || submitResult.reason || "Failed to submit structure.",
              status: 400
            };
          }
        }
        const structure = await readStructure(account.organizationId, structureId);
        if (!structure) {
          return { ok: false, message: "Created but could not retrieve structure.", status: 500 };
        }
        return { ok: true, data: { structure } };
      } catch (error) {
        console.error("[structure create] error:", error);
        return { ok: false, message: "Failed to create structure.", status: 500 };
      }
    });
  });
  app.patch("/api/structures/:id", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody2(req);
      const { title, academicYear, summary, rootNode: rootNodeRaw, supportingDocIds, updateNote, submitUpdate } = body;
      let rootNode = rootNodeRaw;
      if (typeof rootNodeRaw === "string") {
        try {
          rootNode = JSON.parse(rootNodeRaw);
        } catch {
          rootNode = {};
        }
      }
      const existingRows = await query(
        `SELECT unit_id, updated_at FROM smartgov.gov_structures WHERE id = $1 AND organization_id = $2`,
        [req.params.id, account.organizationId]
      );
      if (existingRows.length === 0) {
        return { ok: false, message: "Structure not found.", status: 404 };
      }
      const accessRow = await loadStructureRow(account.organizationId, req.params.id);
      if (!accessRow || !canWriteStructure(account, role, accessRow)) {
        return { ok: false, message: "You cannot edit this structure.", status: 403 };
      }
      const existingUnitId = existingRows[0].unit_id;
      const { startsOn, endsOn } = parseStructureYearRange(academicYear);
      const document = buildStructureDocument(
        rootNode,
        title || "",
        parseDocIdList(supportingDocIds)
      );
      const shouldSubmit = toBool(submitUpdate);
      try {
        if (isUsgSideAccount(account, role) && isUsgStructureRow(accessRow)) {
          const saved = await callRpc("save_structure_draft_v2", {
            p_session_token: token,
            p_unit_id: existingUnitId,
            p_template_key: "",
            p_term_label: title || "",
            p_starts_on: startsOn,
            p_ends_on: endsOn,
            p_document: document,
            p_note: updateNote || summary || "",
            p_expected_updated_at: null
          });
          if (!saved.ok) {
            return {
              ok: false,
              message: saved.detail || saved.reason || "Failed to update structure.",
              status: 400
            };
          }
          const savedId = String(saved.structureId ?? "");
          if (savedId && savedId !== req.params.id) {
            await query(
              `UPDATE smartgov.gov_structures t
                  SET template_key = d.template_key,
                      term_label = d.term_label,
                      starts_on = d.starts_on,
                      ends_on = d.ends_on,
                      document = d.document,
                      note = d.note,
                      revision = t.revision + 1,
                      status = 'approved',
                      updated_at = now()
                 FROM smartgov.gov_structures d
                WHERE t.id = $1 AND d.id = $2`,
              [req.params.id, savedId]
            );
            await query(`DELETE FROM smartgov.gov_structures WHERE id = $1`, [savedId]);
          } else {
            const submitted = await callRpc("submit_structure", {
              p_session_token: token,
              p_structure_id: req.params.id,
              p_note: ""
            });
            if (!submitted.ok) {
              return {
                ok: false,
                message: submitted.detail || submitted.reason || "Failed to publish structure.",
                status: 400
              };
            }
          }
          const published = await readStructure(account.organizationId, req.params.id);
          if (!published) {
            return { ok: false, message: "Updated but could not retrieve structure.", status: 500 };
          }
          return { ok: true, data: { structure: published } };
        }
        const result = await callRpc("save_structure_draft_v2", {
          p_session_token: token,
          p_unit_id: existingUnitId,
          p_template_key: "",
          p_term_label: title || "",
          p_starts_on: startsOn,
          p_ends_on: endsOn,
          p_document: document,
          p_note: updateNote || summary || "",
          p_expected_updated_at: existingRows[0].updated_at
        });
        if (!result.ok) {
          return {
            ok: false,
            message: result.detail || result.reason || "Failed to update structure.",
            status: 400
          };
        }
        if (shouldSubmit) {
          const submitResult = await callRpc("submit_structure", {
            p_session_token: token,
            p_structure_id: req.params.id,
            p_note: ""
          });
          if (!submitResult.ok) {
            return {
              ok: false,
              message: submitResult.detail || submitResult.reason || "Failed to submit structure.",
              status: 400
            };
          }
        }
        const structure = await readStructure(account.organizationId, req.params.id);
        if (!structure) {
          return { ok: false, message: "Updated but could not retrieve structure.", status: 500 };
        }
        return { ok: true, data: { structure } };
      } catch (error) {
        console.error("[structure update] error:", error);
        return { ok: false, message: "Failed to update structure.", status: 500 };
      }
    });
  });
  app.delete("/api/structures/:id", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      try {
        const rows = await query(
          `SELECT s.id, s.status, s.created_by, s.author_kind, gu.unit_type, s.unit_id
             FROM smartgov.gov_structures s
             LEFT JOIN public.governance_units gu ON gu.id = s.unit_id
            WHERE s.id = $1 AND s.organization_id = $2`,
          [req.params.id, account.organizationId]
        );
        if (rows.length === 0) {
          return { ok: false, message: "Structure not found.", status: 404 };
        }
        const structure = rows[0];
        const isLsg = account.accountKind === "lsg";
        const isOwnLsgStructure = isLsg && structure.unit_id === account.unitId;
        const isUsgStructure = structure.author_kind === "usg" || structure.unit_type === "usg";
        if (isUsgStructure || isOwnLsgStructure) {
        } else {
          if (structure.status !== "draft" && structure.status !== "returned") {
            return { ok: false, message: "Only draft or returned structures can be deleted.", status: 400 };
          }
        }
        await query(`DELETE FROM smartgov.gov_structures WHERE id = $1`, [req.params.id]);
        return { ok: true, data: { ok: true } };
      } catch {
        return { ok: false, message: "Failed to delete structure.", status: 500 };
      }
    });
  });
  app.post("/api/structures/:id/submit", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody2(req);
      const { note } = body;
      try {
        const accessRow = await loadStructureRow(account.organizationId, req.params.id);
        if (!accessRow || !canWriteStructure(account, role, accessRow)) {
          return { ok: false, message: "You cannot modify this structure.", status: 403 };
        }
        const result = await callRpc("submit_structure", {
          p_session_token: token,
          p_structure_id: req.params.id,
          p_note: note || ""
        });
        if (!result.ok) {
          return {
            ok: false,
            message: result.detail || result.reason || "Failed to submit structure.",
            status: 400
          };
        }
        const structure = await readStructure(account.organizationId, req.params.id);
        return { ok: true, data: { structure: structure ?? { id: req.params.id } } };
      } catch {
        return { ok: false, message: "Failed to submit structure.", status: 500 };
      }
    });
  });
  app.post("/api/structures/:id/resubmit", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody2(req);
      const { note } = body;
      try {
        const accessRow = await loadStructureRow(account.organizationId, req.params.id);
        if (!accessRow || !canWriteStructure(account, role, accessRow)) {
          return { ok: false, message: "You cannot modify this structure.", status: 403 };
        }
        const result = await callRpc("submit_structure", {
          p_session_token: token,
          p_structure_id: req.params.id,
          p_note: note || ""
        });
        if (!result.ok) {
          return {
            ok: false,
            message: result.detail || result.reason || "Failed to resubmit structure.",
            status: 400
          };
        }
        const structure = await readStructure(account.organizationId, req.params.id);
        return { ok: true, data: { structure: structure ?? { id: req.params.id } } };
      } catch {
        return { ok: false, message: "Failed to resubmit structure.", status: 500 };
      }
    });
  });
  app.post("/api/structures/:id/start-review", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody2(req);
      try {
        const accessRow = await loadStructureRow(account.organizationId, req.params.id);
        if (!accessRow || !canWriteStructure(account, role, accessRow)) {
          return { ok: false, message: "You cannot modify this structure.", status: 403 };
        }
        const result = await callRpc("submit_structure", {
          p_session_token: token,
          p_structure_id: req.params.id,
          p_note: ""
        });
        if (!result.ok) {
          return {
            ok: false,
            message: result.detail || result.reason || "Failed to start review.",
            status: 400
          };
        }
        const structure = await readStructure(account.organizationId, req.params.id);
        return { ok: true, data: { structure: structure ?? { id: req.params.id } } };
      } catch {
        return { ok: false, message: "Failed to start review.", status: 500 };
      }
    });
  });
  app.post("/api/structures/:id/step", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody2(req);
      const { step, checklist, comment } = body;
      try {
        if (!isUsgSideAccount(account, role)) {
          return { ok: false, message: "Only the university office can advance review steps.", status: 403 };
        }
        const rows = await query(
          `UPDATE smartgov.gov_structures 
           SET updated_at = now()
           WHERE id = $1 AND organization_id = $2
           RETURNING id, status`,
          [req.params.id, account.organizationId]
        );
        if (rows.length === 0) {
          return { ok: false, message: "Structure not found.", status: 404 };
        }
        const structure = await readStructure(account.organizationId, req.params.id);
        return { ok: true, data: { structure: structure ?? { id: req.params.id, step } } };
      } catch {
        return { ok: false, message: "Failed to advance step.", status: 500 };
      }
    });
  });
  app.post("/api/structures/:id/review", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody2(req);
      const { decision, comment, checklist } = body;
      if (!decision) {
        return { ok: false, message: "Decision is required.", status: 400 };
      }
      if (!isUsgSideAccount(account, role)) {
        return { ok: false, message: "Only the university office can review structures.", status: 403 };
      }
      try {
        const result = await callRpc("review_structure", {
          p_session_token: token,
          p_structure_id: req.params.id,
          p_decision: decision.toLowerCase(),
          p_remark: comment || ""
        });
        if (!result.ok) {
          return {
            ok: false,
            message: result.detail || result.reason || "Failed to review structure.",
            status: 400
          };
        }
        const structure = await readStructure(account.organizationId, req.params.id);
        return { ok: true, data: { structure: structure ?? { id: req.params.id, status: decision } } };
      } catch {
        return { ok: false, message: "Failed to review structure.", status: 500 };
      }
    });
  });
  app.post("/api/structures/:id/request-update", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody2(req);
      const { reason } = body;
      const remark = String(reason ?? "").trim();
      if (!remark) {
        return { ok: false, message: "A reason is required to request an update.", status: 400 };
      }
      if (!isUsgSideAccount(account, role)) {
        return {
          ok: false,
          message: "Only the university office can request an update.",
          status: 403
        };
      }
      try {
        const rows = await query(
          `SELECT s.id, s.status, s.created_by, s.author_kind, s.unit_id, gu.unit_type
             FROM smartgov.gov_structures s
             LEFT JOIN public.governance_units gu ON gu.id = s.unit_id
            WHERE s.id = $1 AND s.organization_id = $2`,
          [req.params.id, account.organizationId]
        );
        if (rows.length === 0) {
          return { ok: false, message: "Structure not found.", status: 404 };
        }
        const structure = rows[0];
        if (isUsgStructureRow(structure)) {
          return {
            ok: false,
            message: "Edit the USG structure directly instead of requesting an update.",
            status: 400
          };
        }
        if (String(structure.status ?? "").toLowerCase() !== "approved") {
          return {
            ok: false,
            message: "Only an approved structure can be sent back for an update.",
            status: 400
          };
        }
        if (structure.created_by === account.id) {
          return {
            ok: false,
            message: "You cannot request an update on your own submission.",
            status: 400
          };
        }
        try {
          await query(
            `UPDATE smartgov.gov_structures
                SET status = 'returned',
                    decided_by = $3,
                    decided_at = now(),
                    decision_remark = left($4, 2000),
                    updated_at = now()
              WHERE id = $1 AND organization_id = $2 AND status = 'approved'`,
            [req.params.id, account.organizationId, account.id, remark]
          );
        } catch (error) {
          if (error?.code === "23505") {
            return {
              ok: false,
              message: "This council already has another structure in progress. Resolve or delete that one first.",
              status: 400
            };
          }
          throw error;
        }
        const updated = await readStructure(account.organizationId, req.params.id);
        return {
          ok: true,
          data: {
            structure: updated ?? { id: req.params.id, status: "Revision Requested" }
          }
        };
      } catch (error) {
        console.error("[structure request-update] error:", error);
        return { ok: false, message: "Failed to request an update.", status: 500 };
      }
    });
  });
  app.post("/api/structures/:id/undo", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const body = await readBody2(req);
      const { reason } = body;
      try {
        if (!isUsgSideAccount(account, role)) {
          return { ok: false, message: "Only the university office can undo a decision.", status: 403 };
        }
        const rows = await query(
          `UPDATE smartgov.gov_structures 
           SET status = 'draft', decision_remark = null, decided_by = null, decided_at = null,
               updated_at = now()
           WHERE id = $1 AND organization_id = $2 AND status IN ('submitted', 'returned', 'rejected', 'approved')
           RETURNING id`,
          [req.params.id, account.organizationId]
        );
        if (rows.length === 0) {
          return { ok: false, message: "Structure not found or cannot be undone.", status: 404 };
        }
        const structure = await readStructure(account.organizationId, req.params.id);
        return { ok: true, data: { structure: structure ?? { id: req.params.id } } };
      } catch {
        return { ok: false, message: "Failed to undo decision.", status: 500 };
      }
    });
  });
}
function registerRequirementsRoute(app) {
  app.get("/api/requirements", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      try {
        const res2 = await callRpc("list_requirements", {
          p_session_token: token
        });
        const reqs = Array.isArray(res2.requirements) ? res2.requirements : [];
        return {
          ok: true,
          data: {
            requirements: reqs.map((r) => ({
              id: r.id,
              councilId: r.unitId || account.unitId || "",
              title: r.title || "Untitled Requirement",
              docType: r.doc_type || "General Requirement",
              description: r.description || "",
              deadline: r.due_date || (/* @__PURE__ */ new Date()).toISOString().slice(0, 10),
              assignedCouncilIds: [r.unitId || account.unitId || ""],
              tiles: r.tiles || [],
              relatedEventId: r.related_event_id || void 0,
              relatedEventTitle: r.related_event_title || void 0,
              issuedByName: r.issued_by_name || "System",
              councilsStatus: []
            }))
          }
        };
      } catch {
        return { ok: true, data: { requirements: [] } };
      }
    });
  });
}
function registerUsersRoute(app) {
  app.get("/api/users", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const isUsg3 = account.accountKind !== "lsg";
      try {
        const res2 = await callRpc("list_users", {
          p_session_token: token
        });
        const users = Array.isArray(res2.users) ? res2.users : [];
        const scoped = isUsg3 ? users : users.filter((u) => u.unitId === account.unitId);
        return {
          ok: true,
          data: {
            users: scoped.map((u) => ({
              id: u.id,
              authUserId: u.auth_user_id || void 0,
              councilId: u.unitId || account.unitId || "",
              name: u.account_name || u.name || "Unknown",
              email: u.account_email || u.email || "",
              role: u.account_kind === "usg" ? "usg_president" : "lsg_president",
              title: u.title || "Council General Account",
              active: Boolean(u.is_active),
              verificationStatus: u.verification_status || "verified",
              verifiedBy: u.verified_by || void 0,
              verifiedAt: u.verified_at || void 0,
              rejectionReason: u.rejection_reason || void 0,
              createdBy: u.created_by || "",
              createdAt: u.created_at || (/* @__PURE__ */ new Date()).toISOString(),
              updatedAt: u.updated_at || (/* @__PURE__ */ new Date()).toISOString()
            }))
          }
        };
      } catch {
        return { ok: true, data: { users: [] } };
      }
    });
  });
  app.post("/api/users/:id/verify", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      const { decision, reason } = req.body || {};
      try {
        const res2 = await callRpc("verify_user", {
          p_session_token: token,
          p_user_id: req.params.id,
          p_decision: decision,
          p_reason: reason || ""
        });
        if (!res2.ok) return { ok: false, message: messageFor(res2.reason), status: 400 };
        return { ok: true, data: { user: { id: req.params.id } } };
      } catch {
        return { ok: false, message: "Verification failed.", status: 400 };
      }
    });
  });
}
function registerInvitesRoute(app) {
  app.get("/api/invites", async (req, res) => {
    await authedHandler(req, res, async (token, account, role) => {
      try {
        const res2 = await callRpc("list_invites", {
          p_session_token: token
        });
        if (!res2.ok) {
          return { ok: false, message: messageFor(res2.reason), status: 400 };
        }
        return { ok: true, data: { invites: res2.invites ?? [] } };
      } catch {
        return { ok: false, message: "Failed to load invitations.", status: 500 };
      }
    });
  });
}
function registerCompatRoutes(app) {
  registerHealthRoute(app);
  registerSubmissionsRoute(app);
  registerAlertsRoute(app);
  registerComplianceRoute(app);
  registerAuditRoute(app);
  registerDocumentsRoute(app);
  registerStructureRoutes(app);
  registerRequirementsRoute(app);
  registerUsersRoute(app);
  registerInvitesRoute(app);
}
function normalizeSubmission(task, account) {
  return {
    id: task.id,
    councilId: task.unitId || account.unitId || "",
    refCode: task.ref_code || `SG-${(task.id || "").slice(0, 8).toUpperCase()}`,
    title: task.title || task.details || "Untitled Submission",
    docType: task.doc_type || "General Requirement",
    status: task.status || "Draft",
    submitterName: task.submitted_by || account.displayName || "Unknown",
    relatedEvent: task.related_event || "",
    eventId: task.related_event_id || void 0,
    requirementId: task.requirement_id || void 0,
    customSlots: task.custom_slots || [],
    amountRequested: task.amount_requested || 0,
    linkedResolutionRef: task.linked_resolution_ref || void 0,
    description: task.details || "",
    assignedReviewerId: task.assigned_reviewer_id || void 0,
    assignedReviewerName: task.assigned_reviewer_name || void 0,
    reviewerComment: task.reviewer_comment || "",
    enteredVerificationAt: task.entered_verification_at || void 0,
    submittedAt: task.submitted_at || task.created_at || void 0,
    decidedAt: task.decided_at || void 0,
    reviewStep: task.review_step || 1,
    reviewStartedAt: task.review_started_at || void 0,
    stepEnteredAt: task.step_entered_at || void 0,
    declinedAtStep: task.declined_at_step || void 0,
    decidedByName: task.decided_by_name || void 0,
    checklist: task.checklist || [],
    timeline: task.timeline || [],
    createdBy: task.created_by || account.id || "",
    createdAt: task.created_at || (/* @__PURE__ */ new Date()).toISOString(),
    updatedAt: task.updated_at || (/* @__PURE__ */ new Date()).toISOString()
  };
}

// server/routes.inbox.ts
import express from "express";
init_rpc();
var UMBRELLA_SUBJECT = "usg-umbrella";
function dmSubject(a, b) {
  const [x, y] = [a, b].sort();
  return `dm:${x}:${y}`;
}
async function readJsonBody(req) {
  return readBody2(req);
}
async function findConversation(orgId, subject) {
  const rows = await query(
    `select id from smartgov.conversations
      where organization_id = $1 and subject = $2 limit 1`,
    [orgId, subject]
  );
  return rows[0]?.id ?? null;
}
async function ensureConversation(orgId, subject, by) {
  const existing = await findConversation(orgId, subject);
  if (existing) return existing;
  try {
    await query(
      `insert into smartgov.conversations (organization_id, subject, created_by)
       select $1, $2, $3
        where not exists (
          select 1 from smartgov.conversations where organization_id = $1 and subject = $2
        )`,
      [orgId, subject, by]
    );
  } catch {
  }
  const created = await findConversation(orgId, subject);
  if (!created) throw new Error("conversation could not be created");
  return created;
}
async function ensureParticipant(conversationId, accountId) {
  await query(
    `insert into smartgov.conversation_participants (conversation_id, account_id)
     values ($1, $2)
     on conflict (conversation_id, account_id) do update set deleted_at = null`,
    [conversationId, accountId]
  );
}
async function markRead(conversationId, accountId) {
  await query(
    `update smartgov.conversation_participants
        set last_read_at = now()
      where conversation_id = $1 and account_id = $2`,
    [conversationId, accountId]
  );
}
async function withActivity(threads, accountId) {
  const ids = threads.map((t) => t.conversationId).filter(Boolean);
  if (ids.length === 0) return threads.map((t) => ({ ...t, unreadCount: 0, lastMessage: null }));
  const unreadRows = await query(
    `select m.conversation_id, count(*)::int as unread
       from smartgov.messages m
       join smartgov.conversation_participants cp
         on cp.conversation_id = m.conversation_id and cp.account_id = $2
      where m.conversation_id = any($1::uuid[])
        and m.sender_id <> $2 and m.unsent_at is null
        and (cp.last_read_at is null or m.created_at > cp.last_read_at)
      group by m.conversation_id`,
    [ids, accountId]
  );
  const lastRows = await query(
    `select distinct on (m.conversation_id) m.conversation_id, m.body, m.created_at, a.display_name as sender_name
       from smartgov.messages m
       join smartgov.accounts a on a.id = m.sender_id
      where m.conversation_id = any($1::uuid[]) and m.unsent_at is null
      order by m.conversation_id, m.created_at desc`,
    [ids]
  );
  const unread = new Map(unreadRows.map((r) => [r.conversation_id, r.unread]));
  const last = new Map(lastRows.map((r) => [r.conversation_id, r]));
  return threads.map((t) => {
    const row = last.get(t.conversationId);
    return {
      ...t,
      unreadCount: unread.get(t.conversationId) ?? 0,
      lastMessage: row ? { senderName: row.sender_name, text: row.body, createdAt: row.created_at } : null
    };
  });
}
async function resolveThread(key2, orgId, accountId, accountKind) {
  if (key2 === "channel:usg-umbrella") {
    const conversationId2 = await ensureConversation(orgId, UMBRELLA_SUBJECT, accountId);
    await query(
      `insert into smartgov.conversation_participants (conversation_id, account_id)
       select $1, a.id from smartgov.accounts a
        where a.organization_id = $2 and a.status = 'active'
       on conflict (conversation_id, account_id) do update set deleted_at = null`,
      [conversationId2, orgId]
    );
    return {
      conversationId: conversationId2,
      title: "USG Umbrella",
      subtitle: "All USG and LSG officers",
      kind: "channel"
    };
  }
  if (!key2.startsWith("dm:")) return null;
  const otherId = key2.slice(3);
  if (!otherId) return null;
  const members = await query(
    `select a.id, a.email, a.display_name,
            coalesce(nullif(gu.address, ''), gu.name, o.campus_name, 'University Student Government') as location
       from smartgov.accounts a
       left join public.governance_units gu on gu.id = a.unit_id
       join public.organizations o on o.id = a.organization_id
      where a.id = $1 and a.organization_id = $2 and a.status = 'active'
        and (a.account_kind = 'lsg' or $3 = 'lsg')
      limit 1`,
    [otherId, orgId, accountKind]
  );
  const member = members[0];
  if (!member) return null;
  const conversationId = await ensureConversation(orgId, dmSubject(accountId, otherId), accountId);
  await ensureParticipant(conversationId, accountId);
  await ensureParticipant(conversationId, otherId);
  return {
    conversationId,
    title: member.display_name || member.email,
    subtitle: `${member.location} \xB7 ${member.email}`,
    kind: "dm"
  };
}
async function toggleReaction(mid, aid, reaction) {
  const existing = await query(
    `select reaction from smartgov.message_reactions where message_id=$1 and account_id=$2 limit 1`,
    [mid, aid]
  );
  if (existing[0]?.reaction === reaction) {
    await query(
      `delete from smartgov.message_reactions where message_id=$1 and account_id=$2`,
      [mid, aid]
    );
  } else {
    await query(
      `insert into smartgov.message_reactions (message_id, account_id, reaction)
       values ($1,$2,$3)
       on conflict (message_id, account_id)
       do update set reaction = excluded.reaction, created_at = now()`,
      [mid, aid, reaction]
    );
  }
  const rows = await query(
    `select jsonb_agg(jsonb_build_object('emoji', reaction, 'userId', account_id)) as reactions from smartgov.message_reactions where message_id=$1`,
    [mid]
  );
  return rows[0]?.reactions ?? [];
}
function registerInboxRoutes(app) {
  app.use("/api/inbox", express.json({ limit: "1mb" }));
  app.get("/api/inbox/overview", async (req, res) => {
    await authedHandler(req, res, async (_token, account) => {
      const orgId = account.organizationId;
      if (!orgId) return { ok: false, message: "No organization.", status: 400 };
      const umbrellaId = await ensureConversation(orgId, UMBRELLA_SUBJECT, account.id);
      await query(
        `insert into smartgov.conversation_participants (conversation_id, account_id)
         select $1, a.id from smartgov.accounts a
          where a.organization_id = $2 and a.status = 'active'
         on conflict (conversation_id, account_id) do update set deleted_at = null`,
        [umbrellaId, orgId]
      );
      const members = await query(
        `select a.id, a.email, a.display_name,
                coalesce(nullif(gu.address, ''), gu.name, o.campus_name, 'University Student Government') as location
           from smartgov.accounts a
           left join public.governance_units gu on gu.id = a.unit_id
           join public.organizations o on o.id = a.organization_id
          where a.organization_id = $1 and a.status = 'active' and a.id <> $2
            and (a.account_kind = 'lsg' or $3 = 'lsg')
          order by a.display_name nulls last, a.email`,
        [orgId, account.id, account.accountKind]
      );
      const conversations = [
        { id: "channel:usg-umbrella", title: "USG Umbrella", subtitle: "All USG and LSG officers", kind: "channel", conversationId: umbrellaId }
      ];
      for (const member of members) {
        const dmId = await findConversation(orgId, dmSubject(account.id, member.id));
        conversations.push({
          id: `dm:${member.id}`,
          title: member.display_name || member.email,
          subtitle: `${member.location} \xB7 ${member.email}`,
          kind: "dm",
          conversationId: dmId ?? void 0
        });
      }
      return { ok: true, data: { members, threads: await withActivity(conversations, account.id) } };
    });
  });
  app.get("/api/inbox/threads/:key/messages", async (req, res) => {
    await authedHandler(req, res, async (_token, account) => {
      const orgId = account.organizationId;
      if (!orgId) return { ok: false, message: "No organization.", status: 400 };
      const thread = await resolveThread(String(req.params.key), orgId, account.id, account.accountKind);
      if (!thread) return { ok: false, message: "Conversation not found.", status: 404 };
      await markRead(thread.conversationId, account.id);
      const rows = await query(
        `select m.id, m.sender_id, a.display_name as sender_name, m.body, m.created_at, m.unsent_at,
                coalesce((
                  select jsonb_agg(jsonb_build_object('emoji', r.reaction, 'userId', r.account_id))
                    from smartgov.message_reactions r
                   where r.message_id = m.id
                ), '[]'::jsonb) as reactions
           from smartgov.messages m
           join smartgov.accounts a on a.id = m.sender_id
          where m.conversation_id = $1
          order by m.created_at asc
          limit 300`,
        [thread.conversationId]
      );
      const messages = rows.map((r) => ({
        id: r.id,
        senderId: r.sender_id,
        senderName: r.sender_name,
        text: r.unsent_at ? "" : r.body,
        createdAt: r.created_at,
        readBy: [],
        reactions: Array.isArray(r.reactions) ? r.reactions : [],
        unsent: Boolean(r.unsent_at)
      }));
      return { ok: true, data: { messages } };
    });
  });
  app.post("/api/inbox/threads/:key/messages", async (req, res) => {
    await authedHandler(req, res, async (_token, account) => {
      const orgId = account.organizationId;
      if (!orgId) return { ok: false, message: "No organization.", status: 400 };
      const body = await readJsonBody(req);
      const text = typeof body.text === "string" ? body.text.trim() : "";
      if (!text) return { ok: false, message: "Write something before sending.", status: 400 };
      if (text.length > 4e3) return { ok: false, message: "That message is too long.", status: 400 };
      const thread = await resolveThread(String(req.params.key), orgId, account.id, account.accountKind);
      if (!thread) return { ok: false, message: "Conversation not found.", status: 404 };
      const rows = await query(
        `insert into smartgov.messages (conversation_id, sender_id, body)
         values ($1, $2, $3) returning id, created_at`,
        [thread.conversationId, account.id, text]
      );
      await query(`update smartgov.conversations set updated_at = now() where id = $1`, [thread.conversationId]);
      return { ok: true, data: { message: { id: rows[0].id, createdAt: rows[0].created_at } } };
    });
  });
  app.post("/api/inbox/messages/:id/reactions", async (req, res) => {
    await authedHandler(req, res, async (_token, account) => {
      const body = await readJsonBody(req);
      const reaction = String(body.reaction ?? "").trim().slice(0, 24);
      if (!reaction) return { ok: false, message: "Choose a reaction.", status: 400 };
      const id = String(req.params.id);
      const ok = await query(
        `select 1 from smartgov.messages m join smartgov.conversation_participants cp on cp.conversation_id=m.conversation_id where m.id=$1 and cp.account_id=$2 limit 1`,
        [id, account.id]
      );
      if (!ok[0]) return { ok: false, message: "Conversation not found.", status: 404 };
      return { ok: true, data: { reactions: await toggleReaction(id, account.id, reaction) } };
    });
  });
  app.post("/api/inbox/messages/:id/unsent", async (req, res) => {
    await authedHandler(req, res, async (_token, account) => {
      const rows = await query(
        `update smartgov.messages set unsent_at = now()
          where id = $1 and sender_id = $2 returning id`,
        [String(req.params.id), account.id]
      );
      if (!rows[0]) return { ok: false, message: "Only the sender can unsend a message.", status: 403 };
      return { ok: true, data: {} };
    });
  });
}

// server/app.ts
var SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
};
var REDIRECTS = [
  ["/usg/manage", "/usg"],
  ["/usg/messages", "/usg"],
  ["/usg/request", "/usg"],
  ["/usg/events", "/usg"],
  ["/usg/forms", "/usg"],
  ["/usg/settings", "/usg"],
  ["/usg/survey", "/usg"],
  ["/usg/surveys", "/usg"],
  ["/usg/surveys/:id", "/usg"],
  ["/usg/personal-requests", "/usg"],
  ["/usg/resolutions", "/usg"],
  ["/usg/officers", "/usg"],
  ["/usg/accounts", "/usg"],
  ["/usg/invites", "/usg"],
  ["/usg/umbrella", "/usg"],
  ["/usg/structure", "/usg"],
  ["/lsg/manage", "/lsg"],
  ["/lsg/messages", "/lsg"],
  ["/lsg/request", "/lsg"],
  ["/lsg/events", "/lsg"],
  ["/lsg/forms", "/lsg"],
  ["/lsg/settings", "/lsg"],
  ["/lsg/survey", "/lsg"],
  ["/lsg/surveys", "/lsg"],
  ["/lsg/surveys/:id", "/lsg"],
  ["/lsg/personal-requests", "/lsg"],
  ["/lsg/resolutions", "/lsg"],
  ["/feedback/f/:token", "/"],
  ["/forms/:type/:key", "/"],
  ["/org-chart", "/usg"],
  ["/my-council", "/usg"],
  ["/my-council/structure", "/usg"],
  ["/structure/editor", "/usg"],
  ["/structure/preview", "/usg"]
];
function createApp() {
  const app = express2();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((req, res, next) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    if (req.path.startsWith("/api/")) res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use(express2.urlencoded({ extended: true, limit: "10mb" }));
  for (const [source, destination] of REDIRECTS) {
    app.get(source, (_req, res) => res.redirect(307, destination));
  }
  registerRouteModules(app, routeModules);
  registerCompatRoutes(app);
  registerInboxRoutes(app);
  app.use("/api", (req, res) => {
    const rest = req.originalUrl.slice("/api".length);
    if (rest.startsWith("/assets/") || rest === "/favicon.ico" || rest.startsWith("/_next/")) {
      res.sendFile(path2.join(clientDir, rest), (err) => {
        if (err) res.status(404).json({ ok: false, message: "Not found." });
      });
      return;
    }
    res.sendFile(path2.join(clientDir, "index.html"));
  });
  const clientDir = path2.resolve(process.cwd(), "dist/client");
  app.use(
    express2.static(clientDir, {
      index: false,
      fallthrough: true,
      setHeaders(res, filePath) {
        const hashed = filePath.replace(/\\/g, "/").includes("/assets/");
        res.setHeader(
          "Cache-Control",
          hashed ? "public, max-age=31536000, immutable" : "public, max-age=3600"
        );
      }
    })
  );
  app.get("/{*splat}", (_req, res) => {
    res.sendFile(path2.join(clientDir, "index.html"));
  });
  return app;
}

// server/vercel-entry.ts
var vercel_entry_default = createApp();
export {
  vercel_entry_default as default
};
