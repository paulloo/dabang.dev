# Research Notes: Landing Admin Management

## Decision 1: Keep landing admin endpoints in Hono routers (REST)
- Decision: Use existing Hono routers (`apps/api/routers/landing-admin.ts`, `apps/api/routers/landing.ts`) for admin and public landing APIs.
- Rationale: Current landing routes already ship via Hono with Zod validation and a dedicated repository layer; extending them avoids mixing patterns inside tRPC and keeps public endpoints simple for the Astro frontend.
- Alternatives considered: Move landing admin to tRPC procedures for consistency with other domains. Rejected because landing routes are already REST-based and used by non-typed clients (curl/ops scripts).

## Decision 2: Bearer token admin auth using `ADMIN_TOKEN`
- Decision: Use the existing `ADMIN_TOKEN` bearer auth middleware for all admin endpoints.
- Rationale: Lightweight and already implemented; avoids introducing a full admin UI or user roles for this landing content management phase.
- Alternatives considered: Session-based auth via Better Auth. Rejected due to added frontend/admin UI scope not required for backend completion.

## Decision 3: Data model stays in `db/schema/landing.ts`
- Decision: Use the existing Postgres/Drizzle schema for company profile, focus areas, projects, project metrics, social channels, and subscriptions.
- Rationale: Tables already exist with indexes and constraints; aligns with current repository queries used by the public landing payload.
- Alternatives considered: Store landing content in flat JSON or CMS. Rejected because Drizzle schema already exists and is integrated with the API.

## Decision 4: Performance budgets tied to landing payload latency
- Decision: Set API budgets to p95 < 200ms for `GET /public/landing` and p95 < 500ms for admin writes.
- Rationale: Frontend performance goal (LCP < 2s) depends on fast landing payloads; admin writes can tolerate slightly higher latency.
- Alternatives considered: No explicit budgets. Rejected to comply with Constitution performance requirements.
