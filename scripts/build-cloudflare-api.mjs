import { mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { build } from "esbuild";

const outfile = resolve("functions/_api-handler.js");
await mkdir(dirname(outfile), { recursive: true });

await build({
  entryPoints: [resolve("server/cloudflare-entry.ts")],
  outfile,
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  conditions: ["worker", "browser", "import", "default"],
  tsconfig: resolve("tsconfig.json"),
  alias: { "@": resolve("src"), "pg-native": resolve("server/pg-native-stub.ts") },
  plugins: [{
    name: "next-headers-shim",
    setup(b) {
      b.onResolve({ filter: /^next\/headers$/ }, () => ({ path: resolve("server/shims/next-headers.ts") }));
    },
  }],
  external: ["pg", "pg-native", "nodemailer", "node:*", "cloudflare:*"],
  logLevel: "info",
});
