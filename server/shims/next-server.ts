/**
 * Minimal browser-compatible replacement for `next/server` used by the
 * existing route handlers. The route handlers only rely on `NextResponse.json`
 * and `NextResponse.redirect`, so this shim keeps their contract intact while
 * running under Express.
 */

export type NextRequest = Request;

function mergeHeaders(source?: HeadersInit, contentType?: string): Headers {
  const headers = new Headers(source);
  if (contentType && !headers.has("content-type")) {
    headers.set("content-type", contentType);
  }
  return headers;
}

export class NextResponse extends Response {
  static json(body: unknown, init?: ResponseInit): Response {
    return new Response(JSON.stringify(body), {
      ...init,
      headers: mergeHeaders(init?.headers, "application/json; charset=utf-8"),
    });
  }

  static redirect(url: string | URL, init?: number | ResponseInit): Response {
    const status = typeof init === "number" ? init : (init?.status ?? 307);
    const options: ResponseInit = typeof init === "number" ? { status } : { ...init, status };
    const headers = mergeHeaders(options.headers);
    headers.set("location", url.toString());
    return new Response(null, {
      ...options,
      headers,
      status,
    });
  }

  static next(): Response {
    return new Response(null, { status: 200, headers: { "x-middleware-next": "1" } });
  }
}

export default NextResponse;
