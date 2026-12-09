import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  fakeRaster,
  fakeResources,
  imageValue,
  pixelRaster,
  solidPixels,
} from "../test-support/fakes";
import { fitCapability } from "./fit";

const ctx = (raster = fakeRaster()) => ({
  signal: new AbortController().signal,
  resources: fakeResources({ raster }),
});

describe("image.fit", () => {
  it("composes with the plan and a white background", async () => {
    const raster = fakeRaster();
    const out = await fitCapability.run(
      imageValue(3000, 2000),
      { aspect: "1:1", mode: "contain", background: "#ffffff", marginPct: 0 },
      ctx(raster),
    );
    expect(
      out.kind === "image" && [out.pixels.width, out.pixels.height],
    ).toEqual([3000, 3000]);
    expect(raster.calls[0]).toMatchObject({
      background: "#ffffff",
      drawRect: { y: 500 },
    });
  });

  it("fills contain padding corners with the exact background colour and preserves subject centre", async () => {
    const input = {
      kind: "image" as const,
      name: "box.png",
      pixels: solidPixels(10, 10, [20, 40, 60, 255]),
      upscaleSkipped: false,
    };
    const out = await fitCapability.run(
      input,
      { aspect: "1:1", mode: "contain", background: "#ffffff", marginPct: 10 },
      {
        signal: new AbortController().signal,
        resources: fakeResources({ raster: pixelRaster() }),
      },
    );
    expect(out.kind).toBe("image");
    if (out.kind !== "image") return;
    // 10 / 0.8 = 12.5 -> 13; margin around 10x10 puts (0, 0) in padding and (6, 6) inside subject.
    expect([out.pixels.width, out.pixels.height]).toEqual([13, 13]);
    expect(Array.from(out.pixels.data.slice(0, 4))).toEqual([
      255, 255, 255, 255,
    ]);
    const center = (6 * out.pixels.width + 6) * 4;
    expect(Array.from(out.pixels.data.slice(center, center + 4))).toEqual([
      20, 40, 60, 255,
    ]);
  });

  it("passes null background for transparent and leaves corner transparent", async () => {
    const raster = fakeRaster();
    await fitCapability.run(
      imageValue(100, 100),
      {
        aspect: "1:1",
        mode: "contain",
        background: "transparent",
        marginPct: 0,
      },
      ctx(raster),
    );
    expect(raster.calls[0]?.background).toBeNull();

    const out = await fitCapability.run(
      {
        kind: "image",
        name: "box.png",
        pixels: solidPixels(10, 10, [200, 100, 50, 255]),
        upscaleSkipped: false,
      },
      {
        aspect: "1:1",
        mode: "contain",
        background: "transparent",
        marginPct: 10,
      },
      {
        signal: new AbortController().signal,
        resources: fakeResources({ raster: pixelRaster() }),
      },
    );
    expect(
      out.kind === "image" && Array.from(out.pixels.data.slice(0, 4)),
    ).toEqual([0, 0, 0, 0]);
  });

  it("rejects bad options and exports JSON Schema", () => {
    expect(
      fitCapability.optionsSchema.safeParse({
        aspect: "2:1",
        mode: "cover",
        background: "#fff",
        marginPct: 0,
      }).success,
    ).toBe(false);
    expect(() => z.toJSONSchema(fitCapability.optionsSchema)).not.toThrow();
  });
});
