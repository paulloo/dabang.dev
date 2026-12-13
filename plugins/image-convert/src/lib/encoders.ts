/**
 * @file Pure-TypeScript binary encoders for BMP and ICO.
 *
 * Browsers natively encode PNG and JPEG via OffscreenCanvas, and libwebp
 * handles WebP everywhere (including Safari). BMP and ICO are simple container
 * formats that we encode directly so all five targets work offline in every
 * browser with zero extra runtime dependencies.
 */
import { MAX_ICO_SIDE, parseHexColor, type IcoSize } from "./convert-formats";

export type PixelBuffer = {
  width: number;
  height: number;
  data: Uint8ClampedArray;
};

/**
 * Encodes RGBA pixels into an uncompressed 24-bit Windows BMP (BI_RGB).
 * Transparent pixels are alpha-composited onto `backgroundHex`.
 */
export function encodeBmp(
  pixels: PixelBuffer,
  backgroundHex: string = "#ffffff",
): Uint8Array<ArrayBuffer> {
  const { width, height, data } = pixels;
  if (width <= 0 || height <= 0 || data.length < width * height * 4) {
    throw new Error("Invalid pixel buffer for BMP encoding.");
  }

  const bg = parseHexColor(backgroundHex);
  const rowStride = Math.ceil((width * 3) / 4) * 4;
  const pixelArraySize = rowStride * height;
  const headerSize = 14 + 40;
  const fileSize = headerSize + pixelArraySize;

  const buffer = new ArrayBuffer(fileSize);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // BITMAPFILEHEADER (14 bytes)
  bytes[0] = 0x42; // 'B'
  bytes[1] = 0x4d; // 'M'
  view.setUint32(2, fileSize, true);
  view.setUint16(6, 0, true);
  view.setUint16(8, 0, true);
  view.setUint32(10, headerSize, true);

  // BITMAPINFOHEADER (40 bytes)
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true); // positive height = bottom-up rows
  view.setUint16(26, 1, true); // planes
  view.setUint16(28, 24, true); // bits per pixel
  view.setUint32(30, 0, true); // BI_RGB (uncompressed)
  view.setUint32(34, pixelArraySize, true);
  view.setInt32(38, 2835, true); // 72 DPI horizontal
  view.setInt32(42, 2835, true); // 72 DPI vertical
  view.setUint32(46, 0, true);
  view.setUint32(50, 0, true);

  // Pixel data (BGR order, bottom-up, 4-byte padded rows)
  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * width * 4;
    const dstRow = headerSize + y * rowStride;
    for (let x = 0; x < width; x++) {
      const si = srcRow + x * 4;
      const di = dstRow + x * 3;
      const a = data[si + 3]!;
      if (a === 255) {
        bytes[di] = data[si + 2]!;
        bytes[di + 1] = data[si + 1]!;
        bytes[di + 2] = data[si]!;
      } else if (a === 0) {
        bytes[di] = bg.b;
        bytes[di + 1] = bg.g;
        bytes[di + 2] = bg.r;
      } else {
        const inv = 255 - a;
        bytes[di] = Math.round((data[si + 2]! * a + bg.b * inv) / 255);
        bytes[di + 1] = Math.round((data[si + 1]! * a + bg.g * inv) / 255);
        bytes[di + 2] = Math.round((data[si]! * a + bg.r * inv) / 255);
      }
    }
  }

  return bytes;
}

export type IcoLayout = {
  canvasWidth: number;
  canvasHeight: number;
  drawWidth: number;
  drawHeight: number;
  offsetX: number;
  offsetY: number;
};

/**
 * Computes target canvas and draw rectangle for an ICO output.
 * - When `targetSize === 0` (Auto), keeps the source aspect ratio and caps the
 *   longest side at 256px (the ICO format limit).
 * - When `targetSize > 0` (e.g. 32 or 64), produces an exact square icon with
 *   the image proportionally centered on a transparent canvas.
 */
export function computeIcoLayout(
  sourceWidth: number,
  sourceHeight: number,
  targetSize: IcoSize,
): IcoLayout {
  if (sourceWidth <= 0 || sourceHeight <= 0) {
    throw new Error("Invalid source dimensions for ICO layout.");
  }

  if (targetSize === 0) {
    const longest = Math.max(sourceWidth, sourceHeight);
    const scale = longest > MAX_ICO_SIDE ? MAX_ICO_SIDE / longest : 1;
    const width = Math.max(
      1,
      Math.min(MAX_ICO_SIDE, Math.round(sourceWidth * scale)),
    );
    const height = Math.max(
      1,
      Math.min(MAX_ICO_SIDE, Math.round(sourceHeight * scale)),
    );
    return {
      canvasWidth: width,
      canvasHeight: height,
      drawWidth: width,
      drawHeight: height,
      offsetX: 0,
      offsetY: 0,
    };
  }

  const scale = targetSize / Math.max(sourceWidth, sourceHeight);
  const drawWidth = Math.max(
    1,
    Math.min(targetSize, Math.round(sourceWidth * scale)),
  );
  const drawHeight = Math.max(
    1,
    Math.min(targetSize, Math.round(sourceHeight * scale)),
  );
  return {
    canvasWidth: targetSize,
    canvasHeight: targetSize,
    drawWidth,
    drawHeight,
    offsetX: Math.floor((targetSize - drawWidth) / 2),
    offsetY: Math.floor((targetSize - drawHeight) / 2),
  };
}

/**
 * Wraps PNG-encoded bytes in a standard single-image Windows ICO container.
 * PNG-in-ICO is supported by Windows Vista+, macOS, Linux, and all browsers.
 */
export function wrapPngAsIco(
  pngBytes: Uint8Array,
  width: number,
  height: number,
): Uint8Array<ArrayBuffer> {
  if (pngBytes.byteLength === 0) {
    throw new Error("Empty PNG payload for ICO container.");
  }
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    width > MAX_ICO_SIDE ||
    height < 1 ||
    height > MAX_ICO_SIDE
  ) {
    throw new Error("ICO dimensions must be integers between 1 and 256.");
  }

  const headerSize = 6 + 16;
  const buffer = new ArrayBuffer(headerSize + pngBytes.byteLength);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  // ICONDIR (6 bytes)
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // type = 1 (ICO)
  view.setUint16(4, 1, true); // image count = 1

  // ICONDIRENTRY (16 bytes)
  bytes[6] = width === MAX_ICO_SIDE ? 0 : width;
  bytes[7] = height === MAX_ICO_SIDE ? 0 : height;
  bytes[8] = 0; // color palette count
  bytes[9] = 0; // reserved
  view.setUint16(10, 1, true); // color planes
  view.setUint16(12, 32, true); // bits per pixel (RGBA)
  view.setUint32(14, pngBytes.byteLength, true);
  view.setUint32(18, headerSize, true);

  bytes.set(pngBytes, headerSize);
  return bytes;
}
