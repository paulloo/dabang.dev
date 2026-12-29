// Lossless metadata stripping by byte-segment surgery. No re-encode: the image
// data bytes are copied verbatim, only metadata segments/chunks are dropped.

type Range = [start: number, end: number];
/** Either a verbatim byte range of the input or freshly synthesized bytes. */
type Piece = Range | Uint8Array;

function assemble(input: Uint8Array, pieces: Piece[]): Uint8Array {
  let total = 0;
  for (const p of pieces)
    total += p instanceof Uint8Array ? p.length : p[1] - p[0];
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of pieces) {
    if (p instanceof Uint8Array) {
      out.set(p, offset);
      offset += p.length;
    } else {
      out.set(input.subarray(p[0], p[1]), offset);
      offset += p[1] - p[0];
    }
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

/**
 * Reads the EXIF Orientation tag (0x0112) from an APP1 payload (bytes after the
 * 2-byte length). Returns null when absent or malformed.
 */
export function readExifOrientation(payload: Uint8Array): number | null {
  if (
    payload.length < 14 ||
    latin1.decode(payload.subarray(0, 6)) !== "Exif\0\0"
  ) {
    return null;
  }
  const tiff = payload.subarray(6);
  const le = tiff[0] === 0x49 && tiff[1] === 0x49;
  const be = tiff[0] === 0x4d && tiff[1] === 0x4d;
  if (!le && !be) return null;
  const u16 = (o: number) =>
    o + 2 > tiff.length
      ? -1
      : le
        ? tiff[o]! | (tiff[o + 1]! << 8)
        : (tiff[o]! << 8) | tiff[o + 1]!;
  const u32 = (o: number) =>
    o + 4 > tiff.length
      ? -1
      : le
        ? (tiff[o]! |
            (tiff[o + 1]! << 8) |
            (tiff[o + 2]! << 16) |
            (tiff[o + 3]! << 24)) >>>
          0
        : ((tiff[o]! << 24) |
            (tiff[o + 1]! << 16) |
            (tiff[o + 2]! << 8) |
            tiff[o + 3]!) >>>
          0;
  if (u16(2) !== 42) return null;
  const ifd = u32(4);
  if (ifd < 8) return null;
  const count = u16(ifd);
  if (count < 0 || count > 512) return null;
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (u16(entry) === 0x0112 && u16(entry + 2) === 3) {
      const value = u16(entry + 8);
      return value >= 1 && value <= 8 ? value : null;
    }
  }
  return null;
}

/** A 36-byte APP1 segment carrying only the Orientation tag (no GPS, device, dates). */
function minimalOrientationApp1(orientation: number): Uint8Array {
  const payload = [
    0x45,
    0x78,
    0x69,
    0x66,
    0x00,
    0x00, // "Exif\0\0"
    0x4d,
    0x4d,
    0x00,
    0x2a,
    0x00,
    0x00,
    0x00,
    0x08, // big-endian TIFF header, IFD0 @ 8
    0x00,
    0x01, // 1 entry
    0x01,
    0x12,
    0x00,
    0x03,
    0x00,
    0x00,
    0x00,
    0x01,
    0x00,
    orientation,
    0x00,
    0x00, // Orientation SHORT
    0x00,
    0x00,
    0x00,
    0x00, // no next IFD
  ];
  const len = payload.length + 2;
  return new Uint8Array([
    0xff,
    0xe1,
    (len >> 8) & 0xff,
    len & 0xff,
    ...payload,
  ]);
}

function isIccProfileSegment(
  input: Uint8Array,
  payloadStart: number,
  end: number,
): boolean {
  return (
    end - payloadStart >= 12 &&
    latin1.decode(input.subarray(payloadStart, payloadStart + 12)) ===
      "ICC_PROFILE\0"
  );
}

function stripJpeg(input: Uint8Array): Uint8Array {
  if (input[0] !== 0xff || input[1] !== 0xd8) throw new Error("Not a JPEG");
  const ranges: Piece[] = [[0, 2]]; // SOI
  let orientationEmitted = false;
  let i = 2;
  while (i < input.length) {
    if (input[i] !== 0xff) {
      // Malformed stream; copy the rest verbatim to stay lossless.
      ranges.push([i, input.length]);
      break;
    }
    // JPEG Annex B.1.1.2 permits one or more 0xFF fill bytes before a marker
    // code. Skip the run so `markerPos` is the FF byte immediately paired
    // with the marker code (fill bytes stay part of [i, markerPos)).
    let markerPos = i;
    while (markerPos + 1 < input.length && input[markerPos + 1] === 0xff) {
      markerPos++;
    }
    if (markerPos + 1 >= input.length) {
      // Trailing fill byte(s) with no marker code following; malformed
      // stream. Never fabricate or drop bytes: copy remainder verbatim.
      ranges.push([i, input.length]);
      break;
    }
    const marker = input[markerPos + 1];
    if (marker === 0xda) {
      // Start of Scan: entropy-coded data runs to EOI; copy remainder
      // verbatim, including any fill bytes immediately preceding it.
      ranges.push([i, input.length]);
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      // Standalone markers (TEM, RSTn): no length payload. Keep any
      // preceding fill bytes together with the marker.
      ranges.push([i, markerPos + 2]);
      i = markerPos + 2;
      continue;
    }
    if (markerPos + 3 >= input.length) {
      // Not enough bytes left for a length field; malformed stream. Copy
      // remainder verbatim rather than reading past the end.
      ranges.push([i, input.length]);
      break;
    }
    const length = (input[markerPos + 2] << 8) | input[markerPos + 3]; // includes these 2 bytes
    const segmentEnd = markerPos + 2 + length;
    if (segmentEnd > input.length) {
      // Garbage/malformed length: never drop or fabricate bytes when in
      // doubt. Copy the remainder verbatim and stop.
      ranges.push([i, input.length]);
      break;
    }
    // Kept/standalone segments retain their fill bytes; dropped segments
    // (APP1-15, COM) drop the fill bytes right along with the segment.
    if (!JPEG_DROP_MARKERS.has(marker)) {
      ranges.push([i, segmentEnd]);
    } else if (
      marker === 0xe2 &&
      isIccProfileSegment(input, markerPos + 4, segmentEnd)
    ) {
      // ICC color profiles are not personal data; dropping them shifts colors
      // on Display P3 / Adobe RGB photos.
      ranges.push([i, segmentEnd]);
    } else if (marker === 0xe1 && !orientationEmitted) {
      // Without Orientation, portrait phone photos render sideways. Keep only
      // that single tag in a freshly built EXIF block.
      const orientation = readExifOrientation(
        input.subarray(markerPos + 4, segmentEnd),
      );
      if (orientation !== null && orientation !== 1) {
        ranges.push(minimalOrientationApp1(orientation));
        orientationEmitted = true;
      }
    }
    i = segmentEnd;
  }
  return assemble(input, ranges);
}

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
    if (chunkEnd > input.length) {
      // Garbage/malformed length: never drop or fabricate bytes when in
      // doubt. Copy the remainder verbatim and stop.
      ranges.push([i, input.length]);
      i = input.length;
      break;
    }
    if (!PNG_DROP_CHUNKS.has(type)) ranges.push([i, chunkEnd]);
    i = chunkEnd;
    if (type === "IEND") break;
  }
  // Any bytes left over — whether the loop ran out of header room or broke
  // on IEND with trailing garbage still present — must be preserved
  // verbatim rather than silently dropped.
  if (i < input.length) ranges.push([i, input.length]);
  return assemble(input, ranges);
}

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
    if (chunkEnd > input.length) {
      // Garbage/malformed size: never drop or fabricate bytes when in
      // doubt. Copy the remainder verbatim and stop.
      bodyRanges.push([i, input.length]);
      i = input.length;
      break;
    }
    if (!WEBP_DROP_CHUNKS.has(fourcc)) bodyRanges.push([i, chunkEnd]);
    i = chunkEnd;
  }
  // Any bytes left over (fewer than a full 8-byte chunk header) must be
  // preserved verbatim rather than silently dropped. This runs before the
  // RIFF size is recomputed below, so the size still tracks output length.
  if (i < input.length) bodyRanges.push([i, input.length]);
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
    // VP8X advertises EXIF (0x08) / XMP (0x04) chunks in its flags byte; those
    // chunks are gone, so clear the bits to keep the file spec-valid.
    if (e - s >= 9 && latin1.decode(input.subarray(s, s + 4)) === "VP8X") {
      out[offset + 8] = out[offset + 8]! & ~0x0c;
    }
    offset += e - s;
  }
  return out;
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
      return stripPng(input);
    case "webp":
      return stripWebp(input);
    default:
      throw new Error(`Unsupported format: ${mime || "unknown"}`);
  }
}
