import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import type { CompressSettings } from "./lib/compress-plan";
import { DEFAULT_OPTIONS, optionsSchema, type VideoCompressOptions } from "./options";

describe("video-compress options", () => {
  it("accepts the defaults", () => {
    expect(optionsSchema.parse(DEFAULT_OPTIONS)).toEqual({ quality: "medium", maxWidth: 1280 });
  });
  it("rejects widths the select cannot show", () => {
    expect(optionsSchema.safeParse({ quality: "high", maxWidth: 1000 }).success).toBe(false);
  });
  it("exports as JSON Schema for future agent tools", () => {
    const schema = z.toJSONSchema(optionsSchema) as { properties: Record<string, { description?: string }> };
    expect(schema.properties.quality?.description).toBeTruthy();
    expect(schema.properties.maxWidth?.description).toBeTruthy();
  });
  it("is assignable to the conversion settings type", () => {
    expectTypeOf<VideoCompressOptions>().toExtend<CompressSettings>();
  });
});
