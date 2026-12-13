# Dabang.dev

**Dabang.dev** is a modern software studio and monorepo powering **Dabang Local** (`app.dabang.dev` — _"Private, composable tools that run where your files are."_).

## Core Values

- **Local First**: Your data and files stay on your machine. All computation and processing happen locally within browser-sandboxed workers or direct local runtimes.
- **User Ownership**: No cloud lock-in, complete control over your assets and pipelines.
- **Composable by Design**: Independent packages, plugins, and workflows that snap together seamlessly.
- **Trust Before Growth**: Secure, verifiable code, explicit permissions, and zero telemetry by default.

---

## Monorepo Layout

```text
├── apps/
│   ├── local-runtime/          # `dabang` CLI, Recipe v2 DAG runner & built-in MCP server
│   ├── studio/                 # Dabang Local app shell (SPA hosting local plugins)
│   └── web/                    # Marketing & company site (Astro 5 + React 19 islands)
├── packages/
│   ├── local-engines/          # Native engine detection, declarative adapters & Wasm tools
│   ├── plugin-sdk/             # Manifest schema & Worker protocol for Dabang Local plugins
│   ├── workflow-core/          # Core workflow execution engine & Recipe v2 DAG validator
│   ├── image-core/             # High-performance image processing core primitives
│   └── segment-core/           # Segmentation & analysis utilities
├── plugins/                    # Independent local-first plugins & modules
├── skills/dabang/              # Official Agent Skill (Claude Code / Codex / Cursor)
└── tests/                      # Integration and unit test suites
```

---

## Quickstart

### Try the `dabang` CLI (Node.js 20+ or Bun 1.3+)

```bash
# Inspect local engines (FFmpeg, whisper.cpp, Ollama) & hardware advisor
npx dabang doctor

# Install the official Agent Skill into local AI coding agents
npx -y dabang skill install

# Start Local Runtime API + MCP server for a workspace directory
npx dabang serve --dir ./media
```

### Monorepo Development

#### Prerequisites

- [Bun](https://bun.sh/) v1.3+

#### Installation & Development

```bash
# 1. Install dependencies
bun install

# 2. Start Dabang Local Studio app shell
bun studio:dev

# 3. Build Dabang Local Studio app shell for production
bun studio:build

# 4. Run Local Runtime with local Studio UI
bun run local:dev -- --dir ./media

# 5. Build standalone npm package (`dabang`)
bun run local:build:npm

# 6. Start marketing website locally
bun web:dev

# 7. Run test suites
bun run test
```

---

## License

Copyright © Dabang.dev and contributors. Licensed under the MIT License.
