import { describe, expect, it } from "vitest";
import { organizePdf } from "./organize";
import { makePdf, pageInfo, widths, withRotation } from "./pdf-test-helper";

describe("organizePdf", () => {
  it("reorders and drops pages", async () => {
    const source = await makePdf([101, 102, 103, 104, 105]);
    const result = await organizePdf(source, [
      { kind: "source", sourcePage: 5, rotationDelta: 0 },
      { kind: "source", sourcePage: 1, rotationDelta: 0 },
    ]);
    expect(await widths(result)).toEqual([105, 101]);
  });

  it("adds rotation on top of the page's existing /Rotate", async () => {
    const source = await withRotation(await makePdf([101, 102]), { 1: 90 });
    const result = await organizePdf(source, [
      { kind: "source", sourcePage: 1, rotationDelta: 90 },
      { kind: "source", sourcePage: 2, rotationDelta: 270 },
    ]);
    expect((await pageInfo(result)).map((page) => page.rotation)).toEqual([
      180, 270,
    ]);
  });

  it("normalizes a non-canonical existing rotation", async () => {
    const source = await withRotation(await makePdf([101]), { 1: -90 });
    const result = await organizePdf(source, [
      { kind: "source", sourcePage: 1, rotationDelta: 90 },
    ]);
    expect((await pageInfo(result))[0].rotation).toBe(0);
  });

  it("sizes a blank page from its reference page", async () => {
    const source = await makePdf([300]);
    const result = await organizePdf(source, [
      { kind: "source", sourcePage: 1, rotationDelta: 0 },
      { kind: "blank", sizeFrom: 1, rotationDelta: 90 },
    ]);
    const [, blank] = await pageInfo(result);
    expect(blank).toEqual({ width: 300, height: 100, rotation: 90 });
  });

  it("swaps blank page dimensions when the reference page is turned", async () => {
    const source = await withRotation(await makePdf([300]), { 1: 90 });
    const result = await organizePdf(source, [
      { kind: "blank", sizeFrom: 1, rotationDelta: 0 },
    ]);
    expect((await pageInfo(result))[0]).toMatchObject({
      width: 100,
      height: 300,
    });
  });

  it("copies a repeated source page independently", async () => {
    const source = await makePdf([101]);
    const result = await organizePdf(source, [
      { kind: "source", sourcePage: 1, rotationDelta: 90 },
      { kind: "source", sourcePage: 1, rotationDelta: 0 },
    ]);
    expect((await pageInfo(result)).map((page) => page.rotation)).toEqual([
      90, 0,
    ]);
  });

  it("rejects empty output and out-of-range pages", async () => {
    const source = await makePdf([101, 102, 103, 104, 105]);
    await expect(organizePdf(source, [])).rejects.toMatchObject({
      detail: { code: "keepOnePage" },
    });
    await expect(
      organizePdf(source, [
        { kind: "source", sourcePage: 9, rotationDelta: 0 },
      ]),
    ).rejects.toMatchObject({
      detail: { code: "pageOutOfRange", page: 9, pageCount: 5 },
    });
    await expect(
      organizePdf(source, [{ kind: "blank", sizeFrom: 0, rotationDelta: 0 }]),
    ).rejects.toMatchObject({
      detail: { code: "pageOutOfRange", page: 0, pageCount: 5 },
    });
  });
});
