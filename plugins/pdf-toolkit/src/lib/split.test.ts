import { describe, expect, it } from "vitest";
import { makePdf, widths } from "./pdf-test-helper";
import { splitPdf } from "./split";

describe("splitPdf", () => {
  it("combines selected pages in ascending unique order", async () => {
    const [result] = await splitPdf(
      await makePdf([101, 102, 103]),
      [[3, 1, 3]],
      "single",
    );
    expect(result.label).toBe("1,3");
    expect(await widths(result.bytes)).toEqual([101, 103]);
  });
  it("creates one result per range", async () => {
    const results = await splitPdf(
      await makePdf([101, 102, 103, 104, 105]),
      [
        [1, 2],
        [4, 5],
      ],
      "per-range",
    );
    expect(results.map(({ label }) => label)).toEqual(["1-2", "4-5"]);
    expect(
      await Promise.all(results.map(({ bytes }) => widths(bytes))),
    ).toEqual([
      [101, 102],
      [104, 105],
    ]);
  });
  it("rejects out-of-range pages", async () => {
    await expect(
      splitPdf(await makePdf([101]), [[2]], "single"),
    ).rejects.toMatchObject({
      detail: { code: "pageOutOfRange", page: 2, pageCount: 1 },
    });
  });
});
