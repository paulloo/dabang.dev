import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { makePdf } from "./pdf-test-helper";
import { loadPdf } from "./pdf-load";

describe("loadPdf", () => {
  it("loads valid PDFs", async () => {
    expect((await loadPdf(await makePdf([100]))).getPageCount()).toBe(1);
  });
  it("normalizes invalid bytes", async () => {
    await expect(loadPdf(new Uint8Array([1, 2, 3]))).rejects.toMatchObject({
      detail: { code: "invalid" },
    });
  });
  it("rejects zero-page documents", async () => {
    const empty = await (
      await PDFDocument.create()
    ).save({ addDefaultPage: false });
    await expect(loadPdf(empty)).rejects.toMatchObject({
      detail: { code: "empty" },
    });
  });
});
