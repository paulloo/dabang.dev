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
