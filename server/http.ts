import type { Express, Request as ExpressRequest, Response as ExpressResponse } from "express";
import { CookieJar, runWithRequestContext } from "./shims/next-headers";

export type RouteContext = { params: Promise<Record<string, string>> };

/**
 * `never` on the context keeps every existing Next-style handler assignable,
 * even when it declares a narrower `{ id: string }` params shape. The adapter
 * casts the real context at the call site.
 */
export type RouteHandler = (
  request: Request,
  context: never,
) => Response | Promise<Response>;

export type RouteModule = {
  GET?: RouteHandler;
  POST?: RouteHandler;
  PUT?: RouteHandler;
  PATCH?: RouteHandler;
  DELETE?: RouteHandler;
  HEAD?: RouteHandler;
  OPTIONS?: RouteHandler;
};

export type RouteEntry = { path: string; module: RouteModule };

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
const BODYLESS_METHODS = new Set(["GET", "HEAD"]);

function requestOrigin(req: ExpressRequest): string {
  const forwarded = req.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const protocol = forwarded || req.protocol || "http";
  return `${protocol}://${req.get("host") ?? "localhost"}`;
}

function webHeaders(req: ExpressRequest): Headers {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      for (const item of value) headers.append(name, item);
    } else {
      headers.set(name, value);
    }
  }
  return headers;
}

async function readBody(req: ExpressRequest): Promise<Buffer | undefined> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array));
  }
  if (chunks.length === 0) return undefined;
  return Buffer.concat(chunks);
}

async function handle(
  entry: RouteEntry,
  method: (typeof METHODS)[number],
  handler: RouteHandler,
  req: ExpressRequest,
  res: ExpressResponse,
): Promise<void> {
  const headers = webHeaders(req);
  const body = BODYLESS_METHODS.has(method) ? undefined : await readBody(req);
  const request = new Request(`${requestOrigin(req)}${req.originalUrl}`, {
    method,
    headers,
    body: body ? (Uint8Array.from(body).buffer as ArrayBuffer) : undefined,
  });
  const cookieJar = new CookieJar(req.headers.cookie);

  try {
    const response = await runWithRequestContext(
      { cookieJar, requestHeaders: headers, origin: requestOrigin(req) },
      () =>
        handler(request, {
          params: Promise.resolve(req.params as Record<string, string>),
        } as never),
    );

    for (const cookie of cookieJar.flush()) {
      res.append("Set-Cookie", cookie);
    }
    res.status(response.status);
    response.headers.forEach((value, key) => {
      if (key.toLowerCase() !== "set-cookie") res.setHeader(key, value);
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

export function registerRouteModules(app: Express, entries: RouteEntry[]): void {
  for (const entry of entries) {
    for (const method of METHODS) {
      const handler = entry.module[method];
      if (!handler) continue;
      app[method.toLowerCase() as "get" | "post" | "put" | "patch" | "delete" | "head" | "options"](
        entry.path,
        (req, res) => {
          void handle(entry, method, handler, req, res);
        },
      );
    }
    app.all(entry.path, (_req, res) => {
      res.status(405).json({ ok: false, message: "Method Not Allowed" });
    });
  }
}
