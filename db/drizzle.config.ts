import { configDotenv } from "dotenv";
import { defineConfig } from "drizzle-kit";
import { resolve } from "node:path";

// Environment detection: ENVIRONMENT var takes priority, then NODE_ENV mapping
const envName = (() => {
  if (process.env.ENVIRONMENT) return process.env.ENVIRONMENT;
  if (process.env.NODE_ENV === "production") return "prod";
  if (process.env.NODE_ENV === "staging") return "staging";
  if (process.env.NODE_ENV === "test") return "test";
  return "dev";
})();

// Production must not silently fall back to local development credentials.
const envFiles =
  envName === "prod"
    ? [".env.prod.local"]
    : [`.env.${envName}.local`, ".env.local", ".env"];
for (const file of envFiles) {
  configDotenv({ path: resolve(__dirname, "..", file), quiet: true });
}

if (!process.env.DATABASE_URL) {
  throw new Error(
    envName === "prod"
      ? "Production DATABASE_URL is required. Configure .env.prod.local or export DATABASE_URL; development env files are not used."
      : "DATABASE_URL environment variable is required",
  );
}

// Validate DATABASE_URL format (accepts both postgres:// and postgresql://)
if (!/^postgre(s|sql):\/\/.+/.test(process.env.DATABASE_URL)) {
  throw new Error("DATABASE_URL must be a valid PostgreSQL connection string");
}

if (
  envName === "prod" &&
  ["localhost", "127.0.0.1", "[::1]"].includes(
    new URL(process.env.DATABASE_URL).hostname,
  )
) {
  throw new Error(
    "Production migration requires a production DATABASE_URL; local development database rejected. Configure .env.prod.local or export DATABASE_URL.",
  );
}

/**
 * Drizzle ORM configuration for Neon PostgreSQL database
 *
 * @see https://orm.drizzle.team/docs/drizzle-config-file
 * @see https://orm.drizzle.team/llms.txt
 */
export default defineConfig({
  out: "./migrations",
  schema: "./schema",
  dialect: "postgresql",
  casing: "snake_case",
  dbCredentials: {
    url: process.env.DATABASE_URL,
  },
});
