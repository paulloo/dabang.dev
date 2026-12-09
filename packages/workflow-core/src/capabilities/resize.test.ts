import { describe, expect, it } from "vitest";
import { z } from "zod";
import { fakeRaster, fakeResources, imageValue } from "../test-support/fakes";
import { resizeCapability } from "./resize";

const ctx = (raster = fakeRaster()) => ({
  signal: new AbortController().signal,
  resources: fakeResources({ raster }),
});

describe("image.resize", () => {
  it("scales via the raster", async () => {
    const raster = fakeRaster();
    const out = await resizeCapability.run(
      imageValue(4000, 3000),
      { longSide: 2000, upscale: false },
      ctx(raster),
    );
    expect(
      out.kind === "image" && [out.pixels.width, out.pixels.height],
    ).toEqual([2000, 1500]);
    expect(out.kind === "image" && out.upscaleSkipped).toBe(false);
    expect(raster.calls).toHaveLength(1);
  });

  it("returns the same pixels and flags upscaleSkipped for small sources", async () => {
    const raster = fakeRaster();
    const input = imageValue(300, 300);
    const out = await resizeCapability.run(
      input,
      { longSide: 2000, upscale: false },
      ctx(raster),
    );
    expect(raster.calls).toHaveLength(0);
    expect(out.kind === "image" && out.pixels).toBe(input.pixels);
    expect(out.kind === "image" && out.upscaleSkipped).toBe(true);
  });

  it("upscales small sources when upscale is true", async () => {
    const raster = fakeRaster();
    const out = await resizeCapability.run(
      imageValue(300, 150),
      { longSide: 600, upscale: true },
      ctx(raster),
    );
    expect(raster.calls).toHaveLength(1);
    expect(
      out.kind === "image" && [out.pixels.width, out.pixels.height],
    ).toEqual([600, 300]);
    expect(out.kind === "image" && out.upscaleSkipped).toBe(false);
  });

  it("exports JSON Schema", () => {
    expect(() => z.toJSONSchema(resizeCapability.optionsSchema)).not.toThrow();
  });
});
