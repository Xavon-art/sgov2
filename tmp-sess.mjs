import crypto from "node:crypto";
import pg from "pg";
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const out = {};
for (const [key, acc] of [["usg","6a9a17d0-448e-4872-89f9-5ea79bf0ed97"],["lsg","7033ed45-8f93-4d40-a993-23e20edbf18a"]]) {
  const token = crypto.randomBytes(32).toString("hex");
  const hash = crypto.createHash("sha256").update(token).digest("hex");
  const id = crypto.randomUUID();
  await c.query(`insert into smartgov.sessions (id, account_id, token_hash, created_at, last_seen_at, expires_at)
   values ($1,$2,$3,now(),now(), now() + interval '1 hour')`, [id, acc, hash]);
  out[key] = { token, id };
}
const p = await c.query("select smartgov.budget_default_period_id(a.organization_id) pgid from smartgov.accounts a where a.id=$1", ["6a9a17d0-448e-4872-89f9-5ea79bf0ed97"]);
out.periodId = p.rows[0].pgid;
console.log(JSON.stringify(out));
await c.end();
