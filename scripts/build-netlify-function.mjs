import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { build } from "esbuild";

const outfile = resolve("netlify/functions/api.js");

await mkdir(dirname(outfile), { recursive: true });

await build({
  entryPoints: [resolve("server/netlify-entry.ts")],
  outfile,
  bundle: true,
  // Netlify packages functions as CommonJS; emitting CJS keeps `require` and
  // `__dirname` working for bundled dependencies.
  format: "cjs",
  platform: "node",
  target: "node22",
  tsconfig: resolve("tsconfig.json"),
  // `pg` optionally loads the native libpq binding, which Netlify does not
  // provide. Swap it for a stub so the bundle has no unresolved require.
  alias: { "@": resolve("src"), "pg-native": resolve("server/pg-native-stub.ts") },
  logLevel: "info",
});
