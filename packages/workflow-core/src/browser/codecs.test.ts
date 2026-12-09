import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createBrowserCodecs, type CodecDeps } from "./codecs";

const pixels = {
  data: new Uint8ClampedArray(16) as Uint8ClampedArray<ArrayBuffer>,
  width: 2,
  height: 2,
};

function deps() {
  return {
    decode: vi.fn<CodecDeps["decode"]>(async () => ({
      data: pixels as unknown as ImageData,
      clamped: true,
      sourceWidth: 2,
      sourceHeight: 2,
    })),
    encodeCanvas: vi.fn<CodecDeps["encodeCanvas"]>(
      async () => new Uint8Array(3),
    ),
    encodeWebp: vi.fn<CodecDeps["encodeWebp"]>(async () => new ArrayBuffer(5)),
  };
}

describe("createBrowserCodecs", () => {
  beforeAll(() => {
    // happy-dom has no ImageData constructor; a structural stand-in is enough for routing.
    vi.stubGlobal(
      "ImageData",
      class {
        constructor(
          public data: Uint8ClampedArray,
          public width: number,
          public height: number,
        ) {}
      },
    );
  });

  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it("decodes through a typed Blob", async () => {
    const d = deps();
    const out = await createBrowserCodecs(d).decode(
      new Uint8Array([1, 2]),
      "image/png",
    );
    const blob = d.decode.mock.calls[0]![0] as Blob;
    expect(blob.type).toBe("image/png");
    expect(out).toMatchObject({
      clamped: true,
      pixels: { width: 2, height: 2 },
    });
  });

  it("encodes JPEG on canvas with the background", async () => {
    const d = deps();
    await createBrowserCodecs(d).encode(pixels, "jpeg", {
      quality: 0.8,
      background: "#ffffff",
    });
    expect(d.encodeCanvas).toHaveBeenCalledWith(expect.anything(), "jpeg", {
      quality: 0.8,
      background: "#ffffff",
    });
  });

  it("encodes PNG on canvas without a background (keeps alpha)", async () => {
    const d = deps();
    await createBrowserCodecs(d).encode(pixels, "png", {
      quality: 1,
      background: "#ffffff",
    });
    expect(d.encodeCanvas).toHaveBeenCalledWith(expect.anything(), "png", {
      quality: 1,
    });
  });

  it("encodes WebP with jsquash on a 0–100 scale", async () => {
    const d = deps();
    const out = await createBrowserCodecs(d).encode(pixels, "webp", {
      quality: 0.85,
      background: "#ffffff",
    });
    expect(d.encodeWebp).toHaveBeenCalledWith(expect.anything(), {
      quality: 85,
    });
    expect(out.byteLength).toBe(5);
  });
});
