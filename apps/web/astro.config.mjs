import react from "@astrojs/react";
import { defineConfig } from "astro/config";
import { loadEnv } from "vite";

// Allows sharing root .env variables with Astro build process
const env = loadEnv(process.env.NODE_ENV || "development", "../..", "");
Object.assign(process.env, env);

export default defineConfig({
  // Absolute base for canonical/hreflang URLs.
  site: "https://dabang.dev",
  srcDir: ".",
  publicDir: "./public",
  outDir: "./dist",
  output: "static",
  integrations: [react()],
  vite: {
    envPrefix: ["VITE_", "PUBLIC_", "API_"],
    css: {
      postcss: "./postcss.config.js",
    },
    build: {
      chunkSizeWarningLimit: 250,
      reportCompressedSize: true,
    },
  },
});
