# Image Privacy Plugin Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship a `plugins/image-privacy` Studio plugin that reads and losslessly strips EXIF/GPS/XMP metadata from JPEG/PNG/WebP images in the browser, following a view-then-clean flow, with ZIP export for batches.

**Architecture:** Pure-TypeScript byte-segment stripping (no Wasm) in a Web Worker; metadata reading via `exifr` on the main thread (header-only, fast); a React UI that lists per-file risk badges and a "Clean all" action. Reuses the plugin architecture from spec 004 (Zod manifest, `usePluginWorker`, TanStack route, `fflate` ZIP).

**Tech Stack:** React 19, TypeScript, Vitest + happy-dom, `exifr` (metadata read), `fflate` (ZIP), `@repo/plugin-sdk`.

**Spec:** `specs/005-image-privacy/spec.md`

## Global Constraints

- Stripping MUST be lossless: output keeps the original format and the exact image-data bytes; only metadata segments/chunks are removed. (spec FR-004)
- Formats in this slice: `image/jpeg`, `image/png`, `image/webp` only. No TIFF/HEIC/RAW. (spec FR-001, Non-Goals)
- First version strips ALL metadata; no per-field selective keep. (spec Non-Goals)
- Stripping MUST run inside a Web Worker, never on the main thread. (spec FR-007)
- Plugin MUST declare `network: false` and `permissions: ["file:read"]`; no network calls, no telemetry. (spec FR-010, NFR-001)
- Single-file upper limit 100MB (reuse the image-optimize constant). (spec NFR-004)
- One failing file MUST NOT block the rest of the queue. (spec FR-008)
- Follow per-package conventions: `tsconfig.json` extends `../../packages/typescript-config/react.jsonc`; add `plugins/image-privacy/vite.config.ts` so `vitest.workspace.ts` (which maps over the `workspaces` glob `plugins/*`) discovers it. ESLint already globs `plugins/**/*.{ts,tsx}` — no ESLint change needed.
- Do NOT introduce `@testing-library/*`. Pure logic gets Vitest unit tests; React components are verified via `tsc --noEmit` + a manual `bun studio:dev` smoke check.
- Plugin id: `dev.dabang.image.privacy`. Route: `/image-privacy`. Package name: `@repo/plugin-image-privacy`.

---

## Task 1: Scaffold package + `strip.ts` dispatcher + JPEG stripping

**Files:**
- Create: `plugins/image-privacy/package.json`
- Create: `plugins/image-privacy/tsconfig.json`
- Create: `plugins/image-privacy/vite.config.ts`
- Create: `plugins/image-privacy/manifest.json`
- Create: `plugins/image-privacy/src/lib/strip.ts`
- Test: `plugins/image-privacy/src/lib/strip.test.ts`

**Interfaces:**
- Produces: `stripMetadata(input: Uint8Array, mime: string): Uint8Array` — dispatches by magic bytes (falling back to `mime`) to a per-format stripper; throws `Error` for unsupported/undetectable formats. `detectFormat(input: Uint8Array, mime: string): "jpeg" | "png" | "webp" | "unknown"`.

- [ ] **Step 1: Create the package manifest files**

`plugins/image-privacy/package.json`:
```json
{
  "name": "@repo/plugin-image-privacy",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts",
    "./manifest.json": "./manifest.json",
    "./package.json": "./package.json"
  },
  "scripts": {
    "test": "vitest",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@repo/plugin-sdk": "workspace:*",
    "exifr": "^7.1.3",
    "fflate": "^0.8.2",
    "react": "^19.2.3",
    "react-dom": "^19.2.3"
  },
  "devDependencies": {
    "@repo/typescript-config": "workspace:*",
    "@types/react-dom": "^19.2.3",
    "@types/react": "^19.2.7",
    "happy-dom": "^20.0.11",
    "typescript": "~6.0.2",
    "vitest": "~4.0.16"
  }
}
```

`plugins/image-privacy/tsconfig.json`:
```json
{
  "extends": "../../packages/typescript-config/react.jsonc",
  "compilerOptions": {
    "composite": true,
    "noEmit": true,
    "tsBuildInfoFile": "../../.cache/tsconfig/plugin-image-privacy.tsbuildinfo",
    "paths": {
      "@repo/plugin-sdk": ["../../packages/plugin-sdk"],
      "@repo/plugin-sdk/*": ["../../packages/plugin-sdk/*"]
    }
  },
  "include": ["**/*.ts", "**/*.tsx", "manifest.json"],
  "exclude": ["**/node_modules/**/*", "dist"],
  "references": [{ "path": "../../packages/plugin-sdk" }]
}
```

`plugins/image-privacy/vite.config.ts`:
```ts
import { defineProject } from "vitest/config";

export default defineProject({
  test: {
    environment: "happy-dom",
  },
});
```

`plugins/image-privacy/manifest.json`:
```json
{
  "id": "dev.dabang.image.privacy",
  "name": "Image Privacy",
  "version": "0.1.0",
  "description": "View and losslessly strip EXIF/GPS/XMP metadata from JPEG/PNG/WebP images entirely in the browser, single or batch, with ZIP export.",
  "entry": "./src/ImagePrivacyPlugin.tsx",
  "permissions": ["file:read"],
  "network": false,
  "inputs": ["image/jpeg", "image/png", "image/webp"],
  "outputs": ["image/jpeg", "image/png", "image/webp", "application/zip"],
  "capabilities": ["batch", "offline"]
}
```

- [ ] **Step 2: Install so the workspace picks up the new package**

Run: `bun install`
Expected: completes; `@repo/plugin-image-privacy` linked, `exifr` added.

- [ ] **Step 3: Write the failing JPEG test**

`plugins/image-privacy/src/lib/strip.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { stripMetadata } from "./strip";

// Minimal valid-enough JPEG: SOI + APP1(Exif) + DQT + SOS + scan + EOI.
function makeJpeg(): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8, // SOI
    0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // APP1 "Exif\0\0"
    0xff, 0xdb, 0x00, 0x04, 0x11, 0x22, // DQT (keep)
    0xff, 0xda, 0x00, 0x03, 0x00, // SOS header
    0xaa, 0xbb, // scan data
    0xff, 0xd9, // EOI
  ]);
}

describe("stripMetadata (JPEG)", () => {
  it("removes APP1/Exif but keeps DQT and scan data intact", () => {
    const out = stripMetadata(makeJpeg(), "image/jpeg");
    // APP1 marker 0xFFE1 must be gone
    let hasApp1 = false;
    for (let i = 0; i + 1 < out.length; i++) {
      if (out[i] === 0xff && out[i + 1] === 0xe1) hasApp1 = true;
    }
    expect(hasApp1).toBe(false);
    // Still a JPEG
    expect(out[0]).toBe(0xff);
    expect(out[1]).toBe(0xd8);
    expect(out[out.length - 2]).toBe(0xff);
    expect(out[out.length - 1]).toBe(0xd9);
    // DQT segment preserved verbatim
    expect(Array.from(out)).toContain(0xdb);
    expect(Array.from(out.subarray(-4))).toEqual([0xaa, 0xbb, 0xff, 0xd9]);
    // Exactly the 10-byte APP1 segment was removed
    expect(out.length).toBe(makeJpeg().length - 10);
  });

  it("is idempotent on already-clean JPEG", () => {
    const once = stripMetadata(makeJpeg(), "image/jpeg");
    const twice = stripMetadata(once, "image/jpeg");
    expect(Array.from(twice)).toEqual(Array.from(once));
  });

  it("throws on unsupported/undetectable input", () => {
    expect(() => stripMetadata(new Uint8Array([1, 2, 3]), "application/pdf")).toThrow();
  });
});
```

- [ ] **Step 4: Run the test to verify it fails**

Run: `bun --cwd plugins/image-privacy test --run`
Expected: FAIL — cannot resolve `./strip` / `stripMetadata is not a function`.

- [ ] **Step 5: Implement `strip.ts` with the dispatcher and JPEG stripper**

`plugins/image-privacy/src/lib/strip.ts`:
```ts
// Lossless metadata stripping by byte-segment surgery. No re-encode: the image
// data bytes are copied verbatim, only metadata segments/chunks are dropped.

type Range = [start: number, end: number];

function assemble(input: Uint8Array, ranges: Range[]): Uint8Array {
  let total = 0;
  for (const [s, e] of ranges) total += e - s;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const [s, e] of ranges) {
    out.set(input.subarray(s, e), offset);
    offset += e - s;
  }
  return out;
}

const latin1 = new TextDecoder("latin1");

// APP1..APP15 (0xE1-0xEF) carry EXIF/XMP/etc; COM (0xFE) is a free-text comment.
// APP0 (0xE0, JFIF) is not sensitive and is kept.
const JPEG_DROP_MARKERS = new Set<number>([
  0xe1, 0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xeb, 0xec, 0xed,
  0xee, 0xef, 0xfe,
]);

function stripJpeg(input: Uint8Array): Uint8Array {
  if (input[0] !== 0xff || input[1] !== 0xd8) throw new Error("Not a JPEG");
  const ranges: Range[] = [[0, 2]]; // SOI
  let i = 2;
  while (i < input.length) {
    if (input[i] !== 0xff) {
      // Malformed stream; copy the rest verbatim to stay lossless.
      ranges.push([i, input.length]);
      break;
    }
    const marker = input[i + 1];
    if (marker === 0xda) {
      // Start of Scan: entropy-coded data runs to EOI; copy remainder verbatim.
      ranges.push([i, input.length]);
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      // Standalone markers (TEM, RSTn): no length payload.
      ranges.push([i, i + 2]);
      i += 2;
      continue;
    }
    const length = (input[i + 2] << 8) | input[i + 3]; // includes these 2 bytes
    const segmentEnd = i + 2 + length;
    if (!JPEG_DROP_MARKERS.has(marker)) ranges.push([i, segmentEnd]);
    i = segmentEnd;
  }
  return assemble(input, ranges);
}

export function detectFormat(
  input: Uint8Array,
  mime: string,
): "jpeg" | "png" | "webp" | "unknown" {
  if (input[0] === 0xff && input[1] === 0xd8) return "jpeg";
  if (input[0] === 0x89 && input[1] === 0x50) return "png";
  if (
    input.length >= 12 &&
    latin1.decode(input.subarray(0, 4)) === "RIFF" &&
    latin1.decode(input.subarray(8, 12)) === "WEBP"
  ) {
    return "webp";
  }
  // FR-009 conservative fallback: trust the declared mime when magic bytes fail.
  if (mime === "image/jpeg") return "jpeg";
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "unknown";
}

export function stripMetadata(input: Uint8Array, mime: string): Uint8Array {
  switch (detectFormat(input, mime)) {
    case "jpeg":
      return stripJpeg(input);
    case "png":
      throw new Error("PNG stripping not implemented");
    case "webp":
      throw new Error("WebP stripping not implemented");
    default:
      throw new Error(`Unsupported format: ${mime || "unknown"}`);
  }
}
```

- [ ] **Step 6: Run the test to verify it passes**

Run: `bun --cwd plugins/image-privacy test --run`
Expected: PASS (3 tests).

- [ ] **Step 7: Commit**

```bash
git add plugins/image-privacy/package.json plugins/image-privacy/tsconfig.json \
  plugins/image-privacy/vite.config.ts plugins/image-privacy/manifest.json \
  plugins/image-privacy/src/lib/strip.ts plugins/image-privacy/src/lib/strip.test.ts \
  bun.lock
git commit -m "feat(image-privacy): scaffold plugin with JPEG metadata stripping"
```

---

## Task 2: PNG stripping

**Files:**
- Modify: `plugins/image-privacy/src/lib/strip.ts`
- Test: `plugins/image-privacy/src/lib/strip.test.ts`

**Interfaces:**
- Consumes: `stripMetadata` dispatcher from Task 1.
- Produces: PNG branch of `stripMetadata` now returns a cleaned PNG.

- [ ] **Step 1: Add the failing PNG test**

Append to `plugins/image-privacy/src/lib/strip.test.ts`:
```ts
function chunk(type: string, data: number[]): number[] {
  const len = data.length;
  const t = [...type].map((c) => c.charCodeAt(0));
  // 4-byte length (big-endian), type, data, 4-byte CRC (dummy — we don't verify).
  return [
    (len >>> 24) & 0xff, (len >>> 16) & 0xff, (len >>> 8) & 0xff, len & 0xff,
    ...t, ...data, 0x00, 0x00, 0x00, 0x00,
  ];
}

function makePng(): Uint8Array {
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, // signature
    ...chunk("IHDR", [1, 2, 3, 4]),
    ...chunk("tEXt", [5, 6, 7, 8, 9]), // drop
    ...chunk("eXIf", [10, 11, 12, 13, 14, 15]), // drop
    ...chunk("IDAT", [0x42, 0x43, 0x44]), // keep
    ...chunk("IEND", []), // keep
  ]);
}

describe("stripMetadata (PNG)", () => {
  it("removes tEXt/eXIf chunks but keeps IHDR/IDAT/IEND", () => {
    const out = stripMetadata(makePng(), "image/png");
    const text = latin1Decode(out);
    expect(text.includes("tEXt")).toBe(false);
    expect(text.includes("eXIf")).toBe(false);
    expect(text.includes("IHDR")).toBe(true);
    expect(text.includes("IDAT")).toBe(true);
    expect(text.includes("IEND")).toBe(true);
    // Signature preserved
    expect(Array.from(out.subarray(0, 8))).toEqual([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
  });
});

function latin1Decode(bytes: Uint8Array): string {
  return new TextDecoder("latin1").decode(bytes);
}
```

- [ ] **Step 2: Run to verify it fails**

Run: `bun --cwd plugins/image-privacy test --run`
Expected: FAIL — "PNG stripping not implemented".

- [ ] **Step 3: Implement the PNG stripper**

In `plugins/image-privacy/src/lib/strip.ts`, add above `stripMetadata`:
```ts
// Ancillary chunks that can carry personal metadata.
const PNG_DROP_CHUNKS = new Set(["eXIf", "tEXt", "iTXt", "zTXt", "tIME"]);

function stripPng(input: Uint8Array): Uint8Array {
  const ranges: Range[] = [[0, 8]]; // 8-byte signature
  let i = 8;
  while (i + 8 <= input.length) {
    const length =
      ((input[i] << 24) |
        (input[i + 1] << 16) |
        (input[i + 2] << 8) |
        input[i + 3]) >>>
      0;
    const type = latin1.decode(input.subarray(i + 4, i + 8));
    const chunkEnd = i + 12 + length; // 4 len + 4 type + data + 4 CRC
    if (!PNG_DROP_CHUNKS.has(type)) ranges.push([i, chunkEnd]);
    i = chunkEnd;
    if (type === "IEND") break;
  }
  return assemble(input, ranges);
}
```

Replace the PNG branch in `stripMetadata`:
```ts
    case "png":
      return stripPng(input);
```

- [ ] **Step 4: Run to verify it passes**

Run: `bun --cwd plugins/image-privacy test --run`
Expected: PASS (all JPEG + PNG tests).

- [ ] **Step 5: Commit**

```bash
git add plugins/image-privacy/src/lib/strip.ts plugins/image-privacy/src/lib/strip.test.ts
git commit -m "feat(image-privacy): add PNG metadata chunk stripping"
```

---

## Task 3: WebP stripping

**Files:**
- Modify: `plugins/image-privacy/src/lib/strip.ts`
- Test: `plugins/image-privacy/src/lib/strip.test.ts`

**Interfaces:**
- Consumes: `stripMetadata` dispatcher.
- Produces: WebP branch returns a cleaned WebP with a corrected RIFF size field.

- [ ] **Step 1: Add the failing WebP test**

Append to `plugins/image-privacy/src/lib/strip.test.ts`:
```ts
function webpChunk(fourcc: string, data: number[]): number[] {
  const size = data.length;
  const cc = [...fourcc].map((c) => c.charCodeAt(0));
  const padded = size % 2 === 1 ? [...data, 0x00] : data;
  return [
    ...cc,
    size & 0xff, (size >>> 8) & 0xff, (size >>> 16) & 0xff, (size >>> 24) & 0xff, // LE
    ...padded,
  ];
}

function makeWebp(): Uint8Array {
  const body = [
    ...webpChunk("VP8L", [0x2f, 0x00, 0x00, 0x00]), // keep (image data)
    ...webpChunk("EXIF", [0x01, 0x02, 0x03, 0x04]), // drop
  ];
  const riffSize = 4 + body.length; // "WEBP" + body
  return new Uint8Array([
    0x52, 0x49, 0x46, 0x46, // RIFF
    riffSize & 0xff, (riffSize >>> 8) & 0xff, (riffSize >>> 16) & 0xff, (riffSize >>> 24) & 0xff,
    0x57, 0x45, 0x42, 0x50, // WEBP
    ...body,
  ]);
}

describe("stripMetadata (WebP)", () => {
  it("removes EXIF chunk, keeps VP8L, and fixes the RIFF size", () => {
    const out = stripMetadata(makeWebp(), "image/webp");
    const text = new TextDecoder("latin1").decode(out);
    expect(text.includes("EXIF")).toBe(false);
    expect(text.includes("VP8L")).toBe(true);
    expect(new TextDecoder("latin1").decode(out.subarray(0, 4))).toBe("RIFF");
    expect(new TextDecoder("latin1").decode(out.subarray(8, 12))).toBe("WEBP");
    // RIFF size field == total length - 8
    const riffSize =
      out[4] | (out[5] << 8) | (out[6] << 16) | (out[7] << 24);
    expect(riffSize >>> 0).toBe(out.length - 8);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `bun --cwd plugins/image-privacy test --run`
Expected: FAIL — "WebP stripping not implemented".

- [ ] **Step 3: Implement the WebP stripper**

In `plugins/image-privacy/src/lib/strip.ts`, add above `stripMetadata`:
```ts
const WEBP_DROP_CHUNKS = new Set(["EXIF", "XMP "]); // note the trailing space

function stripWebp(input: Uint8Array): Uint8Array {
  if (
    latin1.decode(input.subarray(0, 4)) !== "RIFF" ||
    latin1.decode(input.subarray(8, 12)) !== "WEBP"
  ) {
    throw new Error("Not a WebP");
  }
  const bodyRanges: Range[] = [];
  let i = 12;
  while (i + 8 <= input.length) {
    const fourcc = latin1.decode(input.subarray(i, i + 4));
    const size =
      (input[i + 4] |
        (input[i + 5] << 8) |
        (input[i + 6] << 16) |
        (input[i + 7] << 24)) >>>
      0;
    const padded = size + (size & 1); // chunks are padded to an even size
    const chunkEnd = i + 8 + padded;
    if (!WEBP_DROP_CHUNKS.has(fourcc)) bodyRanges.push([i, chunkEnd]);
    i = chunkEnd;
  }
  let bodyLen = 0;
  for (const [s, e] of bodyRanges) bodyLen += e - s;
  const out = new Uint8Array(12 + bodyLen);
  out.set(input.subarray(0, 12), 0); // RIFF + size + WEBP
  const riffSize = 4 + bodyLen; // "WEBP" + body
  out[4] = riffSize & 0xff;
  out[5] = (riffSize >>> 8) & 0xff;
  out[6] = (riffSize >>> 16) & 0xff;
  out[7] = (riffSize >>> 24) & 0xff;
  let offset = 12;
  for (const [s, e] of bodyRanges) {
    out.set(input.subarray(s, e), offset);
    offset += e - s;
  }
  return out;
}
```

Replace the WebP branch in `stripMetadata`:
```ts
    case "webp":
      return stripWebp(input);
```

- [ ] **Step 4: Run to verify it passes**

Run: `bun --cwd plugins/image-privacy test --run`
Expected: PASS (JPEG + PNG + WebP).

- [ ] **Step 5: Commit**

```bash
git add plugins/image-privacy/src/lib/strip.ts plugins/image-privacy/src/lib/strip.test.ts
git commit -m "feat(image-privacy): add WebP EXIF/XMP chunk stripping"
```

---

## Task 4: Metadata reading (`metadata.ts`)

**Files:**
- Create: `plugins/image-privacy/src/lib/metadata.ts`
- Test: `plugins/image-privacy/src/lib/metadata.test.ts`

**Interfaces:**
- Produces:
  - `type RiskLevel = "gps" | "fingerprint" | "clean"`
  - `type MetadataReport = { readable: boolean; hasGps: boolean; gps?: { lat: number; lng: number }; camera?: string; takenAt?: string; software?: string; tagCount: number; riskLevel: RiskLevel; raw: Record<string, unknown> }`
  - `toReport(raw: Record<string, unknown> | null): MetadataReport` — pure mapping.
  - `readMetadata(file: File): Promise<MetadataReport>` — wraps `exifr`, never throws.

- [ ] **Step 1: Write the failing test for `toReport`**

`plugins/image-privacy/src/lib/metadata.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import { toReport } from "./metadata";

describe("toReport", () => {
  it("flags GPS as the highest risk", () => {
    const r = toReport({
      latitude: 51.5,
      longitude: -0.12,
      Make: "Apple",
      Model: "iPhone 15 Pro",
      DateTimeOriginal: "2026:01:02 03:04:05",
    });
    expect(r.readable).toBe(true);
    expect(r.hasGps).toBe(true);
    expect(r.gps).toEqual({ lat: 51.5, lng: -0.12 });
    expect(r.camera).toBe("Apple iPhone 15 Pro");
    expect(r.riskLevel).toBe("gps");
    expect(r.tagCount).toBeGreaterThan(0);
  });

  it("classifies camera/time-only metadata as fingerprint", () => {
    const r = toReport({ Make: "Canon", Model: "EOS R5" });
    expect(r.hasGps).toBe(false);
    expect(r.riskLevel).toBe("fingerprint");
  });

  it("classifies empty metadata as clean", () => {
    const r = toReport({});
    expect(r.tagCount).toBe(0);
    expect(r.riskLevel).toBe("clean");
    expect(r.readable).toBe(true);
  });

  it("marks null (unreadable) input as not readable", () => {
    const r = toReport(null);
    expect(r.readable).toBe(false);
    expect(r.hasGps).toBe(false);
    expect(r.tagCount).toBe(0);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `bun --cwd plugins/image-privacy test --run metadata`
Expected: FAIL — cannot resolve `./metadata`.

- [ ] **Step 3: Implement `metadata.ts`**

`plugins/image-privacy/src/lib/metadata.ts`:
```ts
import exifr from "exifr";

export type RiskLevel = "gps" | "fingerprint" | "clean";

export type MetadataReport = {
  readable: boolean;
  hasGps: boolean;
  gps?: { lat: number; lng: number };
  camera?: string;
  takenAt?: string;
  software?: string;
  tagCount: number;
  riskLevel: RiskLevel;
  raw: Record<string, unknown>;
};

function asString(value: unknown): string | undefined {
  if (value == null) return undefined;
  if (value instanceof Date) return value.toISOString();
  const text = String(value).trim();
  return text.length > 0 ? text : undefined;
}

export function toReport(raw: Record<string, unknown> | null): MetadataReport {
  if (raw === null) {
    return {
      readable: false,
      hasGps: false,
      tagCount: 0,
      riskLevel: "clean",
      raw: {},
    };
  }

  const lat = raw.latitude;
  const lng = raw.longitude;
  const hasGps = typeof lat === "number" && typeof lng === "number";

  const make = asString(raw.Make);
  const model = asString(raw.Model);
  const camera = [make, model].filter(Boolean).join(" ") || undefined;
  const takenAt = asString(raw.DateTimeOriginal ?? raw.CreateDate);
  const software = asString(raw.Software);

  const tagCount = Object.keys(raw).length;
  const riskLevel: RiskLevel = hasGps
    ? "gps"
    : tagCount > 0
      ? "fingerprint"
      : "clean";

  return {
    readable: true,
    hasGps,
    gps: hasGps ? { lat: lat as number, lng: lng as number } : undefined,
    camera,
    takenAt,
    software,
    tagCount,
    riskLevel,
    raw,
  };
}

// Header-only parse — exifr reads the metadata segments, not the pixel data,
// so this is cheap enough to run on the main thread. Never throws: an
// unreadable file still gets stripped conservatively downstream.
export async function readMetadata(file: File): Promise<MetadataReport> {
  try {
    const raw = (await exifr.parse(file, {
      gps: true,
      exif: true,
      xmp: true,
      iptc: true,
    })) as Record<string, unknown> | undefined;
    return toReport(raw ?? {});
  } catch {
    return toReport(null);
  }
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `bun --cwd plugins/image-privacy test --run metadata`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add plugins/image-privacy/src/lib/metadata.ts plugins/image-privacy/src/lib/metadata.test.ts
git commit -m "feat(image-privacy): add exifr-backed metadata report reader"
```

---

## Task 5: Queue helpers (`privacy-batch.ts`)

**Files:**
- Create: `plugins/image-privacy/src/lib/privacy-batch.ts`
- Test: `plugins/image-privacy/src/lib/privacy-batch.test.ts`

**Interfaces:**
- Consumes: `MetadataReport` from Task 4.
- Produces:
  - `const SUPPORTED_MIME_TYPES: readonly string[]`
  - `type QueueStatus = "reading" | "ready" | "cleaning" | "done" | "error"`
  - `type CleanResult = { bytes: Uint8Array; url: string; size: number }`
  - `type QueueItem = { id: string; file: File; sourceUrl: string; report: MetadataReport | null; status: QueueStatus; clean: CleanResult | null; error: string | null }`
  - `type BatchSummary = { readyCount: number; doneCount: number; errorCount: number; gpsCount: number }`
  - `validateFile(file: File): string | null` — returns a human reason if rejected, else `null`.
  - `buildSummary(items: QueueItem[]): BatchSummary`
  - `buildOutputName(name: string): string` — inserts `-clean` before the extension.

- [ ] **Step 1: Write the failing test**

`plugins/image-privacy/src/lib/privacy-batch.test.ts`:
```ts
import { describe, expect, it } from "vitest";
import {
  buildOutputName,
  buildSummary,
  validateFile,
  type QueueItem,
} from "./privacy-batch";

function file(name: string, type: string, size: number): File {
  const blob = new Blob([new Uint8Array(Math.min(size, 8))], { type });
  const f = new File([blob], name, { type });
  Object.defineProperty(f, "size", { value: size });
  return f;
}

describe("validateFile", () => {
  it("accepts supported image types", () => {
    expect(validateFile(file("a.jpg", "image/jpeg", 1000))).toBeNull();
    expect(validateFile(file("a.png", "image/png", 1000))).toBeNull();
    expect(validateFile(file("a.webp", "image/webp", 1000))).toBeNull();
  });

  it("rejects unsupported types", () => {
    expect(validateFile(file("a.gif", "image/gif", 1000))).not.toBeNull();
  });

  it("rejects files over 100MB", () => {
    expect(validateFile(file("a.jpg", "image/jpeg", 101 * 1024 * 1024))).not.toBeNull();
  });
});

describe("buildOutputName", () => {
  it("inserts -clean before the extension", () => {
    expect(buildOutputName("photo.jpg")).toBe("photo-clean.jpg");
    expect(buildOutputName("no-ext")).toBe("no-ext-clean");
  });
});

describe("buildSummary", () => {
  it("counts statuses and gps hits", () => {
    const items = [
      { status: "done", report: { hasGps: true } },
      { status: "done", report: { hasGps: false } },
      { status: "error", report: null },
      { status: "ready", report: { hasGps: true } },
    ] as unknown as QueueItem[];
    const s = buildSummary(items);
    expect(s.doneCount).toBe(2);
    expect(s.errorCount).toBe(1);
    expect(s.readyCount).toBe(1);
    expect(s.gpsCount).toBe(2);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `bun --cwd plugins/image-privacy test --run privacy-batch`
Expected: FAIL — cannot resolve `./privacy-batch`.

- [ ] **Step 3: Implement `privacy-batch.ts`**

`plugins/image-privacy/src/lib/privacy-batch.ts`:
```ts
import type { MetadataReport } from "./metadata";

const MAX_FILE_BYTES = 100 * 1024 * 1024; // 100MB (matches image-optimize)

export const SUPPORTED_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type QueueStatus = "reading" | "ready" | "cleaning" | "done" | "error";

export type CleanResult = { bytes: Uint8Array; url: string; size: number };

export type QueueItem = {
  id: string;
  file: File;
  sourceUrl: string;
  report: MetadataReport | null;
  status: QueueStatus;
  clean: CleanResult | null;
  error: string | null;
};

export type BatchSummary = {
  readyCount: number;
  doneCount: number;
  errorCount: number;
  gpsCount: number;
};

export function validateFile(file: File): string | null {
  if (!SUPPORTED_MIME_TYPES.includes(file.type as (typeof SUPPORTED_MIME_TYPES)[number])) {
    return "仅支持 JPEG、PNG、WebP";
  }
  if (file.size > MAX_FILE_BYTES) {
    return "文件超过 100MB 上限";
  }
  return null;
}

export function buildOutputName(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return `${name}-clean`;
  return `${name.slice(0, dot)}-clean${name.slice(dot)}`;
}

export function buildSummary(items: QueueItem[]): BatchSummary {
  let readyCount = 0;
  let doneCount = 0;
  let errorCount = 0;
  let gpsCount = 0;
  for (const item of items) {
    if (item.status === "ready") readyCount += 1;
    if (item.status === "done") doneCount += 1;
    if (item.status === "error") errorCount += 1;
    if (item.report?.hasGps) gpsCount += 1;
  }
  return { readyCount, doneCount, errorCount, gpsCount };
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `bun --cwd plugins/image-privacy test --run privacy-batch`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add plugins/image-privacy/src/lib/privacy-batch.ts plugins/image-privacy/src/lib/privacy-batch.test.ts
git commit -m "feat(image-privacy): add queue helpers and file validation"
```

---

## Task 6: Worker + protocol + module entry

**Files:**
- Create: `plugins/image-privacy/src/protocol.ts`
- Create: `plugins/image-privacy/src/worker.ts`
- Create: `plugins/image-privacy/src/manifest.ts`
- Create: `plugins/image-privacy/src/index.ts`
- Create: `plugins/image-privacy/src/styles.css`

**Interfaces:**
- Consumes: `stripMetadata` (Task 1-3).
- Produces:
  - `type StripRequestPayload = { fileBytes: ArrayBuffer; mime: string }`
  - `type StripResult = { bytes: Uint8Array }`
  - A module worker answering `type: "strip"` requests via the `@repo/plugin-sdk` request/response protocol.
  - `ImagePrivacyPlugin` re-exported from `index.ts` (added in Task 7).

- [ ] **Step 1: Create `protocol.ts`**

`plugins/image-privacy/src/protocol.ts`:
```ts
export type StripRequestPayload = {
  fileBytes: ArrayBuffer;
  mime: string;
};

export type StripResult = {
  bytes: Uint8Array;
};
```

- [ ] **Step 2: Create `worker.ts`**

`plugins/image-privacy/src/worker.ts`:
```ts
import type { PluginWorkerRequest, PluginWorkerResponse } from "@repo/plugin-sdk";
import { stripMetadata } from "./lib/strip";
import type { StripRequestPayload, StripResult } from "./protocol";

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "无法清除该文件的元数据，请重试。";
}

self.onmessage = (
  event: MessageEvent<PluginWorkerRequest<StripRequestPayload>>,
) => {
  const { requestId, type, payload } = event.data;
  if (type !== "strip") return;

  try {
    const input = new Uint8Array(payload.fileBytes);
    const output = stripMetadata(input, payload.mime);
    const bytes = new Uint8Array(output.byteLength);
    bytes.set(output);
    const response: PluginWorkerResponse<StripResult> = {
      requestId,
      status: "done",
      result: { bytes },
    };
    self.postMessage(response, { transfer: [bytes.buffer] });
  } catch (error) {
    const response: PluginWorkerResponse<StripResult> = {
      requestId,
      status: "error",
      message: errorMessage(error),
    };
    self.postMessage(response);
  }
};
```

- [ ] **Step 3: Create `manifest.ts`**

`plugins/image-privacy/src/manifest.ts`:
```ts
import { parsePluginManifest, type PluginManifest } from "@repo/plugin-sdk";
import manifestRaw from "../manifest.json";

export const manifest: PluginManifest = parsePluginManifest(manifestRaw);
```

- [ ] **Step 4: Create `styles.css`**

`plugins/image-privacy/src/styles.css`:
```css
.image-privacy {
  display: flex;
  flex-direction: column;
  gap: 1.25rem;
}

.image-privacy-dropzone {
  border: 1px dashed var(--border, #d4d4d8);
  border-radius: 0.75rem;
  padding: 2rem;
  text-align: center;
  cursor: pointer;
}

.image-privacy-dropzone.is-dragging {
  border-color: var(--primary, #6366f1);
}

.image-privacy-list {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
  list-style: none;
  margin: 0;
  padding: 0;
}

.image-privacy-row {
  display: grid;
  grid-template-columns: 48px 1fr auto;
  align-items: center;
  gap: 0.75rem;
  padding: 0.75rem;
  border: 1px solid var(--border, #e4e4e7);
  border-radius: 0.5rem;
}

.image-privacy-badge {
  font-size: 0.75rem;
  font-weight: 600;
  padding: 0.15rem 0.5rem;
  border-radius: 999px;
}

.image-privacy-badge.is-gps { background: #fee2e2; color: #b91c1c; }
.image-privacy-badge.is-fingerprint { background: #fef9c3; color: #a16207; }
.image-privacy-badge.is-clean { background: #dcfce7; color: #15803d; }
.image-privacy-badge.is-unknown { background: #e5e7eb; color: #374151; }
```

- [ ] **Step 5: Create a placeholder `index.ts`**

`plugins/image-privacy/src/index.ts`:
```ts
import "./styles.css";

export { ImagePrivacyPlugin } from "./ImagePrivacyPlugin";
```

Note: `ImagePrivacyPlugin.tsx` is created in Task 7; `tsc` will report it missing until then. This is expected — do not run the typecheck step until Task 7.

- [ ] **Step 6: Commit**

```bash
git add plugins/image-privacy/src/protocol.ts plugins/image-privacy/src/worker.ts \
  plugins/image-privacy/src/manifest.ts plugins/image-privacy/src/styles.css \
  plugins/image-privacy/src/index.ts
git commit -m "feat(image-privacy): add strip worker, protocol, and module entry"
```

---

## Task 7: Plugin UI (`ImagePrivacyPlugin.tsx`)

**Files:**
- Create: `plugins/image-privacy/src/ImagePrivacyPlugin.tsx`

**Interfaces:**
- Consumes: `usePluginWorker` (`@repo/plugin-sdk`), `readMetadata` (Task 4), `validateFile`/`buildOutputName`/`buildSummary`/`QueueItem` (Task 5), `StripRequestPayload`/`StripResult` (Task 6).
- Produces: `ImagePrivacyPlugin` React component (default page, referenced by `index.ts` and the Studio route).

- [ ] **Step 1: Implement the component**

`plugins/image-privacy/src/ImagePrivacyPlugin.tsx`:
```tsx
import { useEffect, useRef, useState } from "react";
import { zipSync } from "fflate";
import { usePluginWorker } from "@repo/plugin-sdk";
import { readMetadata, type RiskLevel } from "./lib/metadata";
import {
  buildOutputName,
  buildSummary,
  validateFile,
  type QueueItem,
} from "./lib/privacy-batch";
import type { StripRequestPayload, StripResult } from "./protocol";

function badgeClass(item: QueueItem): { cls: string; label: string } {
  if (!item.report || !item.report.readable) {
    return { cls: "is-unknown", label: "无法读取，可剥离" };
  }
  const level: RiskLevel = item.report.riskLevel;
  if (level === "gps") return { cls: "is-gps", label: "含 GPS 位置" };
  if (level === "fingerprint") return { cls: "is-fingerprint", label: "含设备/时间信息" };
  return { cls: "is-clean", label: "未发现敏感信息" };
}

export function ImagePrivacyPlugin() {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const { run } = usePluginWorker(
    () =>
      new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
  );

  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        URL.revokeObjectURL(item.sourceUrl);
        if (item.clean) URL.revokeObjectURL(item.clean.url);
      }
    };
  }, []);

  function patch(id: string, next: Partial<QueueItem>) {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...next } : item)),
    );
  }

  async function addFiles(fileList: FileList | File[] | undefined) {
    const incoming = fileList ? Array.from(fileList) : [];
    if (incoming.length === 0) return;

    const accepted: QueueItem[] = [];
    const rejected: string[] = [];
    for (const file of incoming) {
      const reason = validateFile(file);
      if (reason) {
        rejected.push(`${file.name}（${reason}）`);
        continue;
      }
      accepted.push({
        id: crypto.randomUUID(),
        file,
        sourceUrl: URL.createObjectURL(file),
        report: null,
        status: "reading",
        clean: null,
        error: null,
      });
    }
    setError(rejected.length > 0 ? `已跳过：${rejected.join("、")}` : null);
    if (accepted.length === 0) return;
    setItems((prev) => [...prev, ...accepted]);

    // Read metadata per file (header-only; safe on the main thread).
    for (const item of accepted) {
      try {
        const report = await readMetadata(item.file);
        patch(item.id, { report, status: "ready" });
      } catch (readError) {
        patch(item.id, {
          report: null,
          status: "ready",
          error: readError instanceof Error ? readError.message : "读取失败",
        });
      }
    }
  }

  async function cleanAll() {
    const targets = itemsRef.current.filter((item) => item.status === "ready");
    if (targets.length === 0) return;
    setIsProcessing(true);
    for (const item of targets) {
      patch(item.id, { status: "cleaning" });
      try {
        const buffer = await item.file.arrayBuffer();
        const result = await run<StripRequestPayload, StripResult>("strip", {
          fileBytes: buffer,
          mime: item.file.type,
        });
        const blob = new Blob([result.bytes.buffer as ArrayBuffer], {
          type: item.file.type,
        });
        patch(item.id, {
          status: "done",
          clean: {
            bytes: result.bytes,
            url: URL.createObjectURL(blob),
            size: result.bytes.byteLength,
          },
        });
      } catch (stripError) {
        patch(item.id, {
          status: "error",
          error: stripError instanceof Error ? stripError.message : "清除失败",
        });
      }
    }
    setIsProcessing(false);
  }

  function downloadZip() {
    const done = itemsRef.current.filter((item) => item.clean);
    if (done.length === 0) return;
    const entries: Record<string, Uint8Array> = {};
    for (const item of done) {
      entries[buildOutputName(item.file.name)] = item.clean!.bytes;
    }
    const zipped = zipSync(entries);
    const url = URL.createObjectURL(
      new Blob([zipped.buffer as ArrayBuffer], { type: "application/zip" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "image-privacy-clean.zip";
    anchor.click();
    URL.revokeObjectURL(url);
  }

  const summary = buildSummary(items);

  return (
    <main className="image-privacy">
      <header>
        <h1>Image Privacy</h1>
        <p>清除照片里的 GPS 位置和设备信息，画质不变。文件不离开本设备。</p>
      </header>

      <div
        className={`image-privacy-dropzone${isDragging ? " is-dragging" : ""}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setIsDragging(false);
          void addFiles(event.dataTransfer.files);
        }}
      >
        拖入或点击选择 JPEG / PNG / WebP 图片
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          hidden
          onChange={(event) => void addFiles(event.target.files ?? undefined)}
        />
      </div>

      {error && <p role="alert">{error}</p>}

      {items.length > 0 && (
        <>
          <div>
            共 {items.length} 张 · {summary.gpsCount} 张含 GPS ·{" "}
            {summary.doneCount} 张已清除
          </div>
          <ul className="image-privacy-list">
            {items.map((item) => {
              const badge = badgeClass(item);
              return (
                <li key={item.id} className="image-privacy-row">
                  <img
                    src={item.sourceUrl}
                    alt={item.file.name}
                    width={48}
                    height={48}
                    style={{ objectFit: "cover", borderRadius: 6 }}
                  />
                  <div>
                    <div>{item.file.name}</div>
                    <span className={`image-privacy-badge ${badge.cls}`}>
                      {badge.label}
                    </span>
                    {item.report?.gps && (
                      <small>
                        {" "}
                        {item.report.gps.lat.toFixed(4)},{" "}
                        {item.report.gps.lng.toFixed(4)}
                      </small>
                    )}
                    {item.error && <small role="alert"> {item.error}</small>}
                  </div>
                  <div>
                    {item.status === "done" && item.clean ? (
                      <a
                        href={item.clean.url}
                        download={buildOutputName(item.file.name)}
                      >
                        下载
                      </a>
                    ) : (
                      <span>{item.status}</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          <div style={{ display: "flex", gap: "0.75rem" }}>
            <button
              type="button"
              onClick={() => void cleanAll()}
              disabled={isProcessing || summary.readyCount === 0}
            >
              {isProcessing ? "清除中…" : "清除全部"}
            </button>
            {summary.doneCount > 1 && (
              <button type="button" onClick={downloadZip}>
                打包下载 ZIP
              </button>
            )}
          </div>
        </>
      )}
    </main>
  );
}
```

- [ ] **Step 2: Typecheck the plugin package**

Run: `bun --cwd plugins/image-privacy typecheck`
Expected: PASS (no type errors).

- [ ] **Step 3: Run the plugin's tests**

Run: `bun --cwd plugins/image-privacy test --run`
Expected: PASS (all strip/metadata/privacy-batch tests).

- [ ] **Step 4: Commit**

```bash
git add plugins/image-privacy/src/ImagePrivacyPlugin.tsx
git commit -m "feat(image-privacy): add view-then-clean plugin UI"
```

---

## Task 8: Wire the plugin into Studio

**Files:**
- Modify: `apps/studio/package.json`
- Modify: `apps/studio/lib/plugin-registry.ts`
- Create: `apps/studio/routes/image-privacy.tsx`

**Interfaces:**
- Consumes: `manifest.json` and `ImagePrivacyPlugin` from `@repo/plugin-image-privacy`.
- Produces: a `/image-privacy` route and a home-screen card for the plugin.

- [ ] **Step 1: Add the workspace dependency**

In `apps/studio/package.json`, add to `dependencies` (alphabetical, next to the other plugins):
```json
    "@repo/plugin-image-privacy": "workspace:*",
```

- [ ] **Step 2: Install**

Run: `bun install`
Expected: completes; `@repo/plugin-image-privacy` linked into `apps/studio`.

- [ ] **Step 3: Register the manifest and route**

In `apps/studio/lib/plugin-registry.ts`:

Add the import near the other manifest imports:
```ts
import imagePrivacyManifestRaw from "@repo/plugin-image-privacy/manifest.json";
```

Add it to the `buildRegistry([...])` call (append after `imageOptimizeManifestRaw` so image tools group together):
```ts
export const pluginRegistry: PluginManifest[] = buildRegistry([
  imageOptimizeManifestRaw,
  imagePrivacyManifestRaw,
  videoCompressManifestRaw,
  aiChatManifestRaw,
]);
```

Add the route mapping to `pluginRoutes`:
```ts
  "dev.dabang.image.privacy": "/image-privacy",
```

- [ ] **Step 4: Create the route component**

`apps/studio/routes/image-privacy.tsx`:
```tsx
import { createFileRoute } from "@tanstack/react-router";
import { ImagePrivacyPlugin } from "@repo/plugin-image-privacy";

export const Route = createFileRoute("/image-privacy")({
  component: ImagePrivacyPlugin,
});
```

- [ ] **Step 5: Typecheck and build the Studio app**

Run: `bun --cwd apps/studio build`
Expected: build succeeds; TanStack route tree regenerates to include `/image-privacy`.

- [ ] **Step 6: Manual smoke check**

Run: `bun studio:dev`
Verify in the browser:
1. Home page shows an "Image Privacy" card (image styling), tool count incremented.
2. Opening it routes to `/image-privacy`.
3. Drop a JPEG that has GPS (e.g. an unedited phone photo) → row shows the red "含 GPS 位置" badge with coordinates.
4. Click "清除全部" → row shows "下载"; the downloaded file opens correctly and re-dropping it shows the green "未发现敏感信息" badge.
5. Drop 2+ files → "打包下载 ZIP" appears and produces a valid zip of `*-clean.*` files.

Stop the dev server when done.

- [ ] **Step 7: Commit**

```bash
git add apps/studio/package.json apps/studio/lib/plugin-registry.ts \
  apps/studio/routes/image-privacy.tsx bun.lock
git commit -m "feat(studio): register Image Privacy plugin and route"
```

---

## Self-Review Notes

- **Spec coverage:** FR-001 (Task 5 `SUPPORTED_MIME_TYPES` + Task 7 accept), FR-002/003 (Task 4 `toReport` + Task 7 badges), FR-004 (Tasks 1-3 lossless byte copy + tests asserting image data unchanged), FR-005 (Tasks 1-3 exact marker/chunk sets), FR-006 (Task 7 per-file download + ZIP), FR-007 (Task 6 worker), FR-008 (Task 7 per-item try/catch, `patch`), FR-009 (Task 1 `detectFormat` magic-bytes-first + Task 4 `toReport(null)`), FR-010 (Task 1 manifest + Task 7 copy). NFR-001 (no network anywhere), NFR-004 (Task 5 100MB). SC-001/002 (Task 8 smoke + Task 1-3 byte assertions), SC-003 (no Rust/Wasm), SC-004 (Task 8), SC-005 (lib unit tests across Tasks 1-5).
- **Type consistency:** `MetadataReport`/`RiskLevel` defined in Task 4 and consumed unchanged in Tasks 5/7; `QueueItem`/`buildSummary`/`buildOutputName`/`validateFile` defined in Task 5 and consumed in Task 7; `StripRequestPayload`/`StripResult` defined in Task 6 and consumed in Tasks 6/7; `stripMetadata` signature stable across Tasks 1-3 and 6.
- **Known accepted limitation:** the ZIP button appears when `doneCount > 1`; a single cleaned file uses the per-row download link (by design, not a gap).
