import { describe, expect, it } from "vitest";
import { computeIcoLayout, encodeBmp, wrapPngAsIco } from "./encoders";

describe("encodeBmp", () => {
  it("writes a valid 24-bit BMP header with 4-byte row padding and bottom-up BGR pixels", () => {
    // 1x2 image: top pixel = opaque red (255, 0, 0), bottom pixel = transparent
    const pixels = {
      width: 1,
      height: 2,
      data: new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 0]),
    };

    const bmp = encodeBmp(pixels, "#102030");
    const view = new DataView(bmp.buffer);

    // 54 header + 2 rows * 4 padded bytes = 62 bytes
    expect(bmp.byteLength).toBe(62);
    expect(String.fromCharCode(bmp[0]!, bmp[1]!)).toBe("BM");
    expect(view.getUint32(2, true)).toBe(62);
    expect(view.getUint32(10, true)).toBe(54);
    expect(view.getInt32(18, true)).toBe(1);
    expect(view.getInt32(22, true)).toBe(2);
    expect(view.getUint16(28, true)).toBe(24);

    // Row 0 in BMP is bottom row (transparent -> composited onto #102030 => B=0x30, G=0x20, R=0x10)
    expect(Array.from(bmp.slice(54, 58))).toEqual([0x30, 0x20, 0x10, 0]);
    // Row 1 in BMP is top row (opaque red => B=0, G=0, R=255)
    expect(Array.from(bmp.slice(58, 62))).toEqual([0, 0, 255, 0]);
  });

  it("blends semi-transparent pixels onto the chosen background", () => {
    // 50% alpha black over white -> mid-gray (~128)
    const pixels = {
      width: 1,
      height: 1,
      data: new Uint8ClampedArray([0, 0, 0, 128]),
    };
    const bmp = encodeBmp(pixels, "#ffffff");
    expect(bmp[54]).toBe(127);
    expect(bmp[55]).toBe(127);
    expect(bmp[56]).toBe(127);
  });
});

describe("computeIcoLayout", () => {
  it("preserves small dimensions when targetSize is 0 (auto)", () => {
    expect(computeIcoLayout(120, 80, 0)).toEqual({
      canvasWidth: 120,
      canvasHeight: 80,
      drawWidth: 120,
      drawHeight: 80,
      offsetX: 0,
      offsetY: 0,
    });
  });

  it("caps longest side to 256px proportionally in auto mode", () => {
    expect(computeIcoLayout(1024, 512, 0)).toEqual({
      canvasWidth: 256,
      canvasHeight: 128,
      drawWidth: 256,
      drawHeight: 128,
      offsetX: 0,
      offsetY: 0,
    });
  });

  it("centers non-square images inside a fixed square canvas", () => {
    expect(computeIcoLayout(200, 100, 64)).toEqual({
      canvasWidth: 64,
      canvasHeight: 64,
      drawWidth: 64,
      drawHeight: 32,
      offsetX: 0,
      offsetY: 16,
    });
  });
});

describe("wrapPngAsIco", () => {
  it("writes a valid PNG-in-ICO header and encodes 256 as 0", () => {
    const fakePng = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]);
    const ico = wrapPngAsIco(fakePng, 256, 128);
    const view = new DataView(ico.buffer);

    expect(ico.byteLength).toBe(22 + fakePng.byteLength);
    expect(view.getUint16(0, true)).toBe(0); // reserved
    expect(view.getUint16(2, true)).toBe(1); // ICO type
    expect(view.getUint16(4, true)).toBe(1); // 1 image
    expect(ico[6]).toBe(0); // 256 encoded as 0
    expect(ico[7]).toBe(128);
    expect(view.getUint16(12, true)).toBe(32); // 32 bpp
    expect(view.getUint32(14, true)).toBe(fakePng.byteLength);
    expect(view.getUint32(18, true)).toBe(22);
    expect(Array.from(ico.slice(22))).toEqual(Array.from(fakePng));
  });

  it("rejects out-of-range dimensions", () => {
    expect(() => wrapPngAsIco(new Uint8Array([1, 2, 3]), 257, 64)).toThrow();
    expect(() => wrapPngAsIco(new Uint8Array([]), 32, 32)).toThrow();
  });
});
