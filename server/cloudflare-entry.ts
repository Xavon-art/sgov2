import { routeModules } from "./routes.generated";
import { CookieJar, runWithRequestContext } from "next/headers";
import type { RouteModule } from "./http";

type RouteContext = { params: Promise<Record<string, string>> };

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;

function toWebHeaders(request: Request): Headers {
  const headers = new Headers();
  request.headers.forEach((value, key) => headers.append(key, value));
  return headers;
}

function compilePath(routePath: string): { regex: RegExp; names: string[] } {
  const names: string[] = [];
  const pattern = routePath
    .split("/")
    .map((segment) => {
      const bracket = segment.match(/^\[([^\]]+)\]$/);
      const colon = segment.match(/^:([A-Za-z0-9_]+)$/);
      const dynamic = bracket?.[1] ?? colon?.[1];
      if (!dynamic) return segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      names.push(dynamic);
      return "([^/]+)";
    })
    .join("/");
  return { regex: new RegExp(`^${pattern}$`), names };
}

const compiled = routeModules.map((entry) => ({ ...entry, ...compilePath(entry.path) }));

function match(pathname: string) {
  for (const entry of compiled) {
    const m = pathname.match(entry.regex);
    if (!m) continue;
    const params: Record<string, string> = {};
    entry.names.forEach((name, i) => { params[name] = decodeURIComponent(m[i + 1] ?? ""); });
    return { module: entry.module as RouteModule, params };
  }
  return null;
}

async function readBody(request: Request): Promise<BodyInit | undefined> {
  if (["GET", "HEAD"].includes(request.method)) return undefined;
  const buf = await request.arrayBuffer();
  return buf.byteLength > 0 ? buf : undefined;
}

function withSetCookies(response: Response, jar: CookieJar): Response {
  const cookies = jar.flush();
  if (cookies.length === 0) return response;
  const headers = new Headers(response.headers);
  for (const cookie of cookies) headers.append("set-cookie", cookie);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export async function handleApiRequest(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const matched = match(pathname);
  if (!matched) return null;
  const method = request.method.toUpperCase();
  const handler = (matched.module as any)[method];
  if (typeof handler !== "function") {
    return new Response(JSON.stringify({ ok: false, message: "Method not allowed." }), {
      status: 405,
      headers: { "content-type": "application/json; charset=utf-8" },
    });
  }
  try {
    const jar = new CookieJar(request.headers.get("cookie"));
    const headers = toWebHeaders(request);
    const init: RequestInit = { method, headers };
    const body = await readBody(request);
    if (body !== undefined) init.body = body;
    const webRequest = new Request(url.toString(), init);
    const context = { params: Promise.resolve(matched.params) } as RouteContext;
    const response = await runWithRequestContext({ cookieJar: jar, requestHeaders: headers, origin: url.origin }, () => handler(webRequest, context as never));
    return withSetCookies(response, jar);
  } catch (err) {
    console.error("[cf-api]", err);
    // Rethrow so the Pages dispatcher can fall back to the Netlify proxy for
    // routes not fully ported (e.g. old pg-stored documents). The dispatcher
    // catches and proxies; returning a 500 here would block that fallback.
    throw err;
  }
}
