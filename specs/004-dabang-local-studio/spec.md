# Feature Specification: Dabang Local Studio (Plugin Platform Slice)

**Feature Branch**: `004-dabang-local-studio`
**Created**: 2026-07-22
**Status**: Shipped
**Input**: User description: "根据 Dabang.dev 产品战略与执行规划.md，对当前项目做优化调整，并将 dabang-local-image 和 dabang-local-ai 两个外部原型整合进项目里，让项目更符合文档设定的能力；架构和实现都要规范化、系统化、自动化。"

## Background

`Dabang.dev 产品战略与执行规划.md` defines a long-term product line — "Dabang Local": a local-first, browser-only, plugin-composable file workspace, distinct from the current `dabang.dev` repo, which is a generic full-stack SaaS starter kit (Hono + tRPC + Cloudflare Workers + Drizzle + Better Auth). The strategy doc itself recommends starting a fresh monorepo for this and not building on top of throwaway prototype output directories.

Decision (confirmed with user): keep this repo's existing `apps/web` / `apps/app` / `apps/api` / `apps/email` untouched, and add the Dabang Local platform as a new, coexisting product line inside this monorepo — a new app plus a minimal plugin architecture — rather than forking a separate repository. Both existing external prototypes (`dabang-local-image`, `dabang-local-ai`) are ported in as plugins, with `image-optimize` receiving the deeper integration (full plugin protocol) per the strategy doc's "one primary goal at a time" principle, and `ai-chat` ported with the same manifest contract but flagged as an experimental/Labs-tier capability in the UI.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Resize and convert product images locally (Priority: P1)

A creator or e-commerce seller opens Dabang Local Studio, drops one or more JPG/PNG/BMP/WebP images, sets a target width and WebP quality, and gets back optimized WebP files (individually or as a ZIP) — entirely in the browser, with no upload.

**Why this priority**: This is the concrete, already-working capability (ported from `dabang-local-image`) that proves the plugin architecture end-to-end and delivers the strategy doc's Phase 0/1 scope (Image Optimize + Image Batch combined).

**Independent Test**: Load `apps/studio`, open the Image Optimize plugin, process a batch of sample images, and confirm each downloads correctly with the reported size/time stats — with dev tools network tab showing no file bytes leaving the browser.

**Acceptance Scenarios**:

1. **Given** the studio home screen, **When** the user selects the Image Optimize plugin, **Then** the plugin loads its manifest, spins up its Web Worker, and shows a ready-to-use drop zone.
2. **Given** a queued batch of 5 images, **When** processing completes, **Then** each item shows original/result size, dimensions, savings %, and processing time, and a failed item can be retried individually without blocking the rest of the queue.
3. **Given** a completed batch, **When** the user clicks "download all", **Then** a ZIP is generated and downloaded client-side.

---

### User Story 2 - Chat with a local LLM (Priority: P2)

A privacy-conscious user opens the AI Chat plugin, is shown a WebGPU/device capability check, explicitly opts in to download a model, and then has a streaming multi-turn Chinese conversation that never sends messages to a server.

**Why this priority**: Ported from `dabang-local-ai` at the user's explicit request, but the strategy doc places AI after tooling stabilizes — so this ships as a second, clearly-labeled plugin, not the platform's primary surface.

**Independent Test**: Open the AI Chat plugin on a WebGPU-capable browser, load the default model, and complete a multi-turn conversation with visible token streaming and the ability to stop generation and clear history.

**Acceptance Scenarios**:

1. **Given** a browser without WebGPU, **When** the plugin loads, **Then** it shows an actionable, non-crashing error state instead of a blank chat.
2. **Given** a supported browser, **When** the user clicks "load model", **Then** download/cache/init/GPU-compile progress is shown before the input unlocks.
3. **Given** an active generation, **When** the user clicks "stop", **Then** streaming halts immediately and the partial response is preserved in history.

---

### User Story 3 - Discover plugins from one home screen (Priority: P3)

A first-time visitor to `app.dabang.dev` sees a small set of plugin cards (not a cluttered tool-directory page), each showing what it does and whether it needs network access, and can launch any of them without an account.

**Why this priority**: This is the minimal "workspace" framing the strategy doc insists on (not a SEO tool-directory site) — it's the shell that makes the plugin manifests meaningful to a human, but it's the thinnest possible version (no workflow chaining, no AI orchestration).

**Independent Test**: Load `apps/studio` root route with zero plugins configured beyond the two shipped ones and confirm both appear as cards sourced from their manifests (name/description/permissions), with no login prompt anywhere in the flow.

**Acceptance Scenarios**:

1. **Given** the studio home route, **When** it renders, **Then** it lists exactly the plugins present in the static plugin registry, driven by each plugin's manifest data (not hardcoded copy).
2. **Given** a plugin declares `network: true` in any form, **When** its card renders, **Then** the studio surfaces that fact to the user before they open it.

---

### Edge Cases

- A plugin's Web Worker fails to instantiate (e.g., wasm fetch 404, unsupported browser) — studio must show a scoped error without crashing the shell or other plugins.
- User navigates away mid-batch-processing — in-flight worker tasks are abandoned cleanly (no orphaned workers, no memory leak across route changes).
- Image file has a spoofed extension (e.g., `.jpg` that's actually a BMP) — the Rust core validates by magic bytes, not extension, and rejects unsupported real formats with a clear message.
- AI Chat: GPU runs out of memory mid-generation — surfaced as an actionable error, not a silent hang.
- Two plugins declare conflicting manifest `id`s — the plugin registry must fail loudly at build/dev time, not silently pick one.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST add a new workspace app `apps/studio` (Vite + React 19 + TypeScript SPA, no server-side rendering, no authentication) as the host shell for Dabang Local plugins.
- **FR-002**: The system MUST add a new shared package `packages/plugin-sdk` defining: a Zod-validated plugin manifest schema (id, name, version, description, entry, optional wasm, permissions, network, inputs, outputs, capabilities), a typed Worker message protocol, and a `usePluginWorker()` React hook for host consumption.
- **FR-003**: The system MUST add a new workspace root `plugins/` containing `plugins/image-optimize` and `plugins/ai-chat`, each with its own `manifest.json` conforming to the plugin-sdk schema.
- **FR-004**: `plugins/image-optimize` MUST port `dabang-local-image`'s functionality (resize + WebP encode via Rust/Wasm, batch queue, per-item retry, ZIP export) and MUST run its Wasm module inside a Web Worker, never on the main thread.
- **FR-005**: Because no Rust/`wasm-pack` toolchain is available in this environment, the system MUST vendor the prebuilt `wasm-bindgen` output (`.wasm`/`.js`/`.d.ts`) for `image-optimize` as-is, and MUST also carry the Rust source (`wasm-image/`) alongside it with documented manual rebuild steps — normal `bun dev`/`bun build` MUST NOT depend on a local Rust toolchain being present.
- **FR-006**: `plugins/ai-chat` MUST port `dabang-local-ai`'s functionality (WebGPU detection, opt-in model download, browser cache detection, streaming chat via WebLLM in a Web Worker, stop/clear/error states) with no server-side inference path.
- **FR-007**: `apps/studio` MUST render a home screen listing all registered plugins as cards sourced from each plugin's manifest (name, description, network/permission flags), with no hardcoded duplicate copy.
- **FR-008**: The system MUST NOT implement cross-plugin workflow chaining, scenario templates (e.g., TikTok/Amazon product image presets), a plugin marketplace/Hub, user accounts, or payments in this slice — these remain explicitly out of scope per the strategy doc's phasing.
- **FR-009**: The system MUST NOT implement an Image Privacy (EXIF viewing/clearing) plugin in this slice, since it does not exist in the ported source project; this MUST be recorded as a documented roadmap gap, not silently omitted.
- **FR-010**: `apps/studio` MUST deploy via Cloudflare Workers static assets using the same `wrangler.jsonc` pattern as `apps/app` (SPA fallback via `not_found_handling`) at `app.dabang.dev`. The admin SPA remains available at `dabang.dev/admin` through the web Worker's service binding.
- **FR-011**: The root `package.json` MUST add `plugins/*` to `workspaces` and add `studio:dev` / `studio:build` / `studio:test` / `studio:deploy` scripts following the existing `app:*` / `web:*` naming convention.
- **FR-012**: The system MUST record this decision as an ADR at `docs/adr/002-dabang-local-studio-platform.md`, covering: why this lives inside the current repo, why the wasm artifact is vendored prebuilt instead of built in CI, and the explicit list of deferred capabilities.

### UX Consistency Requirements

- **UX-001**: `apps/studio` UI MUST reuse `packages/ui` (shadcn/ui) components and Tailwind v4 tokens already established in `apps/app`/`apps/web`, rather than introducing a parallel design system.
- **UX-002**: Every plugin card and plugin page MUST disclose, in plain language, whether it needs network access and whether files ever leave the device — matching the strategy doc's "Trust Before Growth" principle.
- **UX-003**: Plugin UIs MUST meet basic accessibility expectations (keyboard operable drop zones/buttons, visible focus states, semantic labeling for progress/error states).

### Performance Requirements

- **PERF-001**: Image Optimize MUST process a 10-image batch (≤5 MB each) without blocking the main thread for more than one animation frame at a time (all heavy work in the Worker).
- **PERF-002**: `apps/studio`'s initial route MUST NOT eagerly load any plugin's Wasm or model weights before the user opens that plugin (route-level code splitting).
- **PERF-003**: AI Chat model download/init progress MUST be visibly reported at each stage (download, cache hit, Wasm init, GPU compile) so a multi-second load never looks hung.

### Key Entities

- **Plugin Manifest**: Declarative description of a plugin's identity, I/O contract, permissions, and capabilities (id, name, version, entry, wasm?, permissions[], network, inputs[], outputs[], capabilities[]). Source of truth for both the studio's plugin registry UI and the runtime loader.
- **Plugin Registry**: The static list of installed plugins (`image-optimize`, `ai-chat`) that `apps/studio` reads at build/dev time to render the home screen and resolve routes; MUST fail fast on duplicate manifest ids.
- **Batch Job (image-optimize)**: A queued, per-file processing unit with state (`queued → processing → done|error`), size/timing metrics, and independent retry.
- **Chat Session (ai-chat)**: In-memory (not persisted) multi-turn conversation state plus engine lifecycle state (`checking → ready → loading → loaded|error`).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A user can go from opening `apps/studio` to downloading a processed image in under 60 seconds on a first visit (matches the strategy doc's activation metric).
- **SC-002**: `bun install && bun studio:dev && bun studio:build && bun studio:test` all succeed with zero Rust toolchain installed on the machine.
- **SC-003**: 100% of file bytes for Image Optimize stay client-side — verified by inspecting network requests during a processing run (no multipart/binary upload to any origin).
- **SC-004**: Both plugins' manifests validate against the `plugin-sdk` schema in CI (typecheck + a unit test), and a duplicate/malformed manifest fails the registry build with a clear error.
