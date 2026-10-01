import { describe, expect, it } from "vitest";
import { z } from "zod";
import { DEFAULT_OPTIONS, initialTargetWidth, optionsSchema } from "./options";

describe("image-optimize options", () => {
  it("accepts the defaults", () => {
    expect(optionsSchema.parse(DEFAULT_OPTIONS)).toEqual({ targetWidth: 1200, quality: 82, method: 4, useSharpYuv: false });
  });
  it.each([
    [{ ...DEFAULT_OPTIONS, targetWidth: 0 }],
    [{ ...DEFAULT_OPTIONS, quality: 101 }],
    [{ ...DEFAULT_OPTIONS, method: 7 }],
    [{ ...DEFAULT_OPTIONS, targetWidth: 12.5 }],
  ])("rejects %j", (value) => {
    expect(optionsSchema.safeParse(value).success).toBe(false);
  });
  it("exports as JSON Schema with descriptions", () => {
    const schema = z.toJSONSchema(optionsSchema) as { properties: Record<string, { description?: string }> };
    for (const key of ["targetWidth", "quality", "method", "useSharpYuv"]) {
      expect(schema.properties[key]?.description, key).toBeTruthy();
    }
  });
});

describe("initialTargetWidth", () => {
  it("picks the widest source capped at the default when untouched", () => {
    expect(initialTargetWidth(800, false, 1200)).toBe(800);
    expect(initialTargetWidth(4000, false, 1200)).toBe(1200);
    expect(initialTargetWidth(0, false, 1200)).toBe(1200);
  });
  it("keeps a width the user set or a preset applied", () => {
    expect(initialTargetWidth(800, true, 640)).toBe(640);
  });
});
