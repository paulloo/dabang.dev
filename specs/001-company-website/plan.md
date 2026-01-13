# Implementation Plan: Backend Admin Management for Landing Content

**Branch**: `001-company-website` | **Date**: 2026-01-12 | **Spec**: `specs/001-company-website/spec.md`
**Input**: Feature specification from `specs/001-company-website/spec.md`

**Note**: This template is filled in by the `/speckit.plan` command. See `.specify/templates/commands/plan.md` for the execution workflow.

## Summary

Extend and complete the backend admin management API that powers the company website landing content. Use the existing Hono router and Drizzle schema to manage company profile, focus areas, projects, project metrics, and social channels, plus subscriptions for updates. Ensure admin access is token-protected, inputs are validated with Zod, and public landing payloads are optimized for fast frontend rendering.

## Technical Context

**Language/Version**: TypeScript 5.9, Bun 1.3+  
**Primary Dependencies**: Hono, Zod, Drizzle ORM, tRPC (shared API stack), PostgreSQL (Neon/Hyperdrive)  
**Storage**: PostgreSQL via Drizzle (`db/schema/landing.ts`)  
**Testing**: Vitest (apps/api/tests), Bun test runner  
**Target Platform**: Cloudflare Workers (api + web)  
**Project Type**: web (apps/api + apps/web)  
**Performance Goals**: public landing payload p95 < 200ms; admin writes p95 < 500ms; frontend LCP < 2s on broadband  
**Constraints**: admin routes require `ADMIN_TOKEN` bearer auth; public routes are read-only; preserve ordering for focus areas/social channels  
**Scale/Scope**: single company profile; <= 20 focus areas; <= 50 projects; <= 10 social channels; <= 1000 subscriptions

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
specs/001-company-website/
  plan.md
  research.md
  data-model.md
  quickstart.md
  contracts/
  tasks.md
```

### Source Code (repository root)

```text
apps/
  api/
    lib/
    routers/
    tests/
  web/
    components/
    pages/
    lib/
    styles/

  app/
  email/

db/
  schema/
  migrations/

tests/
```

**Structure Decision**: Web application with a dedicated API package in `apps/api`, frontend in `apps/web`, and shared data in `db/`.

## Complexity Tracking

> **Fill ONLY if Constitution Check has violations that must be justified**

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| N/A | N/A | N/A |
