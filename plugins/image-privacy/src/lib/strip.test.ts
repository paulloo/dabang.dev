import { describe, expect, it } from "vitest";
import { readExifOrientation, stripMetadata } from "./strip";

// Minimal valid-enough JPEG: SOI + APP1(Exif) + DQT + SOS + scan + EOI.
function makeJpeg(): Uint8Array {
  return new Uint8Array([
    0xff,
    0xd8, // SOI
    0xff,
    0xe1,
    0x00,
    0x08,
    0x45,
    0x78,
    0x69,
    0x66,
    0x00,
    0x00, // APP1 "Exif\0\0"
    0xff,
    0xdb,
    0x00,
    0x04,
    0x11,
    0x22, // DQT (keep)
    0xff,
    0xda,
    0x00,
    0x03,
    0x00, // SOS header
    0xaa,
    0xbb, // scan data
    0xff,
    0xd9, // EOI
  ]);
}

// Same as makeJpeg() but with an extra 0xFF fill byte (JPEG Annex B.1.1.2)
// immediately before the APP1 marker: ... 0xff, 0xff, 0xe1, ...
function makeJpegWithFillByte(): Uint8Array {
  return new Uint8Array([
    0xff,
    0xd8, // SOI
    0xff,
    0xff,
    0xe1,
    0x00,
    0x08,
    0x45,
    0x78,
    0x69,
    0x66,
    0x00,
    0x00, // fill byte + APP1 "Exif\0\0"
    0xff,
    0xdb,
    0x00,
    0x04,
    0x11,
    0x22, // DQT (keep)
    0xff,
    0xda,
    0x00,
    0x03,
    0x00, // SOS header
    0xaa,
    0xbb, // scan data
    0xff,
    0xd9, // EOI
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
    // DQT segment preserved verbatim as a contiguous subsequence
    const dqtBytes = [0xff, 0xdb, 0x00, 0x04, 0x11, 0x22];
    const outArr = Array.from(out);
    let dqtFound = false;
    for (let i = 0; i + dqtBytes.length <= outArr.length; i++) {
      if (dqtBytes.every((b, j) => outArr[i + j] === b)) {
        dqtFound = true;
        break;
      }
    }
    expect(dqtFound).toBe(true);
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
    expect(() =>
      stripMetadata(new Uint8Array([1, 2, 3]), "application/pdf"),
    ).toThrow();
  });

  it("skips JPEG fill bytes (0xFF run) before a marker and stays lossless", () => {
    const withFill = stripMetadata(makeJpegWithFillByte(), "image/jpeg");
    const withoutFill = stripMetadata(makeJpeg(), "image/jpeg");

    // APP1/Exif segment must still be removed
    let hasApp1 = false;
    for (let i = 0; i + 1 < withFill.length; i++) {
      if (withFill[i] === 0xff && withFill[i + 1] === 0xe1) hasApp1 = true;
    }
    expect(hasApp1).toBe(false);

    // Lossless & correct: identical to stripping the fill-free fixture
    expect(Array.from(withFill)).toEqual(Array.from(withoutFill));

    // Still ends with scan data + EOI
    expect(Array.from(withFill.subarray(-4))).toEqual([0xaa, 0xbb, 0xff, 0xd9]);
  });
});

function chunk(type: string, data: number[]): number[] {
  const len = data.length;
  const t = [...type].map((c) => c.charCodeAt(0));
  // 4-byte length (big-endian), type, data, 4-byte CRC (dummy — we don't verify).
  return [
    (len >>> 24) & 0xff,
    (len >>> 16) & 0xff,
    (len >>> 8) & 0xff,
    len & 0xff,
    ...t,
    ...data,
    0x00,
    0x00,
    0x00,
    0x00,
  ];
}

function makePng(): Uint8Array {
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a, // signature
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

// A tEXt chunk header that declares a length running well past the end of
// the buffer, followed by only a couple of garbage/truncated bytes (no CRC).
function makeTruncatedPng(): Uint8Array {
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a, // signature
    ...chunk("IHDR", [1, 2, 3, 4]),
    0x00,
    0x00,
    0x10,
    0x00, // declared length = 4096 (far beyond remaining bytes)
    0x74,
    0x45,
    0x58,
    0x74, // type "tEXt"
    0xaa,
    0xbb, // truncated garbage data, buffer ends abruptly
  ]);
}

describe("stripMetadata (PNG) malformed input", () => {
  it("copies a truncated/garbage-length chunk verbatim instead of corrupting the buffer", () => {
    const input = makeTruncatedPng();
    const out = stripMetadata(input, "image/png");
    // Never fabricate or drop bytes on malformed input: fall back to a
    // verbatim copy of the remainder rather than reading out of bounds.
    expect(Array.from(out)).toEqual(Array.from(input));
  });
});

// A well-formed PNG followed by 3 arbitrary trailing bytes after IEND (not a
// full 8-byte chunk header). Real-world files sometimes carry trailing
// garbage; it must never be silently dropped.
function makePngWithTrailingBytes(): Uint8Array {
  const base = makePng();
  const trailing = [0xde, 0xad, 0xbe];
  const out = new Uint8Array(base.length + trailing.length);
  out.set(base, 0);
  out.set(trailing, base.length);
  return out;
}

describe("stripMetadata (PNG) trailing bytes after IEND", () => {
  it("preserves trailing bytes after IEND instead of dropping them", () => {
    const input = makePngWithTrailingBytes();
    const out = stripMetadata(input, "image/png");
    const text = latin1Decode(out);
    // Metadata chunks still stripped.
    expect(text.includes("tEXt")).toBe(false);
    expect(text.includes("eXIf")).toBe(false);
    // Trailing bytes preserved verbatim at the end of the output.
    expect(Array.from(out.subarray(-3))).toEqual([0xde, 0xad, 0xbe]);
  });
});

function webpChunk(fourcc: string, data: number[]): number[] {
  const size = data.length;
  const cc = [...fourcc].map((c) => c.charCodeAt(0));
  const padded = size % 2 === 1 ? [...data, 0x00] : data;
  return [
    ...cc,
    size & 0xff,
    (size >>> 8) & 0xff,
    (size >>> 16) & 0xff,
    (size >>> 24) & 0xff, // LE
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
    0x52,
    0x49,
    0x46,
    0x46, // RIFF
    riffSize & 0xff,
    (riffSize >>> 8) & 0xff,
    (riffSize >>> 16) & 0xff,
    (riffSize >>> 24) & 0xff,
    0x57,
    0x45,
    0x42,
    0x50, // WEBP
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
    const riffSize = out[4] | (out[5] << 8) | (out[6] << 16) | (out[7] << 24);
    expect(riffSize >>> 0).toBe(out.length - 8);
  });
});

describe("stripMetadata (JPEG) orientation & color fidelity", () => {
  // Little-endian EXIF with Orientation=6 plus a GPS-ish extra tag (0x8825).
  function exifApp1(orientation: number): number[] {
    const payload = [
      0x45,
      0x78,
      0x69,
      0x66,
      0x00,
      0x00,
      0x49,
      0x49,
      0x2a,
      0x00,
      0x08,
      0x00,
      0x00,
      0x00,
      0x02,
      0x00,
      0x12,
      0x01,
      0x03,
      0x00,
      0x01,
      0x00,
      0x00,
      0x00,
      orientation,
      0x00,
      0x00,
      0x00,
      0x25,
      0x88,
      0x04,
      0x00,
      0x01,
      0x00,
      0x00,
      0x00,
      0x99,
      0x99,
      0x00,
      0x00,
      0x00,
      0x00,
      0x00,
      0x00,
    ];
    const len = payload.length + 2;
    return [0xff, 0xe1, len >> 8, len & 0xff, ...payload];
  }
  const icc = [
    0xff,
    0xe2,
    0x00,
    0x10,
    ...[..."ICC_PROFILE"].map((c) => c.charCodeAt(0)),
    0x00,
    0x01,
    0x01,
  ];
  const tail = [0xff, 0xda, 0x00, 0x03, 0x00, 0xaa, 0xbb, 0xff, 0xd9];

  it("keeps only the Orientation tag so portrait photos are not rotated", () => {
    const input = new Uint8Array([0xff, 0xd8, ...exifApp1(6), ...tail]);
    const out = stripMetadata(input, "image/jpeg");
    const app1 = out.indexOf(0xe1, 2);
    expect(out[app1 - 1]).toBe(0xff);
    // The rebuilt EXIF carries orientation 6 but not the 0x8825 GPS pointer.
    expect(Array.from(out)).not.toContain(0x88);
    expect(readOrientationFromOutput(out)).toBe(6);
    // Idempotent.
    expect(Array.from(stripMetadata(out, "image/jpeg"))).toEqual(
      Array.from(out),
    );
  });

  it("drops EXIF entirely when orientation is normal (1)", () => {
    const out = stripMetadata(
      new Uint8Array([0xff, 0xd8, ...exifApp1(1), ...tail]),
      "image/jpeg",
    );
    expect(Array.from(out)).toEqual([0xff, 0xd8, ...tail]);
  });

  it("preserves ICC color profiles", () => {
    const out = stripMetadata(
      new Uint8Array([0xff, 0xd8, ...icc, ...tail]),
      "image/jpeg",
    );
    expect(Array.from(out)).toEqual([0xff, 0xd8, ...icc, ...tail]);
  });

  function readOrientationFromOutput(bytes: Uint8Array): number | null {
    const start = bytes.indexOf(0xe1, 2);
    return readExifOrientation(bytes.subarray(start + 3));
  }
});

describe("stripMetadata (WebP) VP8X flags", () => {
  it("clears EXIF/XMP flags once those chunks are removed", () => {
    const body = [
      ...webpChunk("VP8X", [0x0c | 0x10, 0, 0, 0, 0, 0, 0, 0, 0, 0]), // EXIF+XMP+alpha
      ...webpChunk("VP8L", [0x2f, 0x00, 0x00, 0x00]),
      ...webpChunk("EXIF", [1, 2]),
      ...webpChunk("XMP ", [3, 4]),
    ];
    const riffSize = 4 + body.length;
    const input = new Uint8Array([
      0x52,
      0x49,
      0x46,
      0x46,
      riffSize & 0xff,
      (riffSize >>> 8) & 0xff,
      (riffSize >>> 16) & 0xff,
      (riffSize >>> 24) & 0xff,
      0x57,
      0x45,
      0x42,
      0x50,
      ...body,
    ]);
    const out = stripMetadata(input, "image/webp");
    // VP8X payload starts at 12 (RIFF hdr) + 8 (chunk hdr).
    expect(out[20]! & 0x0c).toBe(0);
    expect(out[20]! & 0x10).toBe(0x10); // alpha flag untouched
  });
});

// A chunk header declaring a size well past the end of the buffer, followed
// by only a couple of garbage/truncated bytes (no complete chunk body).
function makeTruncatedWebp(): Uint8Array {
  const body = [
    ...webpChunk("VP8L", [0x2f, 0x00, 0x00, 0x00]), // keep (valid chunk)
    0x45,
    0x58,
    0x49,
    0x46, // fourcc "EXIF"
    0x00,
    0x10,
    0x00,
    0x00, // declared size = 4096 (LE), far beyond remaining bytes
    0xaa,
    0xbb, // truncated garbage data, buffer ends abruptly
  ];
  const riffSize = 4 + body.length; // "WEBP" + body
  return new Uint8Array([
    0x52,
    0x49,
    0x46,
    0x46, // RIFF
    riffSize & 0xff,
    (riffSize >>> 8) & 0xff,
    (riffSize >>> 16) & 0xff,
    (riffSize >>> 24) & 0xff,
    0x57,
    0x45,
    0x42,
    0x50, // WEBP
    ...body,
  ]);
}

describe("stripMetadata (WebP) malformed input", () => {
  it("copies a truncated/garbage-size chunk verbatim instead of corrupting the buffer", () => {
    const input = makeTruncatedWebp();
    const out = stripMetadata(input, "image/webp");
    // Never fabricate or drop bytes on malformed input, even for a chunk
    // fourcc that would normally be stripped (EXIF): fall back to a
    // verbatim copy of the remainder rather than reading out of bounds.
    expect(Array.from(out)).toEqual(Array.from(input));
  });
});

// A well-formed WebP followed by 3 arbitrary trailing bytes (fewer than a
// full 8-byte chunk header). Trailing garbage after the last chunk must be
// preserved, not dropped, even though it changes the recomputed RIFF size.
function makeWebpWithTrailingBytes(): Uint8Array {
  const base = makeWebp();
  const trailing = [0xca, 0xfe, 0x00];
  const out = new Uint8Array(base.length + trailing.length);
  out.set(base, 0);
  out.set(trailing, base.length);
  return out;
}

describe("stripMetadata (WebP) trailing bytes after last chunk", () => {
  it("preserves trailing bytes and keeps the RIFF size consistent with output length", () => {
    const input = makeWebpWithTrailingBytes();
    const out = stripMetadata(input, "image/webp");
    // Trailing bytes preserved verbatim at the end of the output.
    expect(Array.from(out.subarray(-3))).toEqual([0xca, 0xfe, 0x00]);
    // RIFF size field must still equal total length - 8, even though it now
    // includes the trailing bytes.
    const riffSize = out[4] | (out[5] << 8) | (out[6] << 16) | (out[7] << 24);
    expect(riffSize >>> 0).toBe(out.length - 8);
  });
});
