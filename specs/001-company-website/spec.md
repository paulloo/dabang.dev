# Feature Specification: Company Website

**Feature Branch**: `001-company-website`  
**Created**: 2026-01-12  
**Status**: Shipped  
**Input**: User description: Build dabang.dev as the official company site to
establish brand, communicate vision, showcase tools/apps/AI work, support
social media and ecommerce exploration, and serve as the future business entry
point for users, partners, and investors.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Understand the Company (Priority: P1)

As a first-time visitor, I want to understand who Dabang is, what it does
today, and its vision, so I can decide whether to follow or reach out.

**Why this priority**: This is the primary business purpose and must work even
without other features.

**Independent Test**: A visitor can identify the company mission, current focus
areas, and stage of development from the homepage without using other pages.

**Acceptance Scenarios**:

1. **Given** a first-time visitor, **When** they view the homepage, **Then**
   they can find the company name, mission, and current focus areas.
2. **Given** a visitor looking for business context, **When** they scroll the
   overview section, **Then** they can see the current stage and future intent.

---

### User Story 2 - Evaluate Credibility and Reach Out (Priority: P2)

As a potential partner or investor, I want to see evidence of work and a clear
contact path, so I can evaluate credibility and start a conversation.

**Why this priority**: Credibility and contact are essential for partnerships
and investment discussions.

**Independent Test**: A visitor can find a portfolio or project list and send
an inquiry without navigating other stories.

**Acceptance Scenarios**:

1. **Given** a visitor seeking proof of work, **When** they open the projects
   section, **Then** they can view listed projects with clear status.
2. **Given** a visitor who wants to contact the company, **When** they open the
   contact section, **Then** they can submit an inquiry or find direct channels.

---

### User Story 3 - Follow Updates and Channels (Priority: P3)

As a follower, I want quick access to social channels and updates about the
one-person company workflow, so I can keep track of progress.

**Why this priority**: Social presence supports brand growth but is secondary
to core company understanding.

**Independent Test**: A visitor can reach all official channels and identify
what kinds of updates to expect.

**Acceptance Scenarios**:

1. **Given** a visitor looking for social channels, **When** they view the
   social section, **Then** they can access each official channel.
2. **Given** a visitor interested in workflow content, **When** they read the
   updates section, **Then** they understand the type of content shared.

---

### Edge Cases

- What happens when there are no live projects yet?
- How does the site communicate exploratory or inactive initiatives?
- What happens when a contact submission fails?
- How does the site handle missing or outdated social links?

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The site MUST present the company identity, mission, and vision.
- **FR-002**: The site MUST list current focus areas, including tools, apps,
  mini-programs, AI development, and ecommerce exploration, with clear status.
- **FR-003**: The site MUST showcase projects or experiments with a status
  indicator (active, paused, concept).
- **FR-004**: The site MUST provide a clear contact mechanism and at least one
  direct contact channel.
- **FR-005**: The site MUST surface official social media channels in one
  dedicated section.
- **FR-006**: The site MUST describe the one-person company workflow vision and
  the intent to share learnings.
- **FR-007**: The site MUST state that dabang.dev is the primary entry point for
  future business direction and partnerships.

### UX Consistency Requirements

- **UX-001**: UI MUST use shared components, tokens, and interaction patterns.
- **UX-002**: User flows MUST match existing copy, spacing, and state conventions.
- **UX-003**: UI MUST meet accessibility expectations (keyboard, focus, semantics).

### Performance Requirements

- **PERF-001**: Primary pages MUST display meaningful content within 2 seconds
  on standard broadband connections.
- **PERF-002**: Navigation between primary sections MUST feel immediate to users
  and not interrupt reading flow.
- **PERF-003**: Any approved performance regression MUST be documented with a
  mitigation plan.

### Key Entities *(include if feature involves data)*

- **Company Profile**: Mission, vision, stage, and narrative about the founder.
- **Focus Area**: Current domains of work with status and brief description.
- **Project/Experiment**: Work item with title, status, and short summary.
- **Contact Inquiry**: Message submitted by a visitor with topic and response
  expectation.
- **Social Channel**: Official channel link with platform name and handle.

### Assumptions & Dependencies

- The founder can provide accurate company profile content and current focus
  areas at launch.
- Official social handles and contact channels are available and maintained.
- Project listings may be limited at first, so status labels must reflect early
  exploration.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 95% of test users can find the mission and focus areas within
  60 seconds.
- **SC-002**: 90% of test users can locate a contact path in under 30 seconds.
- **SC-003**: 100% of listed social links are reachable and current at launch.
- **SC-004**: The site converts at least 5% of qualified visits into a contact
  inquiry within the first 90 days.
