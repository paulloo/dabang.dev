import { describe, expect, it, vi } from "vitest";
import { DEFAULT_OPTIONS } from "./options";
import { convertImage, type ConvertWorkerDeps } from "./worker";

function makeFakeImageData(width: number, height: number): ImageData {
  return {
    width,
    height,
    colorSpace: "srgb",
    data: new Uint8ClampedArray(width * height * 4).fill(255),
  } as ImageData;
}

function makeDeps(): ConvertWorkerDeps {
  return {
    decode: vi.fn(async () => ({
      data: makeFakeImageData(4, 3),
      clamped: false,
      sourceWidth: 4,
      sourceHeight: 3,
    })),
    encodeCanvas: vi.fn(async (_data, format) => {
      if (format === "png") {
        return new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
      }
      return new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    }),
    encodeWebp: vi.fn(
      async () => new Uint8Array([0x52, 0x49, 0x46, 0x46]).buffer,
    ),
    renderIcoFrame: vi.fn(async () => ({
      data: makeFakeImageData(64, 64),
      clamped: false,
    })),
  };
}

describe("convertImage worker", () => {
  const dummyBlob = new Blob([new Uint8Array(16)], { type: "image/png" });

  it("converts to WebP using libwebp encoder with quality", async () => {
    const deps = makeDeps();
    const res = await convertImage(
      {
        file: dummyBlob,
        settings: { ...DEFAULT_OPTIONS, format: "webp", quality: 78 },
      },
      deps,
    );
    expect(deps.encodeWebp).toHaveBeenCalledWith(expect.anything(), {
      quality: 78,
    });
    expect(res.format).toBe("webp");
    expect(res.width).toBe(4);
    expect(res.height).toBe(3);
  });

  it("converts to JPEG with normalized quality and background fill", async () => {
    const deps = makeDeps();
    const res = await convertImage(
      {
        file: dummyBlob,
        settings: {
          ...DEFAULT_OPTIONS,
          format: "jpeg",
          quality: 90,
          background: "#000000",
        },
      },
      deps,
    );
    expect(deps.encodeCanvas).toHaveBeenCalledWith(expect.anything(), "jpeg", {
      quality: 0.9,
      background: "#000000",
    });
    expect(res.format).toBe("jpeg");
  });

  it("converts to PNG losslessly", async () => {
    const deps = makeDeps();
    const res = await convertImage(
      { file: dummyBlob, settings: { ...DEFAULT_OPTIONS, format: "png" } },
      deps,
    );
    expect(deps.encodeCanvas).toHaveBeenCalledWith(expect.anything(), "png");
    expect(res.format).toBe("png");
  });

  it("converts to BMP with BM magic header", async () => {
    const deps = makeDeps();
    const res = await convertImage(
      {
        file: dummyBlob,
        settings: { ...DEFAULT_OPTIONS, format: "bmp", background: "#ffffff" },
      },
      deps,
    );
    expect(res.format).toBe("bmp");
    expect(String.fromCharCode(res.bytes[0]!, res.bytes[1]!)).toBe("BM");
  });

  it("converts to ICO by encoding PNG and wrapping in ICO container", async () => {
    const deps = makeDeps();
    const res = await convertImage(
      {
        file: dummyBlob,
        settings: { ...DEFAULT_OPTIONS, format: "ico", icoSize: 64 },
      },
      deps,
    );
    expect(deps.renderIcoFrame).toHaveBeenCalledWith(dummyBlob, 64);
    expect(res.format).toBe("ico");
    expect(res.width).toBe(64);
    expect(res.height).toBe(64);
    // ICONDIR magic: 00 00 01 00 01 00
    expect(Array.from(res.bytes.slice(0, 6))).toEqual([0, 0, 1, 0, 1, 0]);
  });

  it("throws structured settings error code on invalid settings", async () => {
    const deps = makeDeps();
    await expect(
      convertImage(
        { file: dummyBlob, settings: { ...DEFAULT_OPTIONS, quality: 200 } },
        deps,
      ),
    ).rejects.toThrow("SETTINGS:quality");
  });
});
