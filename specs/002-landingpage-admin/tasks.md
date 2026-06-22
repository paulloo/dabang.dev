---

description: "Task list for landing page admin console implementation"
---

# Tasks: Landing Page Admin Console

**Input**: Design documents from `/specs/002-landingpage-admin/`
**Prerequisites**: plan.md (required), spec.md (required), research.md, data-model.md, contracts/

**Tests**: Required by constitution for new/changed behavior. Include API integration tests and UI sanity tests.

**Organization**: Tasks grouped by user story to enable independent implementation and testing.

## Phase 1: Setup (Shared Infrastructure)

- [X] T001 Review existing admin app routing/layout and landing API structure in `apps/app` and `apps/api`
- [X] T002 Verify env/config needs for session-based admin auth in `apps/api/lib/env.ts`
- [X] T003 [P] Add feature flag plumbing for ws-protocol in `apps/app/.env.example` and `apps/app/lib/env.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

- [X] T004 Implement session-based admin auth middleware in `apps/api/lib/admin-auth.ts`
- [X] T005 [P] Add admin role guard helper (owner/admin) in `apps/api/lib/auth.ts`
- [X] T006 Update landing admin router auth to use session middleware in `apps/api/routers/landing-admin.ts`
- [X] T007 [P] Add shared admin API client wrapper in `apps/app/lib/landing-admin.ts`
- [X] T008 [P] Add UI error banner component if missing in `packages/ui/components/alert.tsx`

**Checkpoint**: Admin API routes are protected by app session auth and shared UI basics exist.

---

## Phase 3: User Story 1 - Manage Landing Content (Priority: P1) MVP

**Goal**: Admin can manage company profile, focus areas, and social channels with ordering and status.

**Independent Test**: Update company profile + focus areas + social channels via admin UI and verify `/public/landing` reflects changes.

### Tests for User Story 1

- [X] T009 [P] [US1] Add integration test for company profile admin routes in `apps/api/tests/landing-company-admin.test.ts`
- [X] T010 [P] [US1] Add integration test for focus area admin routes in `apps/api/tests/landing-focus-areas-admin.test.ts`
- [X] T011 [P] [US1] Add integration test for social channel admin routes in `apps/api/tests/landing-socials-admin.test.ts`

### Implementation for User Story 1

- [X] T012 [P] [US1] Add admin read/update endpoints for company profile in `apps/api/routers/landing-admin.ts`
- [X] T013 [P] [US1] Add admin list/update endpoints for focus areas in `apps/api/routers/landing-admin.ts`
- [X] T014 [P] [US1] Add admin list/update endpoints for social channels in `apps/api/routers/landing-admin.ts`
- [X] T015 [P] [US1] Add company profile form route in `apps/app/routes/(app)/landing-company.tsx`
- [X] T016 [P] [US1] Add focus areas list/editor route in `apps/app/routes/(app)/landing-focus-areas.tsx`
- [X] T017 [P] [US1] Add social channels list/editor route in `apps/app/routes/(app)/landing-social-channels.tsx`
- [X] T018 [US1] Wire landing admin menu items in `apps/app/components/layout/constants.ts`
- [X] T019 [US1] Add admin API wiring + optimistic refresh in `apps/app/lib/landing-admin.ts`

**Checkpoint**: US1 flows are complete and independently testable.

---

## Phase 4: User Story 2 - Manage Projects and Metrics (Priority: P2)

**Goal**: Admin can create/update projects, soft-delete via status, and manage metrics.

**Independent Test**: Create a project with metrics and verify landing payload returns metrics in order.

### Tests for User Story 2

- [X] T020 [P] [US2] Add integration test for project admin CRUD in `apps/api/tests/landing-projects-admin.test.ts`
- [X] T021 [P] [US2] Add integration test for project metrics admin routes in `apps/api/tests/landing-metrics-admin.test.ts`

### Implementation for User Story 2

- [X] T022 [US2] Add project list/create/update endpoints in `apps/api/routers/landing-admin.ts`
- [X] T023 [US2] Add metrics list/create endpoints in `apps/api/routers/landing-admin.ts`
- [X] T024 [P] [US2] Add projects list/editor route in `apps/app/routes/(app)/landing-projects.tsx`
- [X] T025 [P] [US2] Add metrics editor UI in `apps/app/routes/(app)/landing-metrics.tsx`
- [X] T026 [US2] Enforce soft-delete status transitions in `apps/api/lib/landing-repo.ts`

**Checkpoint**: US2 flows are complete and independently testable.

---

## Phase 5: User Story 3 - Configure Landing Display and Interaction (Priority: P3)

**Goal**: Admin can configure visibility and ordering using existing status/sortOrder fields, with ws-protocol streaming for preview.

**Independent Test**: Toggle status/order and confirm landing payload + preview updates (if ws enabled).

### Tests for User Story 3

- [X] T027 [P] [US3] Add integration test for ordering/visibility rules in `apps/api/tests/landing-visibility-admin.test.ts`

### Implementation for User Story 3

- [X] T028 [US3] Add ordering/visibility controls to forms in `apps/app/routes/(app)/landing-focus-areas.tsx`
- [X] T029 [US3] Add ordering/visibility controls to forms in `apps/app/routes/(app)/landing-social-channels.tsx`
- [X] T030 [P] [US3] Add ws-protocol client hook for preview sync in `apps/app/lib/ws-landing.ts`
- [X] T031 [US3] Wire ws-protocol updates to admin save flows behind feature flag in `apps/app/lib/landing-admin.ts`

**Checkpoint**: US3 flows complete; optional ws preview verified.

---

## Phase 6: Polish & Cross-Cutting Concerns

- [X] T032 [P] Add subscriptions read-only list route in `apps/app/routes/(app)/landing-subscriptions.tsx`
- [X] T033 [P] Add subscriptions admin endpoint in `apps/api/routers/landing-admin.ts`
- [X] T034 [P] Add admin UI empty/loading/error states in `apps/app/routes/(app)/*.tsx`
- [X] T035 [P] Add API error banner usage in admin forms in `apps/app/routes/(app)/*.tsx`
- [X] T036 Update admin quickstart docs in `specs/002-landingpage-admin/quickstart.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies
- **Foundational (Phase 2)**: Depends on Setup completion
- **User Stories (Phase 3+)**: Depend on Foundational completion
- **Polish (Phase 6)**: Depends on all user stories complete

### User Story Dependencies

- **US1**: Can start after Foundational
- **US2**: Can start after Foundational
- **US3**: Can start after US1 (relies on shared UI patterns)

### Parallel Opportunities

- Tasks marked [P] can run in parallel if they touch different files
- Tests within a user story can run in parallel

---

## Parallel Example: User Story 1

```bash
Task: "Add integration test for company profile admin routes in apps/api/tests/landing-company-admin.test.ts"
Task: "Add integration test for focus area admin routes in apps/api/tests/landing-focus-areas-admin.test.ts"
Task: "Add integration test for social channel admin routes in apps/api/tests/landing-socials-admin.test.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational
3. Complete Phase 3: User Story 1
4. Validate US1 independently

### Incremental Delivery

1. US1 -> US2 -> US3
2. Polish & cross-cutting updates
