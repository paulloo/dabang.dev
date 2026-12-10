# Feature Specification: Landing Page Admin Console

**Feature Branch**: `002-landingpage-admin`  
**Created**: 2026-01-12  
**Status**: Shipped  
**Input**: User description: "Based on the existing landing page feature, build the admin console menus and CRUD for landing content (project, focus_area, company_profile, social_channel, project_metric, subscription), configure landing page display/interaction, reuse packages/ui, and optionally integrate ws-protocol into the frontend."

## Clarifications

### Session 2026-01-12

- Q: What auth model should the admin console use? → A: Migrate to the app's auth/session model.
- Q: How should ws-protocol be used if enabled? → A: Stream admin updates to the landing page.
- Q: Who can access landing admin features? → A: Only org owners/admins.
- Q: How should project deletion be handled? → A: Soft-delete via status (paused/archived), no hard delete.
- Q: What subscription actions are allowed? → A: Read-only view/export.
- Q: How is landing display order managed? → A: Use existing sortOrder/status fields only.
- Q: Which clients receive ws-protocol updates? → A: Authenticated preview/console clients only.
- Q: How should admin errors be surfaced? → A: Inline field errors plus page-level API failure banner.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Manage Landing Content (Priority: P1)

As an admin, I want to edit the company profile, focus areas, and social channels so the landing page reflects the latest messaging and ordering.

**Why this priority**: The landing page content must be correct and up to date; this is the core admin need.

**Independent Test**: An admin can update company profile text, reorder focus areas, and add/remove social channels, then see the changes in the public landing payload.

**Acceptance Scenarios**:

1. **Given** an authenticated admin, **When** they update the company profile, **Then** the public landing endpoint returns the new profile fields.
2. **Given** an authenticated admin, **When** they reorder focus areas and toggle status, **Then** the landing payload reflects the new order and visibility.

---

### User Story 2 - Manage Projects and Metrics (Priority: P2)

As an admin, I want to create, update, and retire projects and add metrics so the landing page can showcase work with clear proof points.

**Why this priority**: Projects and metrics are the credibility section; keeping them accurate is essential.

**Independent Test**: An admin can add a project and metrics and verify they render in the landing payload for public use.

**Acceptance Scenarios**:

1. **Given** an authenticated admin, **When** they create a project with status and platforms, **Then** it appears in the landing payload with those fields.
2. **Given** an authenticated admin, **When** they add metrics to a project, **Then** the metrics list appears in descending period order.

---

### User Story 3 - Configure Landing Display and Interaction (Priority: P3)

As an admin, I want to control landing section visibility and ordering so I can tune the page narrative without code changes.

**Why this priority**: Content needs to be iterated quickly without a dev release for every copy change.

**Independent Test**: An admin can toggle section visibility and ordering using existing data fields and the public landing output reflects the configuration.

**Acceptance Scenarios**:

1. **Given** an authenticated admin, **When** they adjust section ordering via sort fields, **Then** the public landing payload is returned in that order.
2. **Given** an authenticated admin, **When** they deactivate an item, **Then** it is excluded from the public landing payload.

---

### Edge Cases

- What happens when there is no company profile yet?
- How does the system handle deleting a project that still has metrics?
- What happens when social channel URLs are invalid or duplicated?
- What happens when an admin session is missing or expired?
- How does the UI handle empty lists for focus areas or projects?

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Admins MUST be able to view and update the singleton company profile.
- **FR-002**: Admins MUST be able to create, update, reorder, and deactivate focus areas.
- **FR-003**: Admins MUST be able to create, update, and soft-delete projects via status changes.
- **FR-004**: Admins MUST be able to create project metrics and view metrics per project.
- **FR-005**: Admins MUST be able to create, update, reorder, and deactivate social channels.
- **FR-006**: Admins MUST be able to view/export subscriptions (read-only).
- **FR-007**: The admin UI MUST expose landing configuration using existing fields (status, sort order) without direct DB access.
- **FR-008**: Admin API routes MUST use the app auth/session model and return validation errors for invalid payloads.
- **FR-012**: Access to landing admin features MUST be restricted to org owners/admins.
- **FR-009**: The landing public payload MUST reflect admin changes within one refresh cycle.
- **FR-010**: UI MUST use shared components from `@repo/ui`; new components MUST be added there when needed.
- **FR-011**: If ws-protocol integration is enabled, it MUST stream admin updates to landing page clients, be feature-flagged, and non-blocking for admin CRUD flows.

### UX Consistency Requirements

- **UX-001**: UI MUST use shared components, tokens, and interaction patterns.
- **UX-002**: User flows MUST match existing copy, spacing, and state conventions.
- **UX-003**: UI MUST meet accessibility expectations (keyboard, focus, semantics).
- **UX-004**: Admin forms MUST surface inline field validation errors and show a page-level banner for API failures.

### Performance Requirements

- **PERF-001**: Admin list pages MUST render meaningful content within 2 seconds on standard broadband.
- **PERF-002**: CRUD actions MUST complete in under 400ms p95 for typical payload sizes.
- **PERF-003**: Any approved performance regression MUST be documented with a mitigation plan.

### Key Entities *(include if feature involves data)*

- **Company Profile**: Singleton content for landing hero and narrative.
- **Focus Area**: Ordered list of focus items with status and summary.
- **Project**: Project listing with status and platforms.
- **Project Metric**: Metrics attached to projects for credibility.
- **Social Channel**: Ordered list of social links with status.
- **Subscription**: Email subscription records (view-only for admins).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Admins can complete CRUD for each entity with 0 errors in a guided test run.
- **SC-002**: Landing public payload reflects admin changes within 60 seconds.
- **SC-003**: 95% of admin page views complete within the performance budgets.
- **SC-004**: 0 auth bypass incidents are observed during internal testing.
