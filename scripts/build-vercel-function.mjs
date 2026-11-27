import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { build } from "esbuild";

const outfile = resolve("dist-server/vercel-function.mjs");

await mkdir(dirname(outfile), { recursive: true });

await build({
  entryPoints: [resolve("server/vercel-entry.ts")],
  outfile,
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node24",
  packages: "external",
  tsconfig: resolve("tsconfig.json"),
  alias: { "@": resolve("src") },
  logLevel: "info",
});
