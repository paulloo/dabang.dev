import { defineConfig } from "vitest/config";

/**
 * Vitest 4 configuration.
 *
 * Workspace projects replace the removed `vitest.workspace.ts` (`defineWorkspace`)
 * file so every workspace runs under its own environment (happy-dom vs node).
 *
 * @see https://vitest.dev/config/
 */
export default defineConfig({
  cacheDir: "./.cache/vitest",
  test: {
    projects: [
      "apps/*/vite.config.ts",
      "packages/*/vite.config.ts",
      "plugins/*/vite.config.ts",
      {
        test: {
          name: "apps/api",
          root: "./apps/api",
          environment: "node",
        },
      },
      {
        test: {
          name: "scripts",
          root: "./scripts",
          environment: "node",
        },
      },
    ],
  },
});
