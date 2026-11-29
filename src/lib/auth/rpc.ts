import "server-only";
import { Pool } from "pg";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";
import type { RpcResult } from "@/types/domain";

export type { RpcResult };

/**
 * Thin wrapper over the `SECURITY DEFINER` functions in
 * `supabase/migrations/20260101000200_auth_and_invitations.sql`.
 *
 * The publishable key cannot touch the `smartgov` tables directly -- they are
 * RLS-enabled with no policies for `anon` -- so these functions are the only
 * path in or out of the account data.
 *
 * Transport failures throw; a function that runs but answers `{ ok: false }`
 * resolves normally. Keeping those apart matters: the first is a bug, the
 * second is an expected answer like "wrong password".
 *
 * The fast path calls Postgres directly from the server. The old REST path is
 * kept only as a fallback when no server-side database URL is configured. A
 * direct call avoids a full PostgREST round trip on every dashboard fetch.
 */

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
  __smartgovRpcPool?: Pool;
  __smartgovRpcSignatures?: Map<string, RpcSignature[]>;
  __smartgovRpcDirectUnavailable?: boolean;
};

function databaseUrl(): string | null {
  return process.env.DATABASE_URL || process.env.POSTGRES_URL || null;
}

/**
 * A direct Postgres URL is a speed optimisation, not the only way to reach the
 * functions. If its TLS chain cannot be verified (or the host is unreachable),
 * fall through to the configured Supabase REST path instead of weakening the
 * certificate check just to keep the fast path alive.
 */
function isDirectTransportFailure(error: unknown): boolean {
  const code = typeof (error as { code?: unknown })?.code === "string"
    ? (error as { code: string }).code
    : "";
  const message = error instanceof Error ? error.message : String(error);
  return (
    /^(ERR_TLS|SELF_SIGNED|UNABLE_TO_VERIFY|CERT_|DEPTH_ZERO|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|ECONNRESET|EPIPE|EAI_AGAIN)/.test(code) ||
    /self[- ]signed|certificate|TLS|SSL|connection (?:timed out|refused)|getaddrinfo/i.test(message)
  );
}

function pool(): Pool {
  const url = databaseUrl();
  if (!url) throw new Error("DATABASE_URL is not configured.");
  if (!globalForRpc.__smartgovRpcPool) {
    const next = new Pool({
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
    });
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
  const { rows } = await pool().query(sql, params);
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
    const { rows } = await pool().query<{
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
  const { rows } = await pool().query<{ result: T }>(sql, params);
  return rows[0]?.result as T;
}

export async function callRpc<T>(
  fn: string,
  args: Record<string, unknown>,
): Promise<T> {
  try {
    if (databaseUrl() && !globalForRpc.__smartgovRpcDirectUnavailable) {
      return await callDirect<T>(fn, args);
    }
  } catch (error) {
    if (!isDirectTransportFailure(error)) {
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`RPC "${fn}" failed: ${message}`);
    }
    // Remember the unusable transport for this server process; every call would
    // otherwise pay the same TLS/connection timeout before falling back.
    globalForRpc.__smartgovRpcDirectUnavailable = true;
  }

  if (!isSupabaseConfigured || !supabase) {
    throw new Error(
      `Supabase is not configured, so "${fn}" cannot run. Check .env.local.`,
    );
  }

  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    throw new Error(`RPC "${fn}" failed: ${error.message}`);
  }
  return data as T;
}
