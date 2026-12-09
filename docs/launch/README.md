# Dabang Local — 14-Day Cold-Start Execution Playbook

> **Positioning Rule**: Never lead with WebAssembly jargon. Lead with user value: **Files stay on your device · Zero uploads · Works offline · Free local workflows**.
> **Core Benchmark Hook**: **20 × 12MP photos processed into 2000×2000 Amazon JPEGs in 5.44 seconds**, avg ~220 KB, 0 EXIF metadata, **0 bytes uploaded**.

---

## 1. 14-Day Cold-Start Gate & Targets

| Metric                      | Day 7 Target                    | Day 14 Gate (Launch Review)                         |
| --------------------------- | ------------------------------- | --------------------------------------------------- |
| **Active Users (DAU/MAU)**  | 15+ weekly active users         | **30+ active users**                                |
| **Returning Users**         | 5+ week-1 returners             | **10+ week-2 returning users**                      |
| **Workflow Template Usage** | ≥15% of sessions run a template | **≥20% workflow template usage**                    |
| **User Feedback Items**     | 10+ items submitted             | **20+ feedback items** (via in-app Feedback button) |

---

## 2. Day-by-Day Execution Schedule (Day 1 – 14)

### Phase 1: Foundation & Warm Community Seed (Days 1–3)

- **Day 1: Internal Dogfooding & Asset Polish**
  - Team test run: Process 20 Amazon product images and 10 TikTok images via `https://app.dabang.dev/workflows`.
  - Verify PWA offline mode (`/sw.js`) and ensure zero network traffic on processing.
  - Review all screenshots and demo video clips.
- **Day 2: Friendly Developer Seed (V2EX / 即刻 / r/SideProject)**
  - Publish honest building log on V2EX and 即刻 (see `docs/launch/zh-channels.md`).
  - Publish "Show HN" draft review with technical team.
- **Day 3: E-commerce Community Soft Launch (r/FulfillmentByAmazon & WeChat Seller Groups)**
  - Share free 5-click Amazon/TikTok image formatting utility in 3 seller groups and r/FulfillmentByAmazon (see `docs/launch/en-channels.md` and `docs/launch/zh-channels.md`).
  - Monitor first wave of Cloudflare user feedback logs.

### Phase 2: Public Launch Blitz (Days 4–7)

- **Day 4: Hacker News (`Show HN`) & X Launch Thread**
  - Publish `Show HN` at 08:00 UTC (optimum peak developer hours). Post maker comment with technical proof points (single-pass decode/encode, Web Worker pipeline, zero upload proof).
  - Launch 5-post X thread featuring the `20 × 12MP in 5.4s, 0 bytes uploaded` benchmark.
- **Day 5: Product Hunt Launch**
  - Go live on Product Hunt at 00:01 PST.
  - Engage with first comments, highlighting privacy, zero account requirements, and offline PWA capability.
- **Day 6: Xiaohongshu Cross-Border Seller Blitz**
  - Publish 3 Xiaohongshu illustrated guides (跨境电商卖家、自媒体创作者、独立开发者实测, see `docs/launch/zh-channels.md`).
- **Day 7: First Week Review & Triage**
  - Run analytics report (`bun run analytics:report`).
  - Review Day 7 targets (15+ WAU, 10+ feedback items). Prioritize top 3 user feature requests.

### Phase 3: Iteration & Retention Loop (Days 8–14)

- **Day 8: Community Follow-Up & Feedback Response**
  - Reply to all HN, PH, and Reddit comments with bug fixes or requested template additions.
  - Highlight in-app Template Request button.
- **Day 9: Shopify & r/shopify Community Post**
  - Share Shopify image preparation workflow in r/shopify (see `docs/launch/en-channels.md`).
- **Day 10: Mid-Sprint Template Drop**
  - Ship any quick template adjustments requested by early users via the in-app feedback tool.
- **Day 11: Cross-Platform Retargeting**
  - Post reminder/update on X and即刻 highlighting user-requested templates and zero-upload security.
- **Day 12: Analytics & Returning User Check**
  - Check week-2 retention metrics and workflow template completion rates.
- **Day 13: Final Polish & Documentation Review**
  - Audit all landing page links, FAQ sections, and documentation in `docs/launch/`.
- **Day 14: 2-Week Launch Gate Review**
  - Assess final metrics against the 14-day gate (**30+ active users, 10+ week-2 returners, ≥20% template usage, 20+ feedback items**). Decide on next sprint scope.

---

## 3. Daily Check Routine

Run every morning at 09:00 (local time) during the 14-day launch window:

1. **Analytics Report Check**:
   ```bash
   bun run analytics:report
   ```
   _(Verify DAU, workflow run counts, and template conversion split)._
2. **Cloudflare & In-App Feedback Log Inspection**:
   - Inspect incoming feedback items submitted via the in-app `Feedback / Template Request` button (`user_feedback` table / KV logs).
   - Triage bug reports or new template requests into GitHub issues.
3. **Uptime & PWA Health Check**:
   - Spot-check `https://app.dabang.dev/workflows` in an incognito browser window.
   - Verify Service Worker caching and offline fallback.

---

## 4. Weekly Dogfooding Checklist

Every Friday afternoon, the team must execute this dogfooding checklist using real assets:

- [ ] **Amazon Test**: Process 20 raw 12MP product photos through `Amazon Main Image` workflow at `https://app.dabang.dev/workflows/amazon-main`. Verify output dimensions (`2000×2000`), white background (`#FFFFFF`), EXIF removal, and execution time (< 10 seconds).
- [ ] **TikTok / Xiaohongshu Test**: Crop and resize 5 photos for TikTok Shop (`1200×1200`) and Xiaohongshu (`1080×1440`). Verify file size limits and zero metadata leakage.
- [ ] **Privacy Inspection**: Open browser DevTools Network panel while running a batch. Confirm **0 bytes uploaded** to any server.
- [ ] **Feedback Loop**: Submit 1 test feedback item through the in-app widget to verify database/KV routing.
