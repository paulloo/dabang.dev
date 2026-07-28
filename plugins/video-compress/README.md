# @repo/plugin-video-compress

Dabang Local Studio plugin that compresses videos and converts them to
browser-friendly **WebM (VP9/VP8 video + Opus audio)** entirely in the browser.
Files never leave the device — there is no upload and no backend.

## Engine

Built on [Mediabunny](https://mediabunny.dev) driving the browser's native
**WebCodecs** API — hardware-accelerated where available.

- **Nothing to download.** No 32 MB wasm core; Mediabunny is a small,
  zero-dependency, tree-shakable TS library.
- **Streams frames through the codecs** instead of buffering everything in a
  fixed wasm heap. This is why it replaced the previous ffmpeg.wasm
  implementation, which reliably died with `RuntimeError: memory access out of
bounds` on large, long, or high-resolution videos.
- **Accurate capability checks.** `videoTrack.canDecode()` asks the browser
  directly, so HEVC/H.265 works wherever the OS/browser supports it, and gives a
  clear error where it doesn't — no container-sniffing guesswork.
- `Conversion` handles demux → decode → resize → encode → mux, including
  encoder backpressure.

## Structure

- `src/VideoCompressPlugin.tsx` — the React UI (queue, settings, progress bars),
  built on `@repo/video-core`'s `useVideoQueue`, `VideoDropZone`, `VideoQueueList`,
  and conversion pipeline.
- `src/lib/compress-plan.ts` — plugin-specific settings validation and mapping
  from `CompressSettings` to a shared `@repo/video-core` `ConversionRequest`.
  Unit-tested.

## Notes

- **Downscaling clamps the LONGEST side** (`fitWithin`), so portrait video is
  bounded too — capping width alone left 4K portrait at 1280×2276.
- VP9 is preferred and falls back to VP8 if the browser can't encode VP9 at the
  target size (`canEncodeVideo`).
- Browser support: Chrome/Edge are solid; Safari support for WebCodecs is
  partial. Unsupported inputs surface an explicit message rather than failing
  silently.

## Commands

```bash
bun --filter @repo/plugin-video-compress test       # unit tests
bun --filter @repo/plugin-video-compress typecheck  # type-check
```
