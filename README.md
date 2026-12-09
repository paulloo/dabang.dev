# Dabang.dev

**Dabang.dev** is a modern software studio and monorepo powering **Dabang Local** (`app.dabang.dev` — *"Private, composable tools that run where your files are."*).

## Core Values

- **Local First**: Your data and files stay on your machine. All computation and processing happen locally within browser-sandboxed workers or direct local runtimes.
- **User Ownership**: No cloud lock-in, complete control over your assets and pipelines.
- **Composable by Design**: Independent packages, plugins, and workflows that snap together seamlessly.
- **Trust Before Growth**: Secure, verifiable code, explicit permissions, and zero telemetry by default.

---

## Monorepo Layout

```text
├── apps/
│   ├── studio/                 # Dabang Local app shell (SPA hosting local plugins)
│   └── web/                    # Marketing & company site (Astro 5 + React 19 islands)
├── packages/
│   ├── plugin-sdk/             # Manifest schema & Worker protocol for Dabang Local plugins
│   ├── workflow-core/          # Core workflow execution engine & orchestration primitives
│   ├── image-core/             # High-performance image processing core primitives
│   └── segment-core/           # Segmentation & analysis utilities
├── plugins/                    # Independent local-first plugins & modules
└── tests/                      # Integration and unit test suites
```

---

## Quickstart

### Prerequisites
- [Bun](https://bun.sh/) v1.3+

### Installation & Development

```bash
# 1. Install dependencies
bun install

# 2. Start Dabang Local Studio app shell
bun studio:dev

# 3. Build Dabang Local Studio app shell for production
bun studio:build

# 4. Start marketing website locally
bun web:dev

# 5. Run test suites
bun run test
```

---

## License

Copyright © Dabang.dev and contributors. Licensed under the MIT License.
