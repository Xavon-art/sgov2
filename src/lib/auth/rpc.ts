import { assertCentralRpcPermission } from "./central-scope";
import { isSupabaseConfigured, getSupabase } from "@/lib/supabase";
import type { RpcResult } from "@/types/domain";

export type { RpcResult };

type PgPool = {
  query<T = any>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  on(event: "error", listener: (error: Error) => void): void;
};

type RpcSignature = {
  names: string[] | null;
  /** Declared parameter types, in order. Used to encode JSON arguments. */
  types: string[] | null;
  /** Total declared parameters, including ones that carry a default. */
  arity: number;
  /** Parameters that must be supplied; the rest may be omitted. */
  required: number;
  setReturning: boolean;
};

const globalForRpc = globalThis as unknown as {
  __smartgovRpcPool?: PgPool;
  __smartgovRpcSignatures?: Map<string, RpcSignature[]>;
  __smartgovRpcDirectUnavailable?: boolean;
};

function databaseUrl(): string | null {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || null;
}

function isDirectTransportFailure(error: unknown): boolean {
  const code = typeof (error as { code?: unknown })?.code === "string"
    ? (error as { code: string }).code
    : "";
  const message = error instanceof Error ? error.message : String(error);
  return (
    /^(ERR_TLS|SELF_SIGNED|UNABLE_TO_VERIFY|CERT_|DEPTH_ZERO|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|EPIPE|EAI_AGAIN|ERR_MODULE_NOT_FOUND|MODULE_NOT_FOUND)/.test(code) ||
    /self[- ]signed|certificate|TLS|SSL|connection (?:timed out|refused)|getaddrinfo|Cannot find (?:module|package)|no such module/i.test(message)
  );
}

async function pool(): Promise<PgPool> {
  const url = databaseUrl();
  if (!url) throw new Error("DATABASE_URL is not configured.");
  if (!globalForRpc.__smartgovRpcPool) {
    const pg = await import("pg");
    const PoolCtor = (pg as any).Pool ?? (pg as any).default?.Pool;
    if (!PoolCtor) throw new Error("pg Pool is unavailable in this runtime.");
    const next = new PoolCtor({
      connectionString: url,
      max: 3,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
      // Allow self-signed certs for Supabase pooled connections; localhost
      // and 127.0.0.1 use plain TCP without TLS.
      ssl: url.includes("localhost") || url.includes("127.0.0.1")
        ? false
        : { rejectUnauthorized: false },
      application_name: "smartgov_rpc",
    }) as PgPool;
    next.on("error", (error: Error) => {
      console.error("[rpc] idle client error", error);
    });
    globalForRpc.__smartgovRpcPool = next;
  }
  return globalForRpc.__smartgovRpcPool;
}

/**
 * Direct SQL query helper for document lookups and other ad-hoc queries.
 * Uses the same direct Postgres connection pool as `callRpc`.
 */
export async function query(
  sql: string,
  params: unknown[] = [],
): Promise<any[]> {
  const db = await pool();
  const { rows } = await db.query(sql, params);
  return rows;
}

function signatures(): Map<string, RpcSignature[]> {
  if (!globalForRpc.__smartgovRpcSignatures) {
    globalForRpc.__smartgovRpcSignatures = new Map();
  }
  return globalForRpc.__smartgovRpcSignatures;
}

function inputNames(
  names: string[] | null,
  modes: unknown,
  arity: number,
): string[] | null {
  if (!names?.length) return null;
  const modeList = typeof modes === "string"
    ? modes.replace(/^\{|\}$/g, "").split(",")
    : Array.isArray(modes)
      ? modes.map(String)
      : null;
  const selected = modeList?.length === names.length
    ? names.filter((_, index) => ["i", "b", "v"].includes(modeList[index]))
    : names.slice(0, arity);
  return selected.length === arity ? selected : null;
}

async function signatureFor(name: string, arity: number): Promise<RpcSignature | null> {
  const cache = signatures();
  let found = cache.get(name);
  if (!found) {
    const db = await pool();
    const { rows } = await db.query<{
      proname: string;
      proargnames: string[] | null;
      proargmodes: unknown;
      pronargs: number;
      pronargdefaults: number;
      proretset: boolean;
      argtypes: string[] | null;
    }>(
      `select p.proname, p.proargnames, p.proargmodes, p.pronargs,
              p.pronargdefaults, p.proretset,
              (select array_agg(t.typname::text order by a.ord)
                 from unnest(p.proargtypes::oid[]) with ordinality as a(oid, ord)
                 join pg_type t on t.oid = a.oid) as argtypes
         from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('public', 'smartgov')
          and p.proname = $1
          and p.prokind = 'f'
        order by (n.nspname = 'public') desc, p.pronargs, p.oid`,
      [name],
    );
    found = rows.map((row) => {
      const size = Number(row.pronargs);
      const defaults = Number(row.pronargdefaults ?? 0);
      // `name[]` can arrive as a raw "{a,b}" string; accept both shapes.
      const rawTypes: unknown = row.argtypes;
      const types = Array.isArray(rawTypes)
        ? rawTypes.map(String)
        : typeof rawTypes === "string"
          ? rawTypes.replace(/^\{|\}$/g, "").split(",").filter(Boolean)
          : null;
      return {
        names: inputNames(row.proargnames, row.proargmodes, size),
        types,
        arity: size,
        required: Math.max(0, size - defaults),
        setReturning: Boolean(row.proretset),
      };
    });
    cache.set(name, found);
  }
  // An exact call is preferred; otherwise a function whose trailing parameters
  // carry defaults can still serve a shorter call.
  return (
    found.find((item) => item.arity === arity) ??
    found.find((item) => item.required <= arity && arity < item.arity) ??
    null
  );
}

function quoteIdentifier(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

async function callDirect<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const given = Object.values(args);
  const signature = await signatureFor(fn, given.length);
  let params: unknown[];
  if (signature?.names?.length) {
    params = signature.names.map((key, index) => {
      const value = args[key];
      if (value !== undefined) return value;
      // Trailing parameters with a default may simply be omitted by the caller.
      if (index >= signature.required) return null;
      throw new Error(`RPC "${fn}" is missing an argument.`);
    });
  } else {
    params = [...given];
    // Unnamed wrappers in `public` still declare the full parameter list, so a
    // shorter call has to be padded with nulls for the defaulted tail.
    while (signature && params.length < signature.arity) params.push(null);
  }
  // The pg driver renders a JS array as a Postgres array literal, which jsonb
  // cannot parse. Encode JSON-typed arguments as JSON text instead.
  if (signature?.types?.length) {
    params = params.map((value, index) => {
      const type = signature.types?.[index];
      if (value === null || value === undefined) return value;
      if ((type === "json" || type === "jsonb") && typeof value !== "string") {
        return JSON.stringify(value);
      }
      return value;
    });
  }
  const placeholders = params.map((_, index) => `$${index + 1}`).join(", ");
  const call = `public.${quoteIdentifier(fn)}(${placeholders})`;
  const sql = signature?.setReturning
    ? `select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) as result from ${call} as t`
    : `select ${call} as result`;
  const db = await pool();
  const { rows } = await db.query<{ result: T }>(sql, params);
  return rows[0]?.result as T;
}

export async function callRpc<T>(
  fn: string,
  args: Record<string, unknown>,
): Promise<T> {
  try {
    const db = await pool();
    await assertCentralRpcPermission((sql, params) => db.query(sql, params), fn, args);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (message.startsWith("permission_denied:")) {
      throw new Error("You do not have permission to do that.");
    }
    // A guard failure from an unavailable DB falls through to the RPC path,
    // where the underlying function still enforces authentication.
  }
  try {
    if (databaseUrl() && !globalForRpc.__smartgovRpcDirectUnavailable) {
      return await callDirect<T>(fn, args);
    }
  } catch (error) {
    // Prefer Supabase RPC fallback whenever available (handles CF/edge runtimes
    // where pg is externalized or unreachable). Only hard-fail if no fallback.
    const sb = getSupabase();
    if (!isSupabaseConfigured() || !sb) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`RPC "${fn}" failed: ${message}`);
    }
    globalForRpc.__smartgovRpcDirectUnavailable = true;
  }

  const sb = getSupabase();
  if (!isSupabaseConfigured() || !sb) {
    throw new Error(
      `Supabase is not configured, so "${fn}" cannot run. Check .env.local.`,
    );
  }

  const { data, error } = await sb.rpc(fn, args);
  if (error) {
    throw new Error(`RPC "${fn}" failed: ${error.message}`);
  }
  return data as T;
}
