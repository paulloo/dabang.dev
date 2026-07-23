import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react-swc";
import { fileURLToPath } from "node:url";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineProject } from "vitest/config";

export default defineProject({
  cacheDir: fileURLToPath(new URL("../../.cache/vite-studio", import.meta.url)),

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

  plugins: [
    tsconfigPaths(),
    tanstackRouter({
      routesDirectory: "./routes",
      generatedRouteTree: "./lib/routeTree.gen.ts",
      routeFileIgnorePrefix: "-",
      quoteStyle: "single",
      semicolons: false,
      autoCodeSplitting: true,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
    }) as any,
    react(),
  ],

  test: {
    ...{ cache: { dir: "../../.cache/vitest" } },
    environment: "happy-dom",
  },
});
