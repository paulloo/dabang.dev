/**
 * Generates the shareable access token (and URL) for a gated client demo bundle.
 *
 * Usage (from repo root or apps/web):
 *   bun run --cwd apps/web demo:token            # default slug
 *   bun run --cwd apps/web demo:token yinrui
 *
 * Reads DEMO_ACCESS_SECRET from the environment, falling back to apps/web/.dev.vars.
 * Use the SAME secret as production to mint tokens that work in production.
 */

import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GATED_SLUGS, signSlug } from "../lib/demo-gate";

function readSecret(): string {
  const fromEnv = process.env.DEMO_ACCESS_SECRET;
  if (fromEnv) return fromEnv;

  const here = dirname(fileURLToPath(import.meta.url));
  const devVarsPath = resolve(here, "../.dev.vars");
  try {
    const contents = readFileSync(devVarsPath, "utf8");
    const match = contents.match(/^DEMO_ACCESS_SECRET\s*=\s*"?([^"\n]+)"?/m);
    if (match?.[1]) return match[1];
  } catch {
    // .dev.vars is optional; fall through to the error below.
  }

  throw new Error(
    "DEMO_ACCESS_SECRET is not set. Provide it via env or apps/web/.dev.vars.",
  );
}

async function main(): Promise<void> {
  const slug = process.argv[2] ?? GATED_SLUGS[0];
  if (!(GATED_SLUGS as readonly string[]).includes(slug)) {
    throw new Error(
      `Unknown slug "${slug}". Known slugs: ${GATED_SLUGS.join(", ")}. ` +
        "Add it to GATED_SLUGS and run_worker_first first.",
    );
  }

  const token = await signSlug(readSecret(), slug);
  const origin = process.env.PUBLIC_APP_ORIGIN ?? "https://dabang.dev";

  process.stdout.write(`slug:  ${slug}\n`);
  process.stdout.write(`token: ${token}\n`);
  process.stdout.write(`url:   ${origin}/${slug}/demos/?token=${token}\n`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : "Unexpected error";
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
