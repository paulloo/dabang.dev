# Research: Landing Page Admin Console

## Decision Log

- Decision: Use existing Hono REST admin routes in `apps/api` and extend with read/update/delete endpoints as needed.
  Rationale: Current landing admin routes already exist and align with the public landing API; extending keeps the API surface consistent.
  Alternatives considered: Migrate to tRPC-only admin endpoints; rejected to avoid rework and keep landing API co-located.

- Decision: Build admin UI in `apps/app` using TanStack Router and shared `@repo/ui` components.
  Rationale: The app already provides authenticated layouts and UI patterns; reuse minimizes design drift.
  Alternatives considered: Create a separate admin app in `apps/web`; rejected to avoid duplicating auth/layout.

- Decision: Keep data model aligned with `db/schema/landing.ts` and rely on `status` + `sortOrder` for visibility/ordering.
  Rationale: The schema already includes ordering and status fields to control landing presentation.
  Alternatives considered: Add a new landing_settings table; deferred unless new requirements emerge.

- Decision: Treat ws-protocol integration as an optional enhancement behind a feature flag.
  Rationale: Realtime sync improves admin preview but should not block CRUD delivery.
  Alternatives considered: Require ws-protocol for all updates; rejected to avoid availability risks.
