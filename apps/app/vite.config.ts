import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react-swc";
import { TLSSocket } from "node:tls";
import { URL, fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineProject } from "vitest/config";

const publicEnvDefaults: Record<string, string> = {
  APP_NAME: "dabang.dev",
  APP_ORIGIN: "https://dabang.dev",
  GOOGLE_CLOUD_PROJECT: "",
  GA_MEASUREMENT_ID: "",
};

/**
 * Vite configuration.
 * https://vitejs.dev/config/
 */
export default defineProject(({ mode }) => {
  const envDir = fileURLToPath(new URL("../..", import.meta.url));
  const env = loadEnv(mode, envDir, "");

  for (const [key, fallback] of Object.entries(publicEnvDefaults)) {
    const value = env[key] || env[`VITE_${key}`] || fallback;
    process.env[`VITE_${key}`] = value;
  }

  return {
    cacheDir: fileURLToPath(new URL("../../.cache/vite-app", import.meta.url)),

    build: {
      rollupOptions: {
        output: {
          assetFileNames: "_app/assets/[name]-[hash][extname]",
          chunkFileNames: "_app/assets/[name]-[hash].js",
          entryFileNames: "_app/assets/[name]-[hash].js",
          manualChunks: {
            react: ["react", "react-dom"],
            tanstack: ["@tanstack/react-router"],
            ui: [
              "@radix-ui/react-slot",
              "class-variance-authority",
              "clsx",
              "tailwind-merge",
            ],
          },
        },
      },
    },

    resolve: {
      conditions: ["module", "browser", "development|production"],
    },

    css: {
      postcss: "./postcss.config.js",
    },

    plugins: [
      tsconfigPaths(),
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
      // https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-react-swc
      react(),
    ],

    server: {
      proxy: {
        // Proxy API requests to the backend server during development
        "/api": {
          target: env.API_ORIGIN,
          changeOrigin: true,
          configure(proxy) {
            proxy.on("proxyReq", (proxyReq, req) => {
              // Forward the frontend's origin to the API server
              // This allows the API to know the actual client origin for:
              // - CORS configuration
              // - Better Auth baseURL and trustedOrigins
              // - Redirect URLs and callbacks
              const proto = req.socket instanceof TLSSocket ? "https" : "http";
              const host = req.headers.host || "";
              const origin = req.headers.origin || `${proto}://${host}`;
              proxyReq.setHeader("x-forwarded-origin", origin);
            });
          },
        },
        // NOTE: no `/admin` proxy. `/admin/*` is the app SPA's own route
        // namespace (basepath) and must fall through to Vite's SPA fallback.
        // Admin API calls go through `/api` above (they target `/api/admin/*`).
      },
    },

    test: {
      environment: "happy-dom",
    },
  };
});
