import { describe, expect, it } from "vitest";
import { makePdf, widths } from "./pdf-test-helper";
import { reorderPdf } from "./reorder";

describe("reorderPdf", () => {
  it("reorders and removes pages", async () => {
    expect(
      await widths(
        await reorderPdf(await makePdf([101, 102, 103, 104, 105]), [3, 1, 2]),
      ),
    ).toEqual([103, 101, 102]);
    expect(
      await widths(
        await reorderPdf(await makePdf([101, 102, 103, 104, 105]), [1, 2, 5]),
      ),
    ).toEqual([101, 102, 105]);
  });
  it("rejects empty and out-of-range orders", async () => {
    const bytes = await makePdf([101]);
    await expect(reorderPdf(bytes, [])).rejects.toMatchObject({
      detail: { code: "reorderKeepOnePage" },
    });
    await expect(reorderPdf(bytes, [2])).rejects.toMatchObject({
      detail: { code: "pageOutOfRange", page: 2 },
    });
  });
});
