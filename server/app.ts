import express, { type Express } from "express";
import path from "node:path";
import { registerRouteModules } from "./http";
import { routeModules } from "./routes.generated";
import { registerCompatRoutes } from "./routes.compat";
import { registerInboxRoutes } from "./routes.inbox";

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

/** Preserves the redirect map previously declared in `next.config.ts`. */
const REDIRECTS: Array<[string, string]> = [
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
  ["/structure/preview", "/usg"],
];

export function createApp(): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);

  app.use((req, res, next) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    // API responses are session-scoped and change as reviews advance. Never let
    // a browser reuse a stale body (a cached empty list was hiding submissions).
    if (req.path.startsWith("/api/")) res.setHeader("Cache-Control", "no-store");
    next();
  });

  app.use(express.urlencoded({ extended: true, limit: "10mb" }));

  for (const [source, destination] of REDIRECTS) {
    app.get(source, (_req, res) => res.redirect(307, destination));
  }

  registerRouteModules(app, routeModules);

  // Compatibility routes for ported USG/LSG dashboard pages
  registerCompatRoutes(app);

  // Inbox messenger (umbrella channel + direct messages)
  registerInboxRoutes(app);

  // Vercel rewrites all routes to /api/[...path]. All real API routes are registered
  // above (registerRouteModules + registerCompatRoutes), so anything still under /api/
  // at this point is either a frontend deep link or a static asset.
  app.use("/api", (req, res) => {
    const rest = req.originalUrl.slice("/api".length);

    // Serve static assets directly (e.g. /api/assets/index.js -> dist/client/assets/index.js)
    if (rest.startsWith("/assets/") || rest === "/favicon.ico" || rest.startsWith("/_next/")) {
      res.sendFile(path.join(clientDir, rest), (err) => {
        if (err) res.status(404).json({ ok: false, message: "Not found." });
      });
      return;
    }

    // SPA fallback for frontend deep links (e.g. /app/admin/councils)
    res.sendFile(path.join(clientDir, "index.html"));
  });

  const clientDir = path.resolve(process.cwd(), "dist/client");
  app.use(
    express.static(clientDir, {
      index: false,
      fallthrough: true,
      setHeaders(res, filePath) {
        const hashed = filePath.replace(/\\/g, "/").includes("/assets/");
        res.setHeader(
          "Cache-Control",
          hashed ? "public, max-age=31536000, immutable" : "public, max-age=3600",
        );
      },
    }),
  );

  app.get("/{*splat}", (_req, res) => {
    res.sendFile(path.join(clientDir, "index.html"));
  });

  return app;
}
