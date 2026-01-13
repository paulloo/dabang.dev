# dabang.dev Development Guidelines

Auto-generated from all feature plans. Last updated: 2026-01-12

## Active Technologies
- TypeScript 5.9, Bun 1.3+ + Hono, Zod, Drizzle ORM, tRPC (shared API stack), PostgreSQL (Neon/Hyperdrive) (001-company-website)
- PostgreSQL via Drizzle (`db/schema/landing.ts`) (001-company-website)
- TypeScript 5.9 (repo), Bun 1.3+ + Hono, Zod, Drizzle ORM, tRPC (app shell), TanStack Router, React 19, Tailwind CSS v4, `@repo/ui`, optional `@repo/ws-protocol` (002-landingpage-admin)
- PostgreSQL (Drizzle schema in `db/schema/landing.ts`) (002-landingpage-admin)

- TypeScript (repo TS 5.9), Bun 1.3+ + Astro 5 (apps/web), React 19 islands, Tailwind CSS v4, Hono + tRPC (001-company-website)

## Project Structure

```text
backend/
frontend/
tests/
```

## Commands

npm test; npm run lint

## Code Style

TypeScript (repo TS 5.9), Bun 1.3+: Follow standard conventions

## Recent Changes
- 002-landingpage-admin: Added TypeScript 5.9 (repo), Bun 1.3+ + Hono, Zod, Drizzle ORM, tRPC (app shell), TanStack Router, React 19, Tailwind CSS v4, `@repo/ui`, optional `@repo/ws-protocol`
- 001-company-website: Added TypeScript 5.9, Bun 1.3+ + Hono, Zod, Drizzle ORM, tRPC (shared API stack), PostgreSQL (Neon/Hyperdrive)

- 001-company-website: Added TypeScript (repo TS 5.9), Bun 1.3+ + Astro 5 (apps/web), React 19 islands, Tailwind CSS v4, Hono + tRPC

<!-- MANUAL ADDITIONS START -->
<!-- MANUAL ADDITIONS END -->
