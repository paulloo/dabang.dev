# Tasks: Backend Admin Management for Landing Content

**Input**: Design documents from `specs/001-company-website/`
**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Tests are REQUIRED for each user story; include integration coverage for API routes.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Project initialization and basic structure

- [ ] T001 Ensure `ADMIN_TOKEN` is documented for local use in `apps/api/.env.example`
- [ ] T002 [P] Add API test helper to create authenticated requests in `apps/api/tests/helpers.ts`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core infrastructure that MUST be complete before ANY user story can be implemented

**CRITICAL**: No user story work can begin until this phase is complete

- [ ] T003 [P] Add reusable landing admin fixtures for tests in `apps/api/tests/fixtures.ts`

**Checkpoint**: Foundation ready - user story implementation can now begin in parallel

---

## Phase 3: User Story 1 - Understand the Company (Priority: P1) MVP

**Goal**: Admins can manage company profile and focus areas so the homepage shows mission, stage, and focus areas.

**Independent Test**: `GET /public/landing` returns the updated company profile and ordered focus areas after admin updates.

### Tests for User Story 1 (Required)

- [ ] T004 [P] [US1] Add integration test for `POST /admin/company-profile` and `GET /public/landing` in `apps/api/tests/landing-company-admin.test.ts`
- [ ] T005 [P] [US1] Add integration test for `POST /admin/focus-areas` ordering in `apps/api/tests/landing-focus-areas-admin.test.ts`

### Implementation for User Story 1

- [ ] T006 [US1] Implement `POST /admin/company-profile` handler with Zod validation in `apps/api/routers/landing-admin.ts`
- [ ] T007 [US1] Ensure focus area `sortOrder` defaults are applied consistently in `apps/api/routers/landing-admin.ts`

**Checkpoint**: User Story 1 should be fully functional and independently testable

---

## Phase 4: User Story 2 - Evaluate Credibility and Reach Out (Priority: P2)

**Goal**: Admins can manage projects and metrics; visitors can submit a contact subscription.

**Independent Test**: `GET /public/landing` returns projects with metrics and subscription endpoint accepts valid emails.

### Tests for User Story 2 (Required)

- [ ] T008 [P] [US2] Add integration test for `POST /admin/projects` + `POST /admin/metrics` in `apps/api/tests/landing-projects-admin.test.ts`
- [ ] T009 [P] [US2] Expand subscription success/conflict tests in `apps/api/tests/subscriptions.test.ts`

### Implementation for User Story 2

- [ ] T010 [US2] Add metrics date-range validation (periodStart <= periodEnd) in `apps/api/routers/landing-admin.ts`

**Checkpoint**: User Stories 1 and 2 should both work independently

---

## Phase 5: User Story 3 - Follow Updates and Channels (Priority: P3)

**Goal**: Admins can manage social channels and visitors see ordered channels on the landing page.

**Independent Test**: `GET /public/landing` returns social channels in admin-defined order after updates.

### Tests for User Story 3 (Required)

- [ ] T011 [P] [US3] Add integration test for `POST /admin/social-channels` ordering in `apps/api/tests/landing-socials-admin.test.ts`

### Implementation for User Story 3

- [ ] T012 [US3] Confirm social channel ordering is preserved in `apps/api/lib/landing-repo.ts` and payload mapping in `apps/api/routers/landing.ts`

**Checkpoint**: All user stories should now be independently functional

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Improvements that affect multiple user stories

- [ ] T013 [P] Update admin API usage notes in `apps/api/README.md`
- [ ] T014 Validate curl examples in `specs/001-company-website/quickstart.md`
- [ ] T015 [P] Add performance budget notes for landing payload in `apps/api/README.md`

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies - can start immediately
- **Foundational (Phase 2)**: Depends on Setup completion - BLOCKS all user stories
- **User Stories (Phase 3+)**: Depend on Foundational phase completion
- **Polish (Final Phase)**: Depends on all desired user stories being complete

### User Story Dependencies

- **User Story 1 (P1)**: Can start after Foundational (Phase 2)
- **User Story 2 (P2)**: Can start after Foundational (Phase 2)
- **User Story 3 (P3)**: Can start after Foundational (Phase 2)

### Within Each User Story

- Tests first, ensure they fail before implementation
- Validation before handler logic
- Handler logic before payload verification
- Story complete before moving to next priority

### Parallel Opportunities

- Setup: T002 can run in parallel with T001
- Foundational: T003 can run in parallel with any non-dependent setup tasks
- US1 tests T004 and T005 can run in parallel
- US2 tests T008 and T009 can run in parallel
- US3 test T011 can run in parallel with other story tasks
- Polish tasks T013 and T015 can run in parallel

---

## Parallel Example: User Story 1

```bash
Task: "Add integration test for POST /admin/company-profile and GET /public/landing in apps/api/tests/landing-company-admin.test.ts"
Task: "Add integration test for POST /admin/focus-areas ordering in apps/api/tests/landing-focus-areas-admin.test.ts"
```

---

## Parallel Example: User Story 2

```bash
Task: "Add integration test for POST /admin/projects + POST /admin/metrics in apps/api/tests/landing-projects-admin.test.ts"
Task: "Expand subscription success/conflict tests in apps/api/tests/subscriptions.test.ts"
```

---

## Parallel Example: User Story 3

```bash
Task: "Add integration test for POST /admin/social-channels ordering in apps/api/tests/landing-socials-admin.test.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational
3. Complete Phase 3: User Story 1
4. Stop and validate User Story 1 independently

### Incremental Delivery

1. Complete Setup + Foundational
2. Add User Story 1 -> Test independently -> Deploy/Demo
3. Add User Story 2 -> Test independently -> Deploy/Demo
4. Add User Story 3 -> Test independently -> Deploy/Demo
5. Finish with Polish tasks

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- Each user story should be independently completable and testable
- Avoid cross-story dependencies that break independent testing
