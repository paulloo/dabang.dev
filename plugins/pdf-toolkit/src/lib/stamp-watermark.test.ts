import { describe, expect, it, vi } from "vitest";
import {
  TINY_PNG,
  makeSizedPdf,
  pageInfo,
  pageXObjects,
  withRotation,
} from "./pdf-test-helper";
import { stampWatermark } from "./stamp-watermark";

const A4: [number, number] = [595, 842];
const LETTER: [number, number] = [612, 792];

function fakeRasterizer() {
  return vi.fn(async () => TINY_PNG);
}

describe("stampWatermark", () => {
  it("draws only on the selected pages", async () => {
    const rasterize = fakeRasterizer();
    const result = await stampWatermark(
      await makeSizedPdf([A4, A4, A4]),
      [1, 3],
      rasterize,
    );
    const xObjects = await pageXObjects(result);
    expect(xObjects[0]).toHaveLength(1);
    expect(xObjects[1]).toHaveLength(0);
    expect(xObjects[2]).toHaveLength(1);
  });

  it("rasterizes and embeds once per visible page size, reusing the image", async () => {
    const rasterize = fakeRasterizer();
    const result = await stampWatermark(
      await makeSizedPdf([A4, LETTER, A4, LETTER, A4]),
      [1, 2, 3, 4, 5],
      rasterize,
    );
    expect(rasterize).toHaveBeenCalledTimes(2);
    expect(rasterize).toHaveBeenCalledWith({ width: 595, height: 842 });
    expect(rasterize).toHaveBeenCalledWith({ width: 612, height: 792 });
    const refs = (await pageXObjects(result)).map(([ref]) => ref);
    expect(refs[0]).toBe(refs[2]);
    expect(refs[0]).toBe(refs[4]);
    expect(refs[1]).toBe(refs[3]);
    expect(refs[0]).not.toBe(refs[1]);
  });

  it("rasterizes rotated pages at their visible size", async () => {
    const rasterize = fakeRasterizer();
    const source = await withRotation(await makeSizedPdf([A4, A4]), { 2: 90 });
    await stampWatermark(source, [1, 2], rasterize);
    expect(rasterize).toHaveBeenCalledWith({ width: 595, height: 842 });
    expect(rasterize).toHaveBeenCalledWith({ width: 842, height: 595 });
  });

  it("keeps page count, sizes and rotation", async () => {
    const source = await withRotation(await makeSizedPdf([A4, LETTER]), {
      2: 270,
    });
    const result = await stampWatermark(source, [1, 2], fakeRasterizer());
    expect(await pageInfo(result)).toEqual(await pageInfo(source));
  });

  it("rejects empty and out-of-range selections", async () => {
    const source = await makeSizedPdf([A4, A4]);
    await expect(
      stampWatermark(source, [], fakeRasterizer()),
    ).rejects.toMatchObject({ detail: { code: "selectOnePage" } });
    await expect(
      stampWatermark(source, [3], fakeRasterizer()),
    ).rejects.toMatchObject({
      detail: { code: "pageOutOfRange", page: 3, pageCount: 2 },
    });
  });
});
