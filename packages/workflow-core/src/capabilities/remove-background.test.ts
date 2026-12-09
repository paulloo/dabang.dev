import { describe, expect, it } from "vitest";
import { z } from "zod";
import { codeOf } from "../errors";
import { fakePixels, fakeResources, imageValue } from "../test-support/fakes";
import { removeBackgroundCapability } from "./remove-background";

describe("image.remove-background", () => {
  it("needs a segmenter and fails with model_not_ready when absent", async () => {
    await expect(
      removeBackgroundCapability.run(
        imageValue(10, 10),
        {},
        { signal: new AbortController().signal, resources: fakeResources() },
      ),
    ).rejects.toSatisfy(
      (error: unknown) => codeOf(error) === "model_not_ready",
    );
  });

  it("replaces pixels with the cutout from the injected segmenter", async () => {
    const cut = fakePixels(10, 10);
    const out = await removeBackgroundCapability.run(
      imageValue(10, 10),
      {},
      {
        signal: new AbortController().signal,
        resources: fakeResources({ segmenter: { cutout: async () => cut } }),
      },
    );
    expect(out.kind === "image" && out.pixels).toBe(cut);
  });

  it("exports JSON Schema", () => {
    expect(() =>
      z.toJSONSchema(removeBackgroundCapability.optionsSchema),
    ).not.toThrow();
  });
});
