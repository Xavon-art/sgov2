import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const apiTarget = process.env.API_ORIGIN ?? "http://localhost:3001";

export default defineConfig({
  // Legacy NEXT_PUBLIC_* values stay browser-safe: they were already public by
  // convention, and existing deployments may not have VITE_* aliases yet.
  envPrefix: ["VITE_", "NEXT_PUBLIC_"],
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: "@", replacement: path.resolve(root, "src") },
      { find: "next/link", replacement: path.resolve(root, "src/shims/next-link.tsx") },
      { find: "next/navigation", replacement: path.resolve(root, "src/shims/next-navigation.ts") },
      { find: "next/font/google", replacement: path.resolve(root, "src/shims/next-font.ts") },
    ],
  },
  define: {
    "process.env.NODE_ENV": JSON.stringify(process.env.NODE_ENV ?? "development"),
  },
  server: {
    port: 5173,
    proxy: {
      "/api": { target: apiTarget, changeOrigin: true },
      "/activate": { target: apiTarget, changeOrigin: true },
    },
  },
  build: {
    outDir: "dist/client",
    emptyOutDir: true,
    sourcemap: true,
  },
});
