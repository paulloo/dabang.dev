# Quickstart: Landing Page Admin Console

## Prerequisites

- Bun 1.3+
- PostgreSQL connection (same as landing schema)
- Admin account with owner/admin role
- Organization selected as active in the app console

## Environment

Set the following in your `.env.local` or runtime environment:

- `DATABASE_URL`
- `VITE_API_URL` (optional, defaults to `/api` in the app)
- `SUPER_ADMIN_EMAILS` (comma-separated list of super admin emails)

## Start Dev Servers

From repo root:

```bash
bun run dev
```

This starts:

- `apps/api` for admin + public landing endpoints
- `apps/app` for the admin console
- `apps/web` for the landing page

## Admin API Example

```bash
curl -X PUT "http://localhost:3000/admin/company-profile" \
  --cookie "better-auth.session=YOUR_SESSION_COOKIE" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Dabang.dev",
    "mission": "Build practical tools and products with AI-first workflows.",
    "vision": "Grow a one-person company into a trusted maker brand and community.",
    "stage": "exploration",
    "founderBio": "Solo builder focused on useful software and AI leverage."
  }'
```

## Admin UI Notes

- The admin console lives in `apps/app` and uses shared components from `packages/ui`.
- Landing page reads data from `/public/landing`; refresh the landing page to see changes.
- If ws-protocol integration is enabled, ensure the feature flag is set before testing.
