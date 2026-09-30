import { describe, expect, expectTypeOf, it } from "vitest";
import { z } from "zod";
import { watermarkOptionsSchema } from "./options";
import { DEFAULT_SETTINGS, isValidSettings, type WatermarkSettings } from "./watermark-settings";

const fixtures: unknown[] = [
  DEFAULT_SETTINGS,
  { ...DEFAULT_SETTINGS, source: { kind: "logo", widthPct: 20 } },
  { ...DEFAULT_SETTINGS, placement: { mode: "tile", angle: -30, gapX: 10, gapY: 10, stagger: true } },
  { ...DEFAULT_SETTINGS, placement: { mode: "free", x: 0.5, y: 0.5 } },
  { ...DEFAULT_SETTINGS, opacity: Number.NaN },
  { ...DEFAULT_SETTINGS, rotation: Number.POSITIVE_INFINITY },
  { ...DEFAULT_SETTINGS, source: { kind: "text", text: 1 } },
  { ...DEFAULT_SETTINGS, placement: { mode: "anchor", anchor: "zz", offsetX: 0, offsetY: 0 } },
  { ...DEFAULT_SETTINGS, source: { ...DEFAULT_SETTINGS.source, outline: "glow" } },
  null,
  "text",
];

describe("watermarkOptionsSchema", () => {
  it.each(fixtures.map((f, i) => [i, f]))("agrees with isValidSettings on fixture %i", (_i, value) => {
    expect(watermarkOptionsSchema.safeParse(value).success).toBe(isValidSettings(value));
  });
  it("infers exactly WatermarkSettings", () => {
    expectTypeOf<z.infer<typeof watermarkOptionsSchema>>().toEqualTypeOf<WatermarkSettings>();
  });
  it("exports as JSON Schema", () => {
    expect(() => z.toJSONSchema(watermarkOptionsSchema)).not.toThrow();
  });
});
