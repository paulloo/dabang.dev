# Data Model: Landing Page Admin Console

The admin console uses the existing landing page schema in `db/schema/landing.ts`.
No new tables are required for the initial admin CRUD scope.

## Entity: CompanyProfile

- **id**: string (primary key)
- **name**: string
- **mission**: string
- **vision**: string
- **stage**: string
- **founder_bio**: string
- **created_at**: datetime
- **updated_at**: datetime

Notes: Singleton record for landing hero and narrative.

## Entity: FocusArea

- **id**: string (primary key)
- **title**: string
- **summary**: string
- **status**: string (active, paused, concept)
- **sort_order**: integer
- **created_at**: datetime
- **updated_at**: datetime

Notes: Ordered list; status controls visibility on landing.

## Entity: Project

- **id**: string (primary key)
- **name**: string
- **summary**: string
- **status**: string (active, paused, concept)
- **platforms**: string[]
- **created_at**: datetime
- **updated_at**: datetime

Notes: Projects are listed on landing and can be retired by status.

## Entity: ProjectMetric

- **id**: string (primary key)
- **project_id**: string (foreign key -> Project.id)
- **metric_key**: string
- **metric_label**: string
- **value**: number
- **unit**: string
- **period_start**: date
- **period_end**: date
- **source**: string (manual, api)
- **created_at**: datetime
- **updated_at**: datetime

Notes: Metrics are displayed per project, ordered by period_end descending.

## Entity: SocialChannel

- **id**: string (primary key)
- **platform**: string
- **handle**: string
- **url**: string
- **status**: string (active, planned)
- **sort_order**: integer
- **created_at**: datetime
- **updated_at**: datetime

Notes: Ordered list; status controls visibility on landing.

## Entity: Subscription

- **id**: string (primary key)
- **email**: string
- **status**: string (active)
- **source**: string (landing-page)
- **created_at**: datetime

Notes: Admin console is read-only for subscriptions by default.

## Relationships

- CompanyProfile is a singleton row referenced by landing page queries.
- FocusArea is ordered by sort_order and filtered by status.
- Project has many ProjectMetric records.
- SocialChannel is ordered by sort_order and filtered by status.
- Subscription is standalone.

## Validation Rules

- Email must be valid format and unique for active subscriptions.
- ProjectMetric period_start must be <= period_end.
- Status fields limited to known enums.
- Public landing page should never expose admin-only data.
