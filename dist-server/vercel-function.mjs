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
  callRpc: () => callRpc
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
      // `true` keeps Node's default certificate verification. Local development
      // URLs are the only plain-text exception; a bad remote chain falls back
      // to Supabase rather than being silently accepted here.
      ssl: url2.includes("localhost") || url2.includes("127.0.0.1") ? false : true,
      application_name: "smartgov_rpc"
    });
    next.on("error", (error) => {
      console.error("[rpc] idle client error", error);
    });
    globalForRpc.__smartgovRpcPool = next;
  }
  return globalForRpc.__smartgovRpcPool;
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
  const cache = signatures();
  const cached = cache.get(name);
  if (cached) return cached.find((item) => item.arity === arity) ?? null;
  const { rows } = await pool().query(
    `select p.proname, p.proargnames, p.proargmodes, p.pronargs, p.proretset
       from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname = $1
         and p.prokind = 'f'
       order by p.pronargs, p.oid`,
    [name]
  );
  const found = rows.map((row) => {
    const size = Number(row.pronargs);
    return {
      names: inputNames(row.proargnames, row.proargmodes, size),
      arity: size,
      setReturning: Boolean(row.proretset)
    };
  });
  cache.set(name, found);
  return found.find((item) => item.arity === arity) ?? null;
}
function quoteIdentifier(value) {
  return `"${value.replace(/"/g, '""')}"`;
}
async function callDirect(fn, args) {
  const arity = Object.keys(args).length;
  const signature = await signatureFor(fn, arity);
  const params = signature?.names?.length ? signature.names.map((key2) => args[key2]) : Object.values(args);
  if (signature?.names?.length && params.some((value) => value === void 0)) {
    throw new Error(`RPC "${fn}" is missing an argument.`);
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
import express from "express";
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
    `Your SmartGov reset code is: ${opts.code}`,
    "",
    `It expires in ${opts.minutes} minutes.`,
    "Enter it on the sign-in page to set a new password.",
    "If this was not you, ignore this email."
  ].join("\n");
  return { to: opts.to, subject: `Reset your SmartGov password`, html, text };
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
          minutes: OTP_MINUTES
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
  file_too_large: "That file is larger than the 10 MB limit for one item.",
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
      p_unit_id: targetUnitId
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

// src/pages/api/notifications/[id]/delete/route.ts
var route_exports19 = {};
__export(route_exports19, {
  DELETE: () => DELETE,
  runtime: () => runtime19
});
init_rpc();
var runtime19 = "nodejs";
async function DELETE(_request, ctx) {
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
var route_exports20 = {};
__export(route_exports20, {
  POST: () => POST13,
  runtime: () => runtime20
});
init_rpc();
var runtime20 = "nodejs";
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
var route_exports21 = {};
__export(route_exports21, {
  POST: () => POST14,
  runtime: () => runtime21
});
init_rpc();
var runtime21 = "nodejs";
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

// src/pages/api/notifications/route.ts
var route_exports22 = {};
__export(route_exports22, {
  GET: () => GET8,
  runtime: () => runtime22
});
init_rpc();
var runtime22 = "nodejs";
async function GET8(request) {
  const token = await readSessionToken();
  if (!token) {
    return NextResponse.json({ ok: false, message: "Sign in to continue." }, { status: 401 });
  }
  const url2 = new URL(request.url);
  const limit = Number(url2.searchParams.get("limit") ?? 50);
  try {
    const res = await callRpc(
      "list_notifications",
      { p_session_token: token, p_limit: limit }
    );
    if (!res.ok) {
      return NextResponse.json({ ok: false, message: messageFor(res.reason) }, { status: 400 });
    }
    return NextResponse.json({ ok: true, notifications: res.notifications ?? [], unreadCount: res.unreadCount ?? 0 });
  } catch (error) {
    console.error("[notifications:list]", error);
    return NextResponse.json({ ok: false, message: messageFor("retry") }, { status: 503 });
  }
}

// src/pages/api/notifications/unread/route.ts
var route_exports23 = {};
__export(route_exports23, {
  GET: () => GET9,
  runtime: () => runtime23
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
var runtime23 = "nodejs";
async function GET9() {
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

// src/pages/api/organization/route.ts
var route_exports24 = {};
__export(route_exports24, {
  POST: () => POST15,
  runtime: () => runtime24
});
init_rpc();
var runtime24 = "nodejs";
var IP_LIMIT14 = 12;
var IP_WINDOW_MS14 = 10 * 6e4;
var GOVERNANCE_MODELS = ["federated", "unitary"];
var MEMBER_ROLES = ["usg_officer", "lsg_officer", "council_officer", "advisor"];
var UNIT_TYPES = ["usg", "lsg", "college", "campus", "department", "council"];
async function POST15(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, message: "Malformed request." }, { status: 400 });
  }
  const limit = rateLimit(`organization:ip:${clientIp(req)}`, IP_LIMIT14, IP_WINDOW_MS14);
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

// src/pages/api/portal/session/route.ts
var route_exports25 = {};
__export(route_exports25, {
  GET: () => GET10,
  dynamic: () => dynamic2,
  runtime: () => runtime25
});
init_rpc();

// src/lib/auth/workspace.ts
init_rpc();
async function resolveWorkspaceRole() {
  const token = await readSessionToken();
  const data = await callRpc("account_workspace_role", {
    p_session_token: token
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
var runtime25 = "nodejs";
var dynamic2 = "force-dynamic";
async function GET10() {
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
    account,
    role,
    dashboard,
    units: unitChart.ok === false ? [] : unitChart.units ?? [],
    notifications: notificationResult.notifications ?? [],
    unreadCount: notificationResult.unreadCount ?? 0,
    budget
  });
}

// src/pages/api/tasks/[id]/decision/route.ts
var route_exports26 = {};
__export(route_exports26, {
  POST: () => POST16,
  runtime: () => runtime26
});
init_rpc();
var runtime26 = "nodejs";
async function POST16(request, ctx) {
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
var route_exports27 = {};
__export(route_exports27, {
  POST: () => POST17,
  runtime: () => runtime27
});
init_rpc();
var runtime27 = "nodejs";
async function POST17(_request, ctx) {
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

// src/pages/api/tasks/[id]/open/route.ts
var route_exports28 = {};
__export(route_exports28, {
  POST: () => POST18,
  runtime: () => runtime28
});
init_rpc();
var runtime28 = "nodejs";
async function POST18(request, ctx) {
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

// src/pages/api/tasks/[id]/publish/route.ts
var route_exports29 = {};
__export(route_exports29, {
  POST: () => POST19,
  runtime: () => runtime29
});
init_rpc();
var runtime29 = "nodejs";
async function POST19(_request, ctx) {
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
var route_exports30 = {};
__export(route_exports30, {
  POST: () => POST20,
  runtime: () => runtime30
});
init_rpc();
var runtime30 = "nodejs";
async function POST20(request, ctx) {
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
var route_exports31 = {};
__export(route_exports31, {
  GET: () => GET11,
  runtime: () => runtime31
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
  const asText = typeof value === "number" ? String(value) : typeof value === "string" ? value : null;
  if (!asText || !/^\d+$/.test(asText)) return null;
  const oid = Number(asText);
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
var runtime31 = "nodejs";
function statusForReason(reason) {
  if (reason === "unauthenticated") return 401;
  if (reason === "rate_limited") return 429;
  if (reason === "forbidden") return 403;
  return 400;
}
async function GET11(req, ctx) {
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
var route_exports32 = {};
__export(route_exports32, {
  POST: () => POST21,
  runtime: () => runtime32
});
init_rpc();
var runtime32 = "nodejs";
async function POST21(request, ctx) {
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
var route_exports33 = {};
__export(route_exports33, {
  GET: () => GET12,
  dynamic: () => dynamic3,
  runtime: () => runtime33
});
init_rpc();
var runtime33 = "nodejs";
var dynamic3 = "force-dynamic";
function isUsg(account) {
  return Boolean(account && account.accountKind !== "lsg");
}
async function GET12(_request, ctx) {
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

// src/pages/api/tasks/[id]/submit/route.ts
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
var route_exports35 = {};
__export(route_exports35, {
  POST: () => POST23,
  runtime: () => runtime35
});
init_rpc();
var runtime35 = "nodejs";
async function POST23(request, ctx) {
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
var route_exports36 = {};
__export(route_exports36, {
  GET: () => GET13,
  POST: () => POST24,
  dynamic: () => dynamic4,
  runtime: () => runtime36
});
init_rpc();
var runtime36 = "nodejs";
var dynamic4 = "force-dynamic";
function isUsg2(account) {
  return Boolean(account && account.accountKind !== "lsg");
}
async function GET13(request) {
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
      return NextResponse.json({ ok: true, scope: res2.scope ?? "organization", tasks: res2.tasks ?? [] });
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
async function POST24(request) {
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

// src/pages/api/units/route.ts
var route_exports37 = {};
__export(route_exports37, {
  GET: () => GET14,
  dynamic: () => dynamic5,
  runtime: () => runtime37
});
init_rpc();
var runtime37 = "nodejs";
var dynamic5 = "force-dynamic";
async function GET14() {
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
var route_exports38 = {};
__export(route_exports38, {
  POST: () => POST25
});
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

// src/pages/api/uploads/route.ts
function fail(reason, status = 400) {
  return NextResponse.json({ ok: false, message: messageFor(reason) }, { status });
}
function okWith(body, status = 200) {
  return NextResponse.json({ ok: true, ...body }, { status });
}
function readCount(value) {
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
    return fail("invalid_request");
  }
  const offset = readCount(offsetHeader);
  const total = readCount(totalHeader);
  if (offset === null || total === null) return fail("invalid_request");
  if (total < 1 || total > MAX_FILE_BYTES) return fail("file_too_large");
  const bytes = Buffer.from(await req.arrayBuffer());
  if (bytes.length === 0) return fail("invalid_request");
  if (offset + bytes.length > total) return fail("invalid_request");
  if (bytes.length > UPLOAD_CHUNK_BYTES) return fail("file_too_large");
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
  if (!result.ok) return fail(result.reason ?? "retry");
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
    return fail("invalid_request");
  }
  const action = body.action;
  const storagePath = typeof body.storagePath === "string" ? body.storagePath : null;
  if (action === "abort") {
    if (!storagePath) return fail("invalid_request");
    const result = await callRpc("discard_document_upload", {
      p_session_token: token,
      p_storage_path: storagePath
    });
    return okWith({ aborted: result.ok === true });
  }
  if (action === "claim") {
    const fileName = typeof body.fileName === "string" ? sanitizeFileName(body.fileName) : "";
    const sizeBytes = readCount(body.sizeBytes);
    const taskId = typeof body.taskId === "string" ? body.taskId : "";
    const requirementId = typeof body.requirementId === "string" ? body.requirementId : "";
    const version = readCount(body.version);
    const target = body.target === "task_assignment" ? "task_assignment" : body.target === "task_requirement" ? "task_requirement" : null;
    if (!target || !fileName || sizeBytes === null) return fail("invalid_request");
    if (sizeBytes < 1 || sizeBytes > MAX_FILE_BYTES) return fail(sizeBytes < 1 ? "invalid_request" : "file_too_large");
    if (version === null || version < 1 || version > 50) return fail("invalid_request");
    if (!UUID_RE4.test(taskId)) return fail("invalid_request");
    const account = await currentAccount();
    if (!account?.organizationId) return fail("no_organization", 403);
    if (target === "task_requirement") {
      if (!UUID_RE4.test(requirementId)) return fail("invalid_request");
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
      if (!result2.ok) return fail(result2.reason ?? "retry");
      return okWith({ storagePath: result2.storagePath ?? path4, writtenBytes: result2.writtenBytes ?? 0 });
    }
    let unitId = typeof body.unitId === "string" ? body.unitId : "";
    if (!UUID_RE4.test(unitId)) {
      unitId = await resolveUnitId(token);
    }
    if (!UUID_RE4.test(unitId)) return fail("invalid_request");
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
    if (!result.ok) return fail(result.reason ?? "retry");
    return okWith({ storagePath: result.storagePath ?? path3, writtenBytes: result.writtenBytes ?? 0 });
  }
  if (action === "commit") {
    const actualBytes = readCount(body.actualBytes);
    if (!storagePath || actualBytes === null) return fail("invalid_request");
    const result = await callRpc("confirm_document_upload", {
      p_session_token: token,
      p_storage_path: storagePath,
      p_actual_bytes: actualBytes
    });
    if (!result.ok) return fail(result.reason ?? "retry");
    return okWith({ storagePath, actualBytes });
  }
  return fail("invalid_request");
}
async function POST25(req) {
  const token = await readSessionToken();
  if (!token) return fail("unauthenticated", 401);
  try {
    return req.headers.get("x-smartgov-offset") !== null ? await handleChunk(req, token) : await handleJson(req, token);
  } catch (error) {
    console.error("document upload failed", error);
    return fail("retry", 503);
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
  { path: "/api/invites/accept", module: route_exports11 },
  { path: "/api/invites/cancel", module: route_exports12 },
  { path: "/api/invites/probe", module: route_exports13 },
  { path: "/api/invites/resend", module: route_exports14 },
  { path: "/api/invites/resend-code", module: route_exports15 },
  { path: "/api/invites", module: route_exports16 },
  { path: "/api/invites/verify-otp", module: route_exports17 },
  { path: "/api/locations", module: route_exports18 },
  { path: "/api/notifications/:id/delete", module: route_exports19 },
  { path: "/api/notifications/:id/read", module: route_exports20 },
  { path: "/api/notifications/read-all", module: route_exports21 },
  { path: "/api/notifications", module: route_exports22 },
  { path: "/api/notifications/unread", module: route_exports23 },
  { path: "/api/organization", module: route_exports24 },
  { path: "/api/portal/session", module: route_exports25 },
  { path: "/api/tasks/:id/decision", module: route_exports26 },
  { path: "/api/tasks/:id/discard", module: route_exports27 },
  { path: "/api/tasks/:id/open", module: route_exports28 },
  { path: "/api/tasks/:id/publish", module: route_exports29 },
  { path: "/api/tasks/:id/requirements/:reqId/answer", module: route_exports30 },
  { path: "/api/tasks/:id/requirements/:reqId/file", module: route_exports31 },
  { path: "/api/tasks/:id/requirements/:reqId/review", module: route_exports32 },
  { path: "/api/tasks/:id", module: route_exports33 },
  { path: "/api/tasks/:id/submit", module: route_exports34 },
  { path: "/api/tasks/:id/withdraw", module: route_exports35 },
  { path: "/api/tasks", module: route_exports36 },
  { path: "/api/units", module: route_exports37 },
  { path: "/api/uploads", module: route_exports38 }
];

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
  ["/survey/:id", "/"],
  ["/feedback/f/:token", "/"],
  ["/forms/:type/:key", "/"],
  ["/org-chart", "/usg"],
  ["/my-council", "/usg"],
  ["/my-council/structure", "/usg"],
  ["/structure/editor", "/usg"],
  ["/structure/preview", "/usg"]
];
function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((_req, res, next) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    next();
  });
  for (const [source, destination] of REDIRECTS) {
    app.get(source, (_req, res) => res.redirect(307, destination));
  }
  registerRouteModules(app, routeModules);
  app.use("/api", (_req, res) => {
    res.status(404).json({ ok: false, message: "That endpoint does not exist." });
  });
  const clientDir = path2.resolve(process.cwd(), "dist/client");
  app.use(
    express.static(clientDir, {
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
