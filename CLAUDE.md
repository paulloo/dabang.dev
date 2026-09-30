## Project Overview

Full-stack React application template optimized for Cloudflare Workers deployment.

## Monorepo Structure

- `apps/web/` - Marketing static website
- `apps/app/` - Main application SPA
- `apps/api/` - tRPC API server
- `apps/email/` - React Email templates for authentication emails
- `apps/studio/` - Dabang Local Studio: no-auth SPA hosting local-first, browser-only plugins (see `specs/004-dabang-local-studio/`)
- `packages/core/` - Shared core utilities and WebSocket functionality
- `packages/ui/` - Shared UI components and shadcn/ui management scripts
- `packages/plugin-sdk/` - Manifest schema and Worker protocol contract for Dabang Local Studio plugins
- `plugins/image-optimize/` - Rust/Wasm image resize + WebP plugin (Worker-isolated)
- `plugins/ai-chat/` - WebGPU/WebLLM local chat plugin
- `db/` - Drizzle ORM schemas and migrations
- `infra/` - Terraform infrastructure configuration
- `docs/` - VitePress documentation site
- `scripts/` - Build and utility scripts

## Tech Stack

- **Runtime:** Bun (>=1.3.0), TypeScript 5.8
- **Frontend:** React 19, TanStack Router, Jotai, shadcn/ui, Tailwind CSS v4, Better Auth
- **Backend:** Hono framework, tRPC
- **Database:** Neon PostgreSQL, Drizzle ORM
- **Testing:** Vitest, Happy DOM
- **Deployment:** Cloudflare Workers, Wrangler

## Essential Commands

```bash
# Development
bun dev                        # Start web app dev server
bun web:dev                    # Start web app (shortcut)
bun api:dev                    # Start API server (shortcut)
bun app:dev                    # Start main app (shortcut)
bun studio:dev                 # Start Dabang Local Studio dev server
bun studio:worker:dev          # Start the Pro API worker (wrangler dev, :8788; Vite proxies /api to it)
bun --cwd apps/studio pro:keys <kid>  # Generate a Pro signing key pair (private JWK + public JWKS)

# Building
bun build                      # Build all apps
bun web:build                  # Build web app (shortcut)
bun app:build                  # Build main app (shortcut)
bun studio:build                # Build Dabang Local Studio
bun --filter @repo/api build   # Build API types

# Typecheck note: the studio resolves @repo/plugin-sdk and @repo/watermark-core types from their
# gitignored dist/. Before `bun run typecheck` in apps/studio, run
# `cd packages/plugin-sdk && npx tsc -b` and `cd packages/watermark-core && npx tsc -b`.

# Testing
# NOTE: use `bun run test`, NOT `bun test` — Bun's builtin `test` subcommand
# shadows the "test": "vitest" script and runs its own runner, which ignores
# vitest's happy-dom environment and reports false failures.
bun run test                   # Run all tests (vitest)
bun web:test                   # Test web app (shortcut)
bun app:test                   # Test main app (shortcut)
bun api:test                   # Test API (shortcut)

# UI Components
bun ui:add <component>         # Add shadcn/ui component
bun ui:list                    # List installed components
bun ui:update                  # Update all components
bun ui:essentials              # Install essential components

# Email Templates
bun email:dev                  # Start email preview server
bun email:build                # Build email templates
bun email:export               # Export static email templates

# Other
bun lint                       # Lint all code
bun --filter @repo/db push     # Apply DB schema changes

# Database
bun --filter @repo/db generate # Generate migrations
bun --filter @repo/db studio   # Open DB GUI
bun --filter @repo/db seed     # Seed sample data

# Deployment
# Build required packages first
bun email:build                # Build email templates
bun web:build                  # Build marketing site
bun app:build                  # Build main React app

# Deploy all applications
bun web:deploy                 # Deploy marketing site
bun api:deploy                 # Deploy API server
bun app:deploy                 # Deploy main React app
```

## Code Conventions

1. **Functional Programming:** Favor functional patterns (e.g., hooks, pure functions) over class-based code for better composability and testability.
2. **Modern TypeScript:** Leverage latest features (e.g., const assertions, template literals); avoid legacy patterns like `_` prefixes for private variables.
3. **Imports:** Use named imports (e.g., `import { foo } from "bar";`) for tree-shaking, readability, and modern standards; avoid namespace imports (e.g., `import * as baz from "bar";`).
4. **Bun/Hono Idioms:** Incorporate Bun-specific features (e.g., native APIs) and Hono middleware patterns for performance and simplicity.
5. **Comments:** Use brief `//` rationale comments for non-obvious logic; reserve `@file` JSDoc blocks for core architectural files only.
