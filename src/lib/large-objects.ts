import "server-only";
import { Readable } from "node:stream";
import { Pool } from "pg";

let pool: Pool | null = null;

function db(): Pool {
  const url = process.env.POSTGRES_URL || process.env.DATABASE_URL;

  if (!url) {
    throw new Error(
      "POSTGRES_URL or DATABASE_URL is not set, so document bytes cannot be read. Check .env.local.",
    );
  }

  if (!pool) {
    pool = new Pool({
      connectionString: url,
      max: 2,
      ssl: url.includes("localhost") || url.includes("127.0.0.1") ? false : { rejectUnauthorized: false },
    });
    pool.on("error", (error: Error) => {
      console.error("[large-objects] idle client error", error);
    });
  }

  return pool;
}

function parseOid(value: unknown): number | null {
  const asText = typeof value === "number" ? String(value) : typeof value === "string" ? value : null;
  if (!asText || !/^\d+$/.test(asText)) return null;
  const oid = Number(asText);
  return oid > 0 && oid <= 0xffffffff ? oid : null;
}

export async function readLargeObject(oid: unknown): Promise<{
  stream: Readable;
  sizeBytes: number;
}> {
  const parsed = parseOid(oid);
  if (parsed === null) throw new Error("That document reference is not valid.");

  const client = await db().connect();

  try {
    const { rows } = await client.query<{ body: Buffer | null }>(
      "select lo_get($1::oid) as body",
      [parsed],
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

export function contentDispositionFor(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? "document";
  const safe = base.replace(/[^\w .()-]/g, "_").replace(/\s+/g, " ").trim();
  const fallback = safe.length > 0 ? safe.slice(0, 120) : "document";
  return `attachment; filename="${fallback}"`;
}
