# Image Optimize (Dabang Local Studio plugin)

Resizes images and re-encodes them to WebP entirely inside a Web Worker. Nothing
is uploaded.

## Pipeline

Two Wasm modules, split along the line each one is actually good at:

| Stage | Owner |
| --- | --- |
| Decode (JPG/PNG/BMP/WebP/GIF/TIFF/ICO) | Rust `image` crate — `rust/src/lib.rs` |
| Exif orientation | Rust `image` crate |
| Lanczos3 resize | Rust `image` crate |
| WebP encode | libwebp, via [`@jsquash/webp`](https://github.com/jamsinclair/jSquash) |

The Rust core stops at raw RGBA; `src/worker.ts` hands that to libwebp.

### Why encoding is not done in Rust

It used to be, through the `webp-rust` crate's from-scratch VP8 encoder. That
encoder produced corrupt bitstreams on roughly 3-5% of high-entropy inputs —
noisy phone camera photos above all — which browsers rendered as garbled
macroblocks. It also hardcoded `has_alpha: false` and silently flattened
transparent PNGs. `@jsquash/webp` is the Squoosh build of libwebp, ships both a
SIMD and a scalar variant, and needs no `SharedArrayBuffer`/COOP-COEP.

`src/lib/webp-encode.test.ts` is the regression guard: it runs the exact content
class that broke the old encoder through the real codec and checks for
per-macroblock damage. Keep it around.

## Vendored Wasm

`src/wasm/pkg/` contains the **prebuilt** `wasm-bindgen` output. Normal
`bun dev` / `bun build` / `bun run test` do **not** rebuild it — no Rust
toolchain is required to work on this plugin's TypeScript/React code.

`rust/Cargo.lock` is committed on purpose. The corrupt-encoder bug above shipped
because an unpinned `0.x` dependency floated to a broken release.

## Rebuilding the Wasm core

Only needed if you change `rust/src/lib.rs`. Requires:

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --locked
```

Then, from this directory:

```bash
wasm-pack build rust --target web --release --out-dir ../src/wasm/pkg
```

`wasm-pack` writes a `.gitignore` into the output directory; delete it, the
vendored artifacts are meant to be committed. Then commit the regenerated
`src/wasm/pkg/*` alongside your Rust change.

Run the Rust tests with `cargo test` from `rust/`.

> On Windows, build from inside WSL rather than the Windows-side toolchain.
> Security suites that quarantine freshly linked executables (360安全卫士 does)
> will kill Cargo's build scripts mid-build with `os error 5`.

## Worker bundling

`apps/studio/vite.config.ts` carries two settings this plugin depends on.

`worker.format: "es"` — the libwebp glue dynamically imports its SIMD or scalar
build at startup, and Vite's default `iife` worker format forbids
code-splitting. Every plugin already creates its worker with
`{ type: "module" }`, so ES is also what the runtime expects.

`optimizeDeps.exclude: ["@jsquash/webp"]` — the codec locates its binary with
`new URL("webp_enc_simd.wasm", import.meta.url)`. Vite's dep optimizer rewrites
that URL into its prebundle directory but does not copy the `.wasm` there, so in
dev the request 404s, falls through to `index.html`, and the codec aborts with:

```
Aborted(CompileError: WebAssembly.instantiate(): expected magic word
00 61 73 6d, found 3c 21 64 6f @+0)
```

`3c 21 64 6f` is `<!do`. Production builds are unaffected — only dev prebundles.
If this reappears after a dependency change, clear `.cache/vite-studio`.
