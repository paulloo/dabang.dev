import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PAGE_NUMBER_OPTIONS } from "./page-number-options";
import {
  TINY_PNG,
  makeSizedPdf,
  pageTexts,
  pageXObjects,
} from "./pdf-test-helper";
import { stampPageNumbers } from "./stamp-page-numbers";

const A4: [number, number] = [595, 842];

function fakeTextRasterizer() {
  return vi.fn(async () => ({ png: TINY_PNG, width: 40, height: 12 }));
}

describe("stampPageNumbers", () => {
  it("draws WinAnsi-encodable numbers as vector text", async () => {
    const rasterize = fakeTextRasterizer();
    const result = await stampPageNumbers(
      await makeSizedPdf([A4, A4, A4]),
      [1, 2, 3],
      DEFAULT_PAGE_NUMBER_OPTIONS,
      rasterize,
    );
    expect(rasterize).not.toHaveBeenCalled();
    expect(await pageTexts(result)).toEqual([["1 / 3"], ["2 / 3"], ["3 / 3"]]);
  });

  it("numbers only selected pages, starting from startAt", async () => {
    const result = await stampPageNumbers(
      await makeSizedPdf([A4, A4, A4, A4]),
      [4, 2],
      {
        ...DEFAULT_PAGE_NUMBER_OPTIONS,
        template: "Page {n} of {total}",
        startAt: 5,
      },
      fakeTextRasterizer(),
    );
    expect(await pageTexts(result)).toEqual([
      [],
      ["Page 5 of 6"],
      [],
      ["Page 6 of 6"],
    ]);
  });

  it("rasterizes templates the standard font cannot encode, once per page", async () => {
    const rasterize = fakeTextRasterizer();
    const result = await stampPageNumbers(
      await makeSizedPdf([A4, A4]),
      [1, 2],
      {
        ...DEFAULT_PAGE_NUMBER_OPTIONS,
        template: "第 {n} 页",
        fontSize: 12,
        color: "#112233",
      },
      rasterize,
    );
    expect(rasterize).toHaveBeenNthCalledWith(1, "第 1 页", 12, "#112233");
    expect(rasterize).toHaveBeenNthCalledWith(2, "第 2 页", 12, "#112233");
    expect(await pageTexts(result)).toEqual([[], []]);
    expect((await pageXObjects(result)).map((refs) => refs.length)).toEqual([
      1, 1,
    ]);
  });

  it("rejects invalid options before touching the document", async () => {
    await expect(
      stampPageNumbers(
        await makeSizedPdf([A4]),
        [1],
        { ...DEFAULT_PAGE_NUMBER_OPTIONS, template: "no number" },
        fakeTextRasterizer(),
      ),
    ).rejects.toMatchObject({ detail: { code: "templateMissingN" } });
  });

  it("rejects out-of-range pages", async () => {
    await expect(
      stampPageNumbers(
        await makeSizedPdf([A4]),
        [2],
        DEFAULT_PAGE_NUMBER_OPTIONS,
        fakeTextRasterizer(),
      ),
    ).rejects.toMatchObject({
      detail: { code: "pageOutOfRange", page: 2, pageCount: 1 },
    });
  });
});
