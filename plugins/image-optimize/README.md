# Image Optimize (Dabang Local Studio plugin)

Resizes and re-encodes images to WebP entirely inside a Web Worker using a
Rust/Wasm core. Ported from the `dabang-local-image` prototype.

## Vendored Wasm

`src/wasm/pkg/` contains the **prebuilt** `wasm-bindgen` output
(`dabang_local_image_wasm.js`, `dabang_local_image_wasm_bg.wasm`, and their
`.d.ts` files). Normal `bun dev` / `bun build` / `bun test` do **not** rebuild
this — no Rust toolchain is required to work on this plugin's TypeScript/React
code.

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

Commit the regenerated `src/wasm/pkg/*` files alongside your Rust change.
