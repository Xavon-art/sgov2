import express, { type Express } from "express";
import path from "node:path";
import { registerRouteModules } from "./http";
import { routeModules } from "./routes.generated";
import { registerCompatRoutes } from "./routes.compat";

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
  ["/survey/:id", "/"],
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

  app.use((_req, res, next) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    next();
  });

  app.use(express.json({ limit: "10mb" }));

  app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err.type === "entity.too.large" || (err.status === 400 && err.body)) {
      res.status(400).json({ ok: false, message: "Invalid request body." });
      return;
    }
    next(err);
  });

  for (const [source, destination] of REDIRECTS) {
    app.get(source, (_req, res) => res.redirect(307, destination));
  }

  registerRouteModules(app, routeModules);

  // Compatibility routes for ported USG/LSG dashboard pages
  registerCompatRoutes(app);

  app.use("/api", (_req, res) => {
    res.status(404).json({ ok: false, message: "That endpoint does not exist." });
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
