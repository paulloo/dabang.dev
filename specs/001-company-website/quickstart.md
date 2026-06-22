# Quickstart: Company Website Landing Page

## Prerequisites

- Bun 1.3+
- PostgreSQL database (Neon or local)

## Environment Variables

Set the following (examples):

```bash
DATABASE_URL=postgresql://user:pass@host:5432/db
ADMIN_TOKEN=replace-with-strong-token
PUBLIC_SITE_URL=http://localhost:4321
PUBLIC_API_URL=http://localhost:8787
```

## Local Development

```bash
# Install dependencies
bun install

# Run database migrations
bun --filter @repo/db migrate

# Start API and web apps
bun --filter @repo/api dev
bun --filter @repo/web dev
```

## Smoke Checks

```bash
# Fetch landing page data
curl http://localhost:8787/public/landing

# Submit an email subscription
curl -X POST http://localhost:8787/public/subscriptions \
  -H "Content-Type: application/json" \
  -d '{"email":"test@example.com"}'
```

## Accessibility Notes

- Verify color contrast for body text and CTA buttons on the landing page.
- Confirm keyboard focus states are visible on navigation and subscription form.
- Validate semantic headings and section landmarks in `apps/web/pages/index.astro`.

## Admin Data Updates

```bash
# Update company profile (singleton)
curl -X POST http://localhost:8787/admin/company-profile \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Dabang.dev","mission":"Build calm automation","vision":"One-person company at scale","stage":"exploration","founderBio":"Solo founder building AI tools"}'

# Upsert focus areas (ordered)
curl -X POST http://localhost:8787/admin/focus-areas \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"focusAreas":[{"title":"AI tooling","summary":"Automation experiments","status":"active","sortOrder":0},{"title":"Ecommerce","summary":"Exploring retail ops","status":"concept","sortOrder":1}]}'

# Upsert a project
curl -X POST http://localhost:8787/admin/projects \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"Example Tool","summary":"AI utility","status":"active","platforms":["web"]}'

# Publish metrics
curl -X POST http://localhost:8787/admin/metrics \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"projectId":"PROJECT_ID","metrics":[{"metricKey":"revenue","metricLabel":"Revenue","value":1234,"unit":"USD","periodStart":"2026-01-01","periodEnd":"2026-01-31"}]}'

# Upsert social channels (ordered)
curl -X POST http://localhost:8787/admin/social-channels \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"socialChannels":[{"platform":"youtube","handle":"@dabang","url":"https://youtube.com/@dabang","status":"planned","sortOrder":0}]}'
```
