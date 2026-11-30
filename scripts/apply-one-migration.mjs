import fs from "node:fs";
import path from "node:path";
import { Client } from "pg";

const env = fs.readFileSync(path.join(process.cwd(), ".env.local"), "utf8");
const line = env.split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL="));
if (!line) throw new Error("DATABASE_URL missing");
let url = line.slice("DATABASE_URL=".length).trim();
if ((url.startsWith('"') && url.endsWith('"')) || (url.startsWith("'") && url.endsWith("'"))) url = url.slice(1, -1);

const files = process.argv.slice(2);
const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();
try {
  for (const file of files) {
    const sql = fs.readFileSync(path.join(process.cwd(), "supabase", "migrations", file), "utf8");
    const version = file.slice(0, 14);
    const name = file.slice(15).replace(/\.sql$/, "");
    process.stdout.write(`applying ${file} ... `);
    await client.query("begin");
    try {
      await client.query(sql);
      await client.query("insert into smartgov.applied_migrations (name) values ($1) on conflict (name) do nothing", [file]);
      await client.query("insert into supabase_migrations.schema_migrations (version, name) values ($1, $2) on conflict (version) do nothing", [version, name]);
      await client.query("commit");
      console.log("ok");
    } catch (error) {
      await client.query("rollback");
      console.error(`FAILED\n${error.message}`);
      process.exitCode = 1;
      break;
    }
  }
} finally {
  await client.end();
}
