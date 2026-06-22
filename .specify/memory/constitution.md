<!--
Sync Impact Report:
- Version change: N/A (template) -> 1.0.0
- Modified principles: [PRINCIPLE_1_NAME] -> I. Code Quality Is Non-Negotiable;
  [PRINCIPLE_2_NAME] -> II. Testing Is Required Evidence;
  [PRINCIPLE_3_NAME] -> III. User Experience Consistency;
  [PRINCIPLE_4_NAME] -> IV. Performance Budgets Are Binding;
  [PRINCIPLE_5_NAME] -> V. Change Safety Before Speed
- Added sections: None (template filled)
- Removed sections: None
- Templates requiring updates: .specify/templates/plan-template.md (updated),
  .specify/templates/spec-template.md (updated),
  .specify/templates/tasks-template.md (updated)
- Follow-up TODOs: TODO(RATIFICATION_DATE): original adoption date not recorded.
-->
# Dabang.dev Constitution

## Core Principles

### I. Code Quality Is Non-Negotiable
Code MUST be clear, typed, linted, and aligned with existing conventions.
Public APIs require readable names, stable contracts, and documentation when behavior is not
obvious. Refactors MUST improve clarity when touching brittle code; do not ship dead code,
temporary debug paths, or TODOs without an owner and tracking issue.
Rationale: consistent quality reduces maintenance cost and speeds delivery.

### II. Testing Is Required Evidence
Every behavior change MUST be covered by tests. Bug fixes MUST add a test that fails before
the fix and passes after. Cross-boundary changes (API, DB, auth, UI flows) MUST include
integration coverage in addition to unit tests. No merge is allowed with failing or missing
tests for the modified behavior.
Rationale: tests are the primary proof that behavior is correct and stable.

### III. User Experience Consistency
UI changes MUST use shared components, tokens, and interaction patterns unless a new pattern
is explicitly reviewed. Copy, spacing, and state behavior MUST match existing flows. All UI
changes MUST meet accessibility expectations for keyboard, focus, and semantics.
Rationale: consistent UX builds trust and reduces user friction.

### IV. Performance Budgets Are Binding
Each feature MUST declare measurable performance budgets (latency, bundle size, memory, or
throughput as applicable) and verify them before merge. Regressions beyond the declared
budget require explicit approval and a mitigation plan.
Rationale: performance is a product feature and must be protected like functionality.

### V. Change Safety Before Speed
Shipping requires demonstrated safety: reviewed diffs, CI green, and documented risks.
Risky changes MUST include rollout or rollback considerations and monitoring notes.
Rationale: steady delivery beats fast but unstable releases.

## Testing & Quality Gates

- All PRs MUST pass lint, typecheck, and test suites relevant to changed code.
- Tests are REQUIRED for every user story unless the spec explicitly documents a waiver.
- At least one reviewer MUST confirm UX consistency when UI changes are involved.
- Any new public API MUST include docs or inline guidance for correct usage.

## UX & Performance Requirements

- UI must be responsive and accessible across supported breakpoints and input methods.
- New UI should reuse shared components and tokens; deviations require review and rationale.
- Feature specs MUST include performance budgets and a verification plan.
- Performance checks MUST run before merge when budgets are impacted.

## Governance

The constitution supersedes local conventions and feature preferences.
Amendments require a documented rationale, version bump, and migration notes when behavior
changes. Compliance MUST be verified during plan/spec review and again before merge.
Versioning follows semantic intent: MAJOR for breaking governance changes, MINOR for new
principles or sections, PATCH for clarifications.

**Version**: 1.0.0 | **Ratified**: TODO(RATIFICATION_DATE): original adoption date not recorded. | **Last Amended**: 2026-01-12
