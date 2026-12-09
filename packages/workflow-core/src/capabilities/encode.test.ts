import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { codeOf } from "../errors";
import {
  fakeCodecs,
  fakePixels,
  fakeResources,
  imageValue,
} from "../test-support/fakes";
import { decodeCapability } from "./decode";
import { encodeCapability, encodeWithLimit } from "./encode";

const ctx = (codecs = fakeCodecs()) => ({
  signal: new AbortController().signal,
  resources: fakeResources({ codecs }),
});

describe("encodeWithLimit", () => {
  const sized = (bytesAtFull: number) => async (q: number) =>
    new Uint8Array(Math.round(bytesAtFull * q));

  it("returns the first attempt when there is no limit", async () => {
    expect(
      (await encodeWithLimit(sized(1000), 0.9, undefined, true)).byteLength,
    ).toBe(900);
  });

  it("steps quality down by 0.05 until it fits", async () => {
    const attempts: number[] = [];
    const out = await encodeWithLimit(
      async (q) => {
        attempts.push(q);
        return new Uint8Array(Math.round(1000 * q));
      },
      0.9,
      760,
      true,
    );
    expect(out.byteLength).toBeLessThanOrEqual(760);
    expect(attempts).toEqual([0.9, 0.85, 0.8, 0.75]);
  });

  it("reaches the 0.5 floor without floating-point drift", async () => {
    const attempts: number[] = [];
    const out = await encodeWithLimit(
      async (q) => {
        attempts.push(q);
        return new Uint8Array(Math.round(1000 * q));
      },
      0.9,
      500,
      true,
    );
    expect(out.byteLength).toBe(500);
    expect(attempts).toEqual([0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5]);
  });

  it("fails with size_limit_unreachable below the minimum quality", async () => {
    await expect(
      encodeWithLimit(sized(1000), 0.9, 100, true),
    ).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "size_limit_unreachable",
    );
  });

  it("tries quality-unaware formats exactly once", async () => {
    let calls = 0;
    await expect(
      encodeWithLimit(
        async () => {
          calls += 1;
          return new Uint8Array(1000);
        },
        0.9,
        10,
        false,
      ),
    ).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "size_limit_unreachable",
    );
    expect(calls).toBe(1);
  });
});

describe("image.encode", () => {
  it("encodes JPEG with #FFFFFF background flatten and renames the file", async () => {
    const codecs = fakeCodecs();
    const out = await encodeCapability.run(
      imageValue(10, 10),
      { format: "jpeg", quality: 0.9, background: "#ffffff" },
      ctx(codecs),
    );
    expect(out).toMatchObject({
      kind: "bytes",
      name: "photo.jpg",
      mime: "image/jpeg",
    });
    expect(codecs.encodeCalls[0]).toEqual({
      format: "jpeg",
      quality: 0.9,
      background: "#ffffff",
    });
  });

  it.each([
    ["png", "image/png", "photo.png"],
    ["webp", "image/webp", "photo.webp"],
  ] as const)("%s output", async (format, mime, name) => {
    const out = await encodeCapability.run(
      imageValue(10, 10),
      { format, quality: 0.9, background: "#ffffff" },
      ctx(),
    );
    expect(out).toMatchObject({ mime, name });
  });

  it("shrinks JPEG quality from 0.9 step 0.05 to satisfy maxBytes", async () => {
    const codecs = fakeCodecs({ bytesAtFull: 1000 });
    const out = await encodeCapability.run(
      imageValue(10, 10),
      { format: "jpeg", quality: 0.9, background: "#ffffff", maxBytes: 750 },
      ctx(codecs),
    );
    expect(out.kind === "bytes" && out.data.byteLength).toBeLessThanOrEqual(
      750,
    );
    expect(codecs.encodeCalls.map((c) => c.quality)).toEqual([
      0.9, 0.85, 0.8, 0.75,
    ]);
  });

  it("PNG with an unreachable maxBytes fails fast", async () => {
    const codecs = fakeCodecs({ bytesAtFull: 5000 });
    await expect(
      encodeCapability.run(
        imageValue(10, 10),
        { format: "png", quality: 1, background: "#ffffff", maxBytes: 100 },
        ctx(codecs),
      ),
    ).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "size_limit_unreachable",
    );
    expect(codecs.encodeCalls).toHaveLength(1);
  });

  it("re-encodes strictly from pixels so source EXIF metadata is stripped", async () => {
    // Minimal JPEG with an APP1 Exif segment (0xFF 0xE1 ... "Exif\0\0").
    const jpegWithExif = new Uint8Array([
      0xff, 0xd8, 0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
      0xff, 0xd9,
    ]);
    const cleanEncodedBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    const pixels = fakePixels(100, 100);
    const encodeSpy = vi.fn(async () => cleanEncodedBytes);
    const resources = fakeResources({
      codecs: {
        decode: async () => ({ pixels, clamped: false }),
        encode: encodeSpy,
      },
    });
    const runCtx = { signal: new AbortController().signal, resources };
    const decoded = await decodeCapability.run(
      {
        kind: "bytes",
        name: "camera.jpg",
        mime: "image/jpeg",
        data: jpegWithExif,
      },
      {},
      runCtx,
    );
    expect(decoded.kind).toBe("image");
    if (decoded.kind !== "image") return;
    const encoded = await encodeCapability.run(
      decoded,
      { format: "jpeg", quality: 0.9, background: "#ffffff" },
      runCtx,
    );
    expect(encodeSpy).toHaveBeenCalledTimes(1);
    expect(encodeSpy).toHaveBeenCalledWith(pixels, "jpeg", {
      quality: 0.9,
      background: "#ffffff",
    });
    expect(encoded.kind === "bytes" && encoded.data).toEqual(cleanEncodedBytes);
  });

  it("exports JSON Schema and rejects quality below 0.5", () => {
    expect(() => z.toJSONSchema(encodeCapability.optionsSchema)).not.toThrow();
    expect(
      encodeCapability.optionsSchema.safeParse({
        format: "jpeg",
        quality: 0.4,
        background: "#ffffff",
      }).success,
    ).toBe(false);
  });
});
