# Data Model: Company Website Landing Page

## Entity: CompanyProfile

- **id**: string (primary key)
- **name**: string
- **mission**: string
- **vision**: string
- **stage**: string (e.g., "exploration", "active", "seeking partners")
- **founder_bio**: string
- **created_at**: datetime
- **updated_at**: datetime

## Entity: FocusArea

- **id**: string (primary key)
- **title**: string
- **summary**: string
- **status**: string (active, paused, concept)
- **sort_order**: integer
- **created_at**: datetime
- **updated_at**: datetime

## Entity: Project

- **id**: string (primary key)
- **name**: string
- **summary**: string
- **status**: string (active, paused, concept)
- **platforms**: string[] (web, mobile, mini-program, ecommerce, etc.)
- **created_at**: datetime
- **updated_at**: datetime

## Entity: ProjectMetric

- **id**: string (primary key)
- **project_id**: string (foreign key -> Project.id)
- **metric_key**: string (e.g., revenue, users, dau, subscribers)
- **metric_label**: string (display label)
- **value**: number
- **unit**: string (currency, count, percent)
- **period_start**: date
- **period_end**: date
- **source**: string (manual, sdk, api)
- **created_at**: datetime
- **updated_at**: datetime

## Entity: SocialChannel

- **id**: string (primary key)
- **platform**: string (youtube, douyin, bilibili, tiktok, etc.)
- **handle**: string
- **url**: string
- **status**: string (active, planned)
- **sort_order**: integer
- **created_at**: datetime
- **updated_at**: datetime

## Entity: Subscription

- **id**: string (primary key)
- **email**: string
- **status**: string (active)
- **source**: string (landing-page)
- **created_at**: datetime

## Relationships

- CompanyProfile is a singleton referenced by landing page queries.
- FocusArea is a simple list ordered by sort_order.
- Project has many ProjectMetric records.
- SocialChannel is a simple list ordered by platform or priority.
- Subscription is standalone; no external relationships.
- Contact Inquiry is not stored in the current schema; inquiries are handled by direct contact channels.

## Validation Rules

- Email must be valid format and unique for active subscriptions.
- ProjectMetric period_start must be <= period_end.
- Status fields limited to known enums.
- Public landing page should never expose admin-only fields or tokens.
- CompanyProfile is a singleton row (most recently updated record).
