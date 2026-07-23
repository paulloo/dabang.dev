# ADR-002 Dabang Local Studio As A Coexisting Product Line

**Status:** Accepted
**Date:** 2026-07-22
**Tags:** architecture, monorepo, plugins, wasm

## Problem

`Dabang.dev 产品战略与执行规划.md` describes a local-first, plugin-composable
file workspace ("Dabang Local") with a different audience, tech stack, and
trust model than this repo's existing SaaS starter kit (Hono + tRPC +
Cloudflare Workers + Drizzle + Better Auth). The strategy doc itself
recommends starting a fresh monorepo rather than building on top of the
throwaway prototype output directories the two existing prototypes
(`dabang-local-image`, `dabang-local-ai`) live in.

## Decision

Add Dabang Local as a new, coexisting product line inside this monorepo
rather than forking a separate repository: `apps/studio` (a public, no-auth
Vite/React SPA), `packages/plugin-sdk` (the manifest schema and Worker
protocol contract), and a new `plugins/` workspace root holding
`image-optimize` and `ai-chat`, ported from the two external prototypes.
`apps/app`/`apps/web`/`apps/api`/`apps/email` are untouched.

`image-optimize` receives the deeper integration (full plugin protocol,
Worker-isolated Wasm, batch queue) per the strategy doc's "one primary goal
at a time" principle. `ai-chat` is ported with the same manifest contract but
is visually labeled as an experimental/Labs-tier capability in the studio UI,
since the strategy doc places AI after tooling stabilizes but the project
owner explicitly asked for both prototypes to be integrated now.

The `image-optimize` plugin's Rust/Wasm core is vendored as a **prebuilt**
`wasm-bindgen` artifact rather than rebuilt in this repo or in CI, because no
Rust/`wasm-pack` toolchain is available in the environment this feature was
built in. The Rust source is carried alongside the prebuilt artifact with a
documented manual rebuild path.

## Alternatives Considered

1. **Fork a new `dabang-platform` repo**, exactly as the strategy doc's
   Monorepo 规划 section suggests. Rejected for this pass: the project owner
   wants both prototypes integrated into the existing repo now; a separate
   repo can still happen later without losing this work, since the plugin
   contract (`packages/plugin-sdk`) doesn't depend on which repo it lives in.
2. **Rewrite the whole repo onto pnpm + Turborepo + Cargo workspace**, per
   the doc's target tech stack. Rejected: would discard the working
   `apps/app`/`apps/web`/`apps/api`/`apps/email` product line for no benefit
   to this feature.
3. **Build the Rust/Wasm core in a GitHub Action** instead of vendoring a
   prebuilt binary. Deferred, not rejected — worth doing once someone needs
   to change `plugins/image-optimize/rust/src/lib.rs`; out of scope for
   standing up the plugin architecture itself.

## Consequences

- **Positive:** Both prototypes are no longer stranded in a
  "this-is-untrusted" output directory; the plugin manifest contract is
  proven end-to-end with a real Worker-isolated Wasm plugin and a real
  WebGPU/WebLLM plugin; existing product line and CI are untouched.
- **Negative/Risks:** `plugins/image-optimize`'s Wasm core can't be rebuilt
  by contributors without separately installing Rust + `wasm-pack`; this repo
  now hosts two materially different products (SaaS starter kit and
  local-first tool workspace) under one root, which increases the surface a
  new contributor has to orient in.

## Links

- Spec: `specs/004-dabang-local-studio/spec.md`
- Plan: `specs/004-dabang-local-studio/plan.md`
- Strategy doc: `Dabang.dev 产品战略与执行规划.md`
