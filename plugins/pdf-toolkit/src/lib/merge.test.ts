import { describe, expect, it } from "vitest";
import { makePdf, widths } from "./pdf-test-helper";
import { mergePdfs } from "./merge";

describe("mergePdfs", () => {
  it("preserves document and page order", async () => {
    expect(
      await widths(
        await mergePdfs([
          await makePdf([101, 102, 103]),
          await makePdf([201, 202]),
        ]),
      ),
    ).toEqual([101, 102, 103, 201, 202]);
  });
  it("accepts one source defensively", async () => {
    expect(await widths(await mergePdfs([await makePdf([101])]))).toEqual([
      101,
    ]);
  });
});
