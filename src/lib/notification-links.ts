/** Historical notification links use legacy /usg and /lsg paths. */
const MAP: Record<string, string> = {
  "/usg/overview": "/app/overview",
  "/usg/budget": "/app/budget",
  "/usg/events": "/app/events",
  "/usg/request": "/app/submissions",
  "/usg/manage": "/app/budget",
  "/usg/reports": "/app/reports",
  "/usg/messages": "/app/inbox",
  "/usg/inbox": "/app/inbox",
  "/lsg/overview": "/app/overview",
  "/lsg/budget": "/app/budget",
  "/lsg/events": "/app/events",
  "/lsg/request": "/app/submissions",
  "/lsg/manage": "/app/budget",
  "/lsg/forms": "/app/forms",
  "/lsg/surveys": "/app/forms",
  "/lsg/messages": "/app/inbox",
  "/lsg/inbox": "/app/inbox",
};

export function resolveNotificationHref(link: string | null | undefined): string {
  const raw = (link ?? "").trim();
  if (!raw) return "/app/overview";
  const q = raw.indexOf("?");
  const path = (q === -1 ? raw : raw.slice(0, q)).split("#")[0];
  const query = q === -1 ? "" : raw.slice(q + 1).split("#")[0];
  const target = MAP[path];
  if (!target) return "/app/overview";
  return query ? `${target}?${query}` : target;
}
