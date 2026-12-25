import { AsyncLocalStorage } from "node:async_hooks";

/** The subset of Next's cookie API used by this application. */
export type CookieSerializeOptions = {
  domain?: string;
  expires?: Date;
  httpOnly?: boolean;
  maxAge?: number;
  path?: string;
  sameSite?: "lax" | "strict" | "none" | boolean;
  secure?: boolean;
};

export type RequestCookie = { name: string; value: string };

type PendingCookie = RequestCookie & {
  options: CookieSerializeOptions;
  remove: boolean;
};

export class CookieJar {
  private readonly values = new Map<string, string>();
  private readonly pending: PendingCookie[] = [];

  constructor(input: string | null | undefined) {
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

  get(name: string): RequestCookie | undefined {
    const value = this.values.get(name);
    return value === undefined ? undefined : { name, value };
  }

  getAll(): RequestCookie[] {
    return [...this.values.entries()].map(([name, value]) => ({ name, value }));
  }

  has(name: string): boolean {
    return this.values.has(name);
  }

  set(name: string, value: string, options: CookieSerializeOptions = {}): void {
    this.values.set(name, value);
    this.pending.push({ name, value, options, remove: false });
  }

  delete(name: string): void {
    this.values.delete(name);
    this.pending.push({ name, value: "", options: { path: "/" }, remove: true });
  }

  /** Serialized `Set-Cookie` headers to apply to the Express response. */
  flush(): string[] {
    return this.pending.map(serializeCookie);
  }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function serializeCookie(cookie: PendingCookie): string {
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
    const sameSite =
      options.sameSite.charAt(0).toUpperCase() + options.sameSite.slice(1);
    parts.push(`SameSite=${sameSite}`);
  }
  return parts.join("; ");
}

type RequestContext = {
  cookieJar: CookieJar;
  requestHeaders: Headers;
  /** Absolute origin the request arrived on, e.g. https://sgov2.pages.dev. */
  origin?: string;
};

const storage = new AsyncLocalStorage<RequestContext>();

export function runWithRequestContext<T>(
  context: RequestContext,
  handler: () => Promise<T> | T,
): T | Promise<T> {
  return storage.run(context, handler);
}

export async function cookies(): Promise<CookieJar> {
  const context = storage.getStore();
  if (!context) {
    throw new Error("cookies() was called outside a request. Check the server adapter.");
  }
  return context.cookieJar;
}

export async function headers(): Promise<Headers> {
  const context = storage.getStore();
  if (!context) {
    throw new Error("headers() was called outside a request. Check the server adapter.");
  }
  return context.requestHeaders;
}

/**
 * The origin the current request arrived on, without a trailing slash.
 *
 * Emailed links must point at whichever deployment served the request. A single
 * stale NEXT_PUBLIC_SITE_URL (for example a paused Vercel project) would
 * otherwise send every activation and invite link to the wrong host, so the
 * request itself wins whenever we have one.
 */
export function requestOrigin(): string | null {
  const context = storage.getStore();
  if (!context) return null;

  // Prefer an explicit proxy header when present (a Cloudflare -> Netlify
  // fallback hop sets it), then the adapter-provided origin, then plain Host.
  const forwardedHost = context.requestHeaders.get("x-forwarded-host")?.split(",")[0]?.trim();
  const forwardedProto = context.requestHeaders.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const host = context.requestHeaders.get("host");

  if (forwardedHost) {
    return `${forwardedProto || protocolFor(forwardedHost)}://${forwardedHost}`.replace(/\/+$/, "");
  }

  const raw = context.origin ?? (host ? `${protocolFor(host)}://${host}` : null);
  return raw ? raw.replace(/\/+$/, "") : null;
}

function protocolFor(host: string): string {
  if (host.startsWith("localhost") || host.startsWith("127.0.0.1") || host.startsWith("[::1]")) {
    return "http";
  }
  return "https";
}
