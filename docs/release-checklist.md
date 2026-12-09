# Release Checklist & Operational Runbook

This operational release checklist covers pre-deployment validation, exact deployment order, production environment configuration notes, smoke test URLs, and the 2-week validation gate for deploying `dabang.dev` applications (`apps/studio`, `apps/web`, `apps/api`) to Cloudflare Workers.

---

## 1. Pre-Deploy Verification Commands

Run all verification checks in the repository root before initiating any deployments:

```bash
# Type checking across workspace packages
bun run typecheck

# Unit and integration test suite
bun run test

# Build individual applications and static assets
bun run studio:build
bun run web:build
bun run api:build

# Dry-run deployments using Wrangler
bun --cwd apps/studio wrangler deploy --dry-run
bun --cwd apps/web wrangler deploy --dry-run
bun --cwd apps/api wrangler deploy --dry-run
```

### Dry-Run Baseline (Verified 2026-12-09, Wrangler `4.80.0`)

| App / Worker                        | Command                                           | Assets                                                                                         | Worker Upload Size (Raw / Gzip) | Status        |
| ----------------------------------- | ------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------- | ------------- |
| `dabang-dev-studio` (`apps/studio`) | `bun --cwd apps/studio wrangler deploy --dry-run` | `296` files (`apps/studio/dist`, root entry `index-B5zax4c3.js` `395,261` B / `0` ORT matches) | `618.90 KiB` / `100.47 KiB`     | PASS (exit 0) |
| `dabang-dev-web` (`apps/web`)       | `bun --cwd apps/web wrangler deploy --dry-run`    | `36` files (`apps/web/dist`)                                                                   | `70.10 KiB` / `17.54 KiB`       | PASS (exit 0) |
| `dabang-dev-api` (`apps/api`)       | `bun --cwd apps/api wrangler deploy --dry-run`    | — (Worker only)                                                                                | `5352.66 KiB` / `910.79 KiB`    | PASS (exit 0) |

> Note: `apps/web` and `apps/api` define multiple environments (`dev`, `staging`, `preview`); pass `--env=""` if you want to silence Wrangler's multi-environment warning when targeting top-level production.

---

## 2. Cloudflare Workers Deploy Order & Exact Commands

Deploy Workers in dependency order (API first, then Studio/App, then Edge Web Router last):

1. **API Worker (`dabang-dev-api`)**:

   ```bash
   bun api:deploy
   # or: bun wrangler deploy --config apps/api/wrangler.jsonc
   ```

2. **Studio Worker (`dabang-dev-studio` / `app.dabang.dev`)**:

   ```bash
   bun studio:deploy
   # or: bun wrangler deploy --config apps/studio/wrangler.jsonc
   ```

3. **Web Edge Router Worker (`dabang-dev-web` / `dabang.dev`)**:
   ```bash
   bun web:deploy
   # or: bun wrangler deploy --config apps/web/wrangler.jsonc
   ```

---

## 3. Specific Production Notes

- **`dabang-dev-studio`**:
  - Bound to Cloudflare Analytics Engine dataset `dabang_studio_events` (per `010-analytics`).
  - `CREEM_PRO_PRODUCT_ID` is intentionally left empty (`""`) in `apps/studio/wrangler.jsonc` until post-validation monetization activation.
- **`dabang-dev-api`**:
  - The `ShopMessageScheduler` Durable Object has been extracted to `../dabang-shop-assistant`.
  - **Important**: If deployment rejects due to missing DO classes, verify Cloudflare `deleted_classes` migration tags are set in `apps/api/wrangler.jsonc`.
- **`dabang-dev-web`**:
  - Deprecated legacy routes (`shop-assistant` and `yinrui`) have been completely removed.

---

## 4. Post-Deploy Smoke Test URLs

After deployment, verify all critical endpoints and routes:

- [ ] `https://dabang.dev` — Marketing landing page (HTTP 200)
- [ ] `https://app.dabang.dev` — Studio SPA root (HTTP 200)
- [ ] `https://app.dabang.dev/workflows` — Workflows & Templates list (HTTP 200)
- [ ] `https://app.dabang.dev/workflows/amazon-main` — Amazon main image workflow template runner (HTTP 200)
- [ ] Offline reload verification: Check that cached assets load correctly when offline.
- [ ] Analytics telemetry endpoint: `/e` returns HTTP 200/204 on valid telemetry payload.

---

## 5. Two-Week Validation Gate (Transition to 019)

Before unlocking feature branch `019` (Custom Workflow Editor, Pro), the deployment must meet the following criteria over a 2-week observation window:

1. **Active Users**: ≥ 30 unique users.
2. **Week-2 Retention**: ≥ 10 returning users.
3. **Template Usage**: ≥ 20% workflow template execution rate among active sessions.
