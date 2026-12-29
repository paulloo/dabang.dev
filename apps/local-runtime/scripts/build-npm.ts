import { existsSync } from "node:fs";
import {
  chmod,
  copyFile,
  cp,
  mkdir,
  readdir,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, "..");
const repoRoot = path.resolve(appDir, "../..");
const outDir = path.resolve(appDir, "dist/npm");
const requireFromEngines = createRequire(
  path.join(repoRoot, "packages", "local-engines", "package.json"),
);
const requireFromKitPdf = createRequire(
  path.join(repoRoot, "packages", "kit-pdf", "package.json"),
);

async function main() {
  const appPkg = JSON.parse(
    await readFile(path.join(appDir, "package.json"), "utf8"),
  ) as { version: string; license?: string };

  await rm(outDir, { recursive: true, force: true });
  await mkdir(path.join(outDir, "bin"), { recursive: true });
  await mkdir(path.join(outDir, "assets", "adapters"), { recursive: true });
  await mkdir(path.join(outDir, "assets", "wasm"), { recursive: true });
  await mkdir(path.join(outDir, "assets", "pdf"), { recursive: true });

  // 1. Bundle CLI + all internal workspace packages & pure-JS deps for Node + Bun
  const buildResult = await Bun.build({
    entrypoints: [path.join(appDir, "src", "cli.ts")],
    outdir: path.join(outDir, "bin"),
    naming: "dabang.mjs",
    target: "node",
    format: "esm",
    minify: false,
  });

  if (!buildResult.success) {
    for (const log of buildResult.logs) {
      console.error(log);
    }
    throw new Error("Failed to bundle dabang CLI");
  }

  // Ensure Node-compatible shebang (works with both `npx dabang` and `bunx dabang`)
  const binPath = path.join(outDir, "bin", "dabang.mjs");
  const bundled = await readFile(binPath, "utf8");
  const withoutShebang = bundled.replace(/^#!.*\r?\n/, "");
  await writeFile(binPath, `#!/usr/bin/env node\n${withoutShebang}`, "utf8");
  await chmod(binPath, 0o755);

  // 2. Copy builtin adapters (top-level *.adapter.yaml only, excluding examples/)
  const adaptersSrc = path.join(
    repoRoot,
    "packages",
    "local-engines",
    "adapters",
  );
  for (const entry of await readdir(adaptersSrc)) {
    if (/\.adapter\.(ya?ml|json)$/i.test(entry)) {
      await copyFile(
        path.join(adaptersSrc, entry),
        path.join(outDir, "assets", "adapters", entry),
      );
    }
  }

  // 3. Copy official Agent Skill (skills/dabang/)
  await cp(
    path.join(repoRoot, "skills", "dabang"),
    path.join(outDir, "assets", "skills", "dabang"),
    { recursive: true },
  );

  // 4. Copy required Wasm binaries
  await copyFile(
    path.join(
      repoRoot,
      "packages",
      "kit-image",
      "src",
      "wasm",
      "pkg",
      "dabang_local_image_wasm_bg.wasm",
    ),
    path.join(outDir, "assets", "wasm", "dabang_local_image_wasm_bg.wasm"),
  );
  const webpWasmSrc = requireFromEngines.resolve(
    "@jsquash/webp/codec/enc/webp_enc.wasm",
  );
  await copyFile(
    webpWasmSrc,
    path.join(outDir, "assets", "wasm", "webp_enc.wasm"),
  );
  const pdfWorkerSrc = requireFromKitPdf.resolve(
    "pdfjs-dist/legacy/build/pdf.worker.mjs",
  );
  await copyFile(
    pdfWorkerSrc,
    path.join(outDir, "assets", "pdf", "pdf.worker.mjs"),
  );

  // 5. Copy slimmed Studio UI static bundle (exclude ~50MB browser ORT wasm
  // binaries used only by optional browser-AI plugins; Studio UI + /review/<jobId>
  // + /engines + /recipes + /automations + all standard plugins work out of the box)
  const studioDistSrc = path.join(repoRoot, "apps", "studio", "dist");
  if (!existsSync(path.join(studioDistSrc, "index.html"))) {
    throw new Error(
      `Studio build not found at ${studioDistSrc}. Run \`bun studio:build\` first.`,
    );
  }
  await cp(studioDistSrc, path.join(outDir, "assets", "studio"), {
    recursive: true,
    filter: (src) => {
      const base = path.basename(src);
      if (base === "_headers") return false;
      if (/^ort-wasm-simd-threaded.*\.wasm$/i.test(base)) return false;
      return true;
    },
  });

  // 6. Copy LICENSE & generate npm README.md
  await copyFile(path.join(repoRoot, "LICENSE"), path.join(outDir, "LICENSE"));

  const npmReadme = `# dabang

**Dabang Local — The Local Execution Engine for AI Agents.**

Open-Core (MIT) deterministic local execution runtime with zero-dependency **PDF Kit** & **Image Kit**, declarative Recipe v2 DAG runner, zero-code CLI/MCP Adapter loader, modular Pro Kit manager (\`dabang kit install\`), and built-in **MCP Server** for [dabang.dev](https://dabang.dev).

> Works with both **Node.js 20+** (\`npx dabang\`) and **Bun 1.3+** (\`bunx dabang\`). 100% local, zero cloud uploads.

## Quick Start

\`\`\`bash
# Zero-dependency headless PDF & Image capabilities (structured ExecutionResultEnvelope v1 JSON)
npx dabang pdf info --dir ./docs --input contract.pdf --json
npx dabang pdf merge --dir ./docs --input "*.pdf" --output-name merged.pdf --json
npx dabang pdf split --dir ./docs --input merged.pdf --range "1-2,3" --json
npx dabang pdf extract-text --dir ./docs --input contract.pdf --json
npx dabang pdf strip-metadata --dir ./docs --input contract.pdf --json
npx dabang image strip-exif --dir ./photos --input "*.jpg" --json

# Install commercial Pro kits (e.g. Dabang PDF Pro: redact, extract-tables, diff, ocr, compress)
npx dabang license import --token "<es256-jws>"
npx dabang kit install pdf-pro
npx dabang kit list

# Inspect available local engines (FFmpeg, whisper.cpp, Ollama / LM Studio) & adapters
npx dabang doctor
npx dabang adapters list --dir ./workspace --json

# Install the bundled Agent Skill (Claude Code / Codex / Cursor / ~/.agents)
npx dabang skill install

# Start Local Studio UI + /review/<jobId> + API + Streamable HTTP MCP on 127.0.0.1:4173
npx dabang serve --dir ./workspace
\`\`\`

## Built-in MCP Server (Claude Code / Claude Desktop / Cursor / Codex)

\`\`\`json
{
  "mcpServers": {
    "dabang": {
      "command": "npx",
      "args": ["-y", "dabang", "mcp", "--dir", "/path/to/your/workspace"]
    }
  }
}
\`\`\`

## Security Model

1. **Explicit Workspace Allowlist**: Only files inside \`--dir\` roots can be read or written (canonical \`realpath\` validation blocks traversal and symlink escapes).
2. **Loopback-First + Bearer Token**: Binds to \`127.0.0.1\` by default with an ephemeral 256-bit session token. Non-loopback hosts require \`--auth-token\` / \`DABANG_AUTH_TOKEN\`.
3. **SHA-256 Pinned Adapter Trust & Kit Verification**: Custom \`*.adapter.yaml\` files require explicit approval via \`dabang trust <adapter-id>\`; commercial kits verify SHA-256 and ES256 offline entitlements.
4. **No Shell Execution**: Native binaries are always spawned via \`argv\` arrays (\`shell: false\`).

## License

MIT © [dabang.dev](https://dabang.dev)
`;
  await writeFile(path.join(outDir, "README.md"), npmReadme, "utf8");

  // 7. Generate publish-ready package.json
  const githubRepo = process.env.GITHUB_REPOSITORY;
  const includeRepo =
    process.env.NPM_INCLUDE_REPOSITORY === "1" ||
    process.env.GITHUB_REPOSITORY_VISIBILITY === "public";
  const npmPkg: Record<string, unknown> = {
    name: "dabang",
    version: appPkg.version,
    description:
      "The Local Execution Engine for AI Agents — deterministic local PDF/Image kits, Recipe v2 DAG runner, zero-code adapters, and built-in MCP server.",
    license: appPkg.license ?? "MIT",
    type: "module",
    homepage: "https://dabang.dev",
    ...(includeRepo && githubRepo
      ? {
          repository: {
            type: "git",
            url: `git+https://github.com/${githubRepo}.git`,
            directory: "apps/local-runtime",
          },
          bugs: {
            url: `https://github.com/${githubRepo}/issues`,
          },
        }
      : {}),
    keywords: [
      "dabang",
      "local-first",
      "mcp",
      "workflow",
      "dag",
      "recipe",
      "ffmpeg",
      "whisper",
      "ollama",
      "ai-agent",
      "cli",
    ],
    bin: {
      dabang: "bin/dabang.mjs",
    },
    files: ["bin/", "assets/", "README.md", "LICENSE"],
    engines: {
      node: ">=20.0.0",
    },
    publishConfig: {
      access: "public",
      registry: "https://registry.npmjs.org/",
    },
  };
  await writeFile(
    path.join(outDir, "package.json"),
    `${JSON.stringify(npmPkg, null, 2)}\n`,
    "utf8",
  );

  console.log(
    `Built publishable npm package 'dabang@${appPkg.version}' -> ${outDir}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
