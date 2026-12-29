import { pdfjsAssets } from "@repo/plugin-pdf-toolkit/vite-assets";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react-swc";
import { fileURLToPath } from "node:url";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineProject } from "vitest/config";

export default defineProject({
  cacheDir: fileURLToPath(new URL("../../.cache/vite-studio", import.meta.url)),

  // /api/* and /e are served by the Studio Worker; run `bun studio:worker:dev`
  // alongside `bun studio:dev`.
  server: {
    proxy: {
      "/api": "http://localhost:8788",
      "/e": "http://localhost:8788",
    },
  },

  define: {
    __APP_VERSION__: JSON.stringify(
      process.env.CF_PAGES_COMMIT_SHA?.slice(0, 7) ||
        process.env.GITHUB_SHA?.slice(0, 7) ||
        new Date().toISOString().slice(0, 10),
    ),
  },

  build: {
    rollupOptions: {
      output: {
        assetFileNames: "_studio/assets/[name]-[hash][extname]",
        chunkFileNames: "_studio/assets/[name]-[hash].js",
        entryFileNames: "_studio/assets/[name]-[hash].js",
      },
    },
  },

  css: {
    postcss: "./postcss.config.js",
  },

  // The libwebp codec locates its binary with
  // `new URL("webp_enc_simd.wasm", import.meta.url)`. Vite's dep optimizer
  // rewrites that URL to point inside its prebundle directory but does not copy
  // the .wasm there, so in dev the request 404s, falls through to index.html,
  // and the codec aborts on "expected magic word 00 61 73 6d, found 3c 21 64 6f"
  // — that being `<!do`. Serving the package unbundled keeps the URL pointing
  // at the real file. Production builds are unaffected either way.
  optimizeDeps: {
    exclude: ["@jsquash/webp"],
  },

  // Every plugin instantiates its worker with `{ type: "module" }`, so ES is
  // what the runtime already expects. It also unblocks code-splitting inside
  // workers, which Vite's default "iife" forbids — the libwebp codec in
  // image-optimize dynamically imports its SIMD or scalar build at startup.
  // Share `_studio/assets/` output naming with the main build so identical
  // content-hashed wasm/mjs artifacts (e.g. onnxruntime-web) are emitted once
  // instead of duplicated across `assets/` and `_studio/assets/`.
  worker: {
    format: "es",
    rollupOptions: {
      output: {
        assetFileNames: "_studio/assets/[name]-[hash][extname]",
        chunkFileNames: "_studio/assets/[name]-[hash].js",
        entryFileNames: "_studio/assets/[name]-[hash].js",
      },
    },
  },

  plugins: [
    tsconfigPaths(),
    pdfjsAssets(),
    ...(process.env.VITEST
      ? []
      : [
          tanstackRouter({
            routesDirectory: "./routes",
            generatedRouteTree: "./lib/routeTree.gen.ts",
            routeFileIgnorePrefix: "-",
            routeFileIgnorePattern: "\\.test\\.tsx?$",
            quoteStyle: "single",
            semicolons: false,
            autoCodeSplitting: true,
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
          }) as any,
        ]),
    react(),
  ],

  test: {
    environment: "happy-dom",
  },
});
