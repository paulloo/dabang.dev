# 018 Workflows & Templates — Browser Verification Report

**Feature**: `018-workflows-templates`
**Date**: 2026-12-09
**Scope**: Track 2A — NFR-004 root bundle fix (`@repo/segment-core/config`) + real Chromium production-build E2E verification (`T029` Chromium slice)

---

## 1. Environment

| Item | Value |
|---|---|
| Browser | `Google Chrome for Testing 158.0.8127.18` (Playwright `chromium-1254`, headless via native WebSocket CDP) |
| Host OS | `Linux 5.15.167.4-microsoft-standard-WSL2 x86_64` (28 CPU threads, 15 GiB RAM) |
| Served App | `bun --cwd apps/studio preview --port 4173 --strictPort` (`http://localhost:4173`, production `dist/`) |
| Runner Script | `/home/wslpaul/.orca/agy-sessions/af564e9f15d5e46aed4d71ed5e089497/brain/da0d3220-63bd-4181-8c30-db691f3985f1/scratch/verify_018_chromium.ts` |
| Profile Isolation | Fresh `--user-data-dir` per run (`scratch/chrome-profile`), empty Cache Storage at start |

---

## 2. NFR-004 Root Bundle Optimization (`onnxruntime-web` Leak Fix)

### Root Cause
`apps/studio/lib/model-registry.ts` imports `ISNET_ASSET` from `@repo/plugin-background-remover/config`, and `apps/studio/lib/workflows/use-workflow-model.ts` imported `ISNET_ASSET` from `@repo/segment-core`. Both resolved through `packages/segment-core/index.ts`, which also exports `createSegmentSession` and `cutout`, hoisting `onnxruntime-web` into Studio's root entry chunk.

### Fix Applied
- Added pure subpath export `"./config": "./config.ts"` to `packages/segment-core/package.json` and created `packages/segment-core/config.ts` re-exporting only `ISNET_ASSET` and `PREPROCESS_CONFIG` from `./src/config` (zero `onnxruntime-web` imports).
- Updated `plugins/background-remover/src/config.ts` and `apps/studio/lib/workflows/use-workflow-model.ts` to import from `@repo/segment-core/config`.

### Before / After Build Comparison (`bun run studio:build`)

| Metric | Before | After | Delta |
|---|---|---|---|
| Root entry chunk (`dist/index.html` `<script>`) | `index-D7kajUZF.js` (`508,445` bytes / `496.53 KiB`) | `index-B5zax4c3.js` (`395,261` bytes / `395.26 kB`, gzip `126.11 kB`) | **-113,184 bytes (-22.3%)** |
| `InferenceSession` / `onnxruntime` in `dist/_studio/assets/index-*.js` | Present (2 line matches in `index-D7kajUZF.js`) | **0 matches across all `index-*.js` chunks** | **Clean** |
| `/background-remover` lazy route chunk | `background-remover-s-_Yguw_.js` (`13.58 kB`) | `background-remover-BEmHcRyW.js` (`125.38 kB`) | Moved ORT wrapper out of root chunk into lazy route |
| Workflow worker lazy segmenter chunk | — | `dist/assets/workflow.worker-CJjcWCVD.js` (`76K`) dynamically imports `dist/assets/index-BB0cOdSF.js` (`122K`) only when `image.remove-background` runs | Loaded on-demand only |

`cd packages/segment-core && npx tsc -b`, `bun run studio:typecheck`, `bun run studio:build` (288 assets, `check-dist-assets.ts`), and `eslint` on modified files all passed with exit code `0`.

---

## 3. Real Chromium E2E Test Matrix

### Fixtures Generated (`scratch/fixtures/`)
- `product-01.jpg` … `product-20.jpg`: 20 unique colorful 12 MP (`4000×3000`, 4:3) JPEGs rendered on Chromium `OffscreenCanvas` with non-white studio gradient backgrounds, each injected with a real EXIF `APP1` (`0xFF 0xE1 ... Exif\0\0`, TIFF IFD0 `Make="Dabang"`, `Orientation=1`) header.
- `tiny-300x300.png`: `300×300` PNG to test `upscale: false`.
- `broken.jpg`: corrupted ASCII bytes to test `decode_failed` isolation and retry.
- `youtube-noisy.png`: `1280×720` full-frame PRNG RGB noise PNG to test YouTube `1280×720` `maxBytes <= 2 MB`.

### Results

| Check | Route / Target | Result | Measured Details & Assertions |
|---|---|---|---|
| **US6 — Homepage Entry Points** | `/` | **PASS** | Workflows card (`.studio-scaffold-live`) has no "Coming soon" badge and links to `/workflows`; Templates card header has no "Coming soon" badge and links all 5 chips to `/workflows/<id>`; PDF knowledge base item (`aria-disabled="true"`) shows `"Coming soon"` with no `<a>`/`<button>`; AI Chat (`/ai-chat`) sits under `"Labs (Experimental)"` at bottom of tools; 0 ORT/ONNX requests on `/`. |
| **FR-018 — Template Catalog** | `/workflows` | **PASS** | All 5 templates rendered and clickable (`a.wf-card-open`); PDF knowledge base card has `aria-disabled="true"`, `"Coming soon"`, and no link/button. |
| **FR-019 — Unknown Route** | `/workflows/does-not-exist` | **PASS** | Renders `"Template not found"` and `"Back to templates"` link to `/workflows`. |
| **US1 + NFR-001 + NFR-003 — Amazon 20 × 12 MP Batch** | `/workflows/amazon-main` | **PASS** | Completed all 20 items in **5,437 ms (5.44 s)** (target `< 60 s`). Output sizes: **avg 219.8 KB** (`min 207.8 KB`, `max 232.1 KB`). All 20 blobs verified via `fetch(blob:...)` + `createImageBitmap` + `OffscreenCanvas`: `2000×2000`, JPEG magic `FF D8 FF`, **zero `Exif\0\0` and zero `0xFFE1` APP1 marker**, all 4 corner pixels `[255, 255, 255]` (`#FFFFFF`). Network log during run recorded only `http://localhost:4173/assets/workflow.worker-CJjcWCVD.js` (lazy worker script load); **0** external requests, **0** `/api/*` or `/e` calls, **0** `.onnx` / `ort-wasm*` downloads. |
| **FR-016 `upscale: false`** | `/workflows/amazon-main` (`tiny-300x300.png`) | **PASS** | Output `353×353 · 8.5 KB` (`300×300` source padded with 7.5% white margin by `image.fit`, not upscaled to `2000×2000`) with note `"Source smaller than recommended — kept original size"`. |
| **US2 — Background Toggle Refusal** | `/workflows/amazon-main` | **PASS (Refusal Path)** | With empty Cache Storage, toggling `#wf-bg-toggle` ON displayed `.wf-model-consent` (`"Needs a one-time 176 MB model download to this device's browser cache."` + `"Download & enable"`), disabled `"Start"`, and issued **0** model network requests. Switching `#wf-bg-toggle` back OFF (the UI's consent-decline control; there is no separate Decline button inside `.wf-model-consent`) dismissed consent, turned the switch OFF, re-enabled `"Start"`, and completed a subsequent run cleanly. |
| **US3 — Corrupted File Isolation & Retry** | `/workflows/amazon-main` | **PASS** | Uploaded `product-01.jpg` + `broken.jpg`: `product-01.jpg` finished `Done` (`2000×2000`), `broken.jpg` failed with `"Couldn't decode this image. Try JPEG, PNG, or WebP."` and rendered `"Retry"`. Clicking `"Retry"` re-executed `broken.jpg` cleanly without disrupting the completed item. |
| **US4 — Mid-Batch Cancel** | `/workflows/amazon-main` | **PASS** | Started 20-item batch and clicked `"Cancel"` mid-run: **2** completed items remained `Done` with active individual `"Download"` buttons and enabled `"Download all"`, **18** items stayed `Pending`, **0** remained `Running`, and restarting completed additional items cleanly. |
| **US5 — YouTube Thumbnail** | `/workflows/youtube-thumbnail` | **PASS** | Background toggle absent; `youtube-noisy.png` produced `1280×720` JPEG (`760,057` bytes / `742.2 KB <= 2,000,000` bytes, zero EXIF). *(Note: Chromium's Skia/`libjpeg-turbo` encoder at `1280×720` `q=0.9` compressed full-frame random RGB noise to `760,057` bytes, so `maxBytes` succeeded on the first `q=0.9` pass; quality step-down `0.90 → 0.50` and `size_limit_unreachable` are covered by `packages/workflow-core` unit tests.)* |
| **Other Built-In Templates** | `tiktok-shop`, `shopify-product`, `xiaohongshu-note` | **PASS** | `tiktok-shop`: `1200×1200` JPEG (`106,531` B, zero EXIF, toggle present); `shopify-product`: `2048×2048` JPEG (`183,286` B, zero EXIF, toggle present); `xiaohongshu-note`: `1080×1440` JPEG (`93,917` B, zero EXIF, toggle absent). |
| **PWA Offline (`/sw.js`)** | `/workflows` offline reload | **PASS** | `navigator.serviceWorker.ready` confirmed `/sw.js` `activated` and `controlled: true` (`18` cached URLs in `dabang-local-sw-v1`). With CDP `Network.emulateNetworkConditions({ offline: true, ... })`, reloading `/workflows` rendered all 5 template cards and the disabled PDF card cleanly. |
| **Console / Page Errors** | Entire run | **PASS** | `consoleErrors: []`, `pageErrors: []`. |

*Note on FR-019 Pro "Duplicate & edit" panel*: In the local `studio:build` without Pro billing environment keys configured, `EntitlementBridge` sets `upgradeHref: null`, so `.wf-duplicate-link` is intentionally not rendered (`present: false`), matching `WorkflowRunPage.test.tsx`.

---

## 4. Recommendations for Open Questions (T002)

1. **OQ-001 (`image.resize` quality — `OffscreenCanvas` vs step-down vs Rust/Wasm)**
   - **Observed (Chromium 158)**: `OffscreenCanvas` with `imageSmoothingQuality: "high"` processed 20 × 12 MP images cleanly in `5.44 s` with zero errors and sharp outputs across `2000×2000`, `1200×1200`, `1080×1440`, and `1280×720`.
   - **Recommendation**: Retain the current `OffscreenCanvas` `imageSmoothingQuality: "high"` implementation as the baseline, gated on confirming aliasing/support in **Firefox and Safari** manual testing before finalizing `T002`.

2. **OQ-002 (Amazon `longSide`: `2000` vs `1600`)**
   - **Observed (20 × 12 MP outputs at `2000×2000`, JPEG `q=0.9`)**: Average size **219.8 KB** (`207.8–232.1 KB`) and **5.44 s** total batch runtime. Even denser photographic textures remain well under platform limits while enabling Amazon zoom (`>= 1000 px`, `2000+` recommended).
   - **Recommendation**: **Keep `longSide: 2000`**.

3. **OQ-003 (`contain` `marginPct` when "Remove background" is enabled)**
   - **Observed / Rationale**: `image.remove-background` produces an alpha-masked image without tight bounding-box cropping, so original subject framing relative to canvas edges is preserved; meanwhile `amazon-main` (`marginPct: 7.5`, ~85% fill) and `tiktok-shop`/`shopify-product` (`marginPct: 5`) satisfy platform framing rules out of the box.
   - **Recommendation**: **Keep template default `marginPct` unchanged** when background removal is toggled ON; revisit only if manual testing with real live-cutout product photos shows excessive empty margins.

---

## 5. Remaining Manual / Cross-Browser Checks (Not Covered by Headless Chromium)

The following items from `T029` / `T022` / `T030` remain **pending** and were **not** executed in this automated WSL2 headless Chromium run:

- **Firefox (desktop)**: Manual verification of US1–US6, `OffscreenCanvas` `imageSmoothingQuality: "high"` visual quality (OQ-001), Worker execution, and offline Service Worker behavior.
- **Safari (macOS / iOS)**: Manual verification of US1–US6, `OffscreenCanvas` in module Workers (OQ-001), WebP/JPEG encoding, and Cache Storage behavior.
- **Live 176 MB ISNet Model Download & Inference**: Headless Chromium verified the uncached 176 MB consent prompt, zero unconsented network requests, and toggle-off refusal flow. An online end-to-end download from HuggingFace (`hf-mirror` fallback), Cache Storage hit on reload, and live ORT inference pass with subject cutout were **not** run here (covered by unit/component tests in `use-workflow-model.test.tsx`, `workflow-handler.test.ts`, `packages/segment-core`, and `plugins/background-remover`).
- **FR-016 Seller Help Official Documentation Review (`T022`)** and **Spec Closure (`T002`, `T030`)**: Outside Track 2A scope.
