# Implementation Plan: Landing Page Admin Console

**Branch**: `002-landingpage-admin` | **Date**: 2026-01-12 | **Spec**: `specs/002-landingpage-admin/spec.md`
**Input**: Feature specification from `/specs/002-landingpage-admin/spec.md`

**Note**: This template is filled in by the `/speckit.plan` command. See `.specify/templates/commands/plan.md` for the execution workflow.

## Summary

Deliver a landing page admin console inside `apps/app` with menus and CRUD for company profile, focus areas, projects, metrics, social channels, and subscriptions. Extend the admin API in `apps/api` to expose read/write endpoints protected by admin auth, reuse the existing Drizzle schema, and build UI with shared components from `@repo/ui`. Optionally integrate `@repo/ws-protocol` for realtime preview or sync, gated by a feature flag.

## Technical Context

**Language/Version**: TypeScript 5.9 (repo), Bun 1.3+  
**Primary Dependencies**: Hono, Zod, Drizzle ORM, tRPC (app shell), TanStack Router, React 19, Tailwind CSS v4, `@repo/ui`, optional `@repo/ws-protocol`  
**Storage**: PostgreSQL (Drizzle schema in `db/schema/landing.ts`)  
**Testing**: Vitest + existing API tests in `apps/api/tests`  
**Target Platform**: Web admin console (apps/app) + API (apps/api)  
**Project Type**: Web application + API  
**Performance Goals**: Admin list views render within 2s; CRUD actions under 400ms p95; optional ws updates under 1s  
**Constraints**: Use existing landing schema; admin routes require app session auth; UI must use shared components/tokens  
**Scale/Scope**: Single-tenant admin, low data volume (<500 records total), 6-8 admin screens

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- Code quality: lint, typecheck, and conventions satisfied for all touched code.
- Testing: new or changed behavior has required unit/integration coverage.
- UX consistency: UI changes use shared components and meet accessibility expectations.
- Performance: feature budgets defined and measured; no unapproved regression.
- Review readiness: risks, rollout, and monitoring notes included when applicable.

## Project Structure

### Documentation (this feature)

```text
specs/002-landingpage-admin/
������ plan.md              # This file (/speckit.plan command output)
������ research.md          # Phase 0 output (/speckit.plan command)
������ data-model.md        # Phase 1 output (/speckit.plan command)
������ quickstart.md        # Phase 1 output (/speckit.plan command)
������ contracts/           # Phase 1 output (/speckit.plan command)
������ tasks.md             # Phase 2 output (/speckit.tasks command - NOT created by /speckit.plan)
```

### Source Code (repository root)

```text
apps/
������ api/
��   ������ lib/landing-repo.ts
��   ������ routers/landing.ts
��   ������ routers/landing-admin.ts
������ app/
��   ������ components/layout/
��   ������ routes/(app)/
������ web/
    ������ pages/index.astro

db/
������ schema/landing.ts

packages/
������ ui/
������ ws-protocol/ (optional integration)
```

**Structure Decision**: Use existing multi-app structure. Admin UI lives in `apps/app`, admin API in `apps/api`, and landing data in `db/schema/landing.ts`. Shared UI components remain in `packages/ui`.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

None.
