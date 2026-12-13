import { describe, expect, it } from "vitest";
import { DEFAULT_OPTIONS, optionsSchema } from "../options";
import {
  detectSourceFormatLabel,
  parseHexColor,
  validateConvertSettings,
} from "./convert-formats";

describe("validateConvertSettings", () => {
  it("accepts default settings", () => {
    expect(validateConvertSettings(DEFAULT_OPTIONS)).toBeNull();
  });

  it("rejects out-of-range quality", () => {
    expect(validateConvertSettings({ ...DEFAULT_OPTIONS, quality: 0 })).toBe(
      "quality",
    );
    expect(validateConvertSettings({ ...DEFAULT_OPTIONS, quality: 101 })).toBe(
      "quality",
    );
    expect(validateConvertSettings({ ...DEFAULT_OPTIONS, quality: 82.5 })).toBe(
      "quality",
    );
  });

  it("rejects malformed background hex color", () => {
    expect(
      validateConvertSettings({ ...DEFAULT_OPTIONS, background: "#fff" }),
    ).toBe("background");
    expect(
      validateConvertSettings({ ...DEFAULT_OPTIONS, background: "white" }),
    ).toBe("background");
  });

  it("rejects unsupported ICO sizes", () => {
    expect(
      validateConvertSettings({
        ...DEFAULT_OPTIONS,
        // @ts-expect-error testing runtime guard
        icoSize: 99,
      }),
    ).toBe("icoSize");
  });
});

describe("parseHexColor", () => {
  it("parses valid 6-digit hex colors", () => {
    expect(parseHexColor("#1f6b45")).toEqual({ r: 31, g: 107, b: 69 });
    expect(parseHexColor("#000000")).toEqual({ r: 0, g: 0, b: 0 });
  });

  it("falls back to white on invalid hex", () => {
    expect(parseHexColor("invalid")).toEqual({ r: 255, g: 255, b: 255 });
  });
});

describe("detectSourceFormatLabel", () => {
  it("prefers known MIME types", () => {
    expect(
      detectSourceFormatLabel({ name: "photo.bin", type: "image/jpeg" }),
    ).toBe("JPG");
    expect(
      detectSourceFormatLabel({ name: "icon.bin", type: "image/x-icon" }),
    ).toBe("ICO");
  });

  it("falls back to filename extension when MIME is missing", () => {
    expect(detectSourceFormatLabel({ name: "banner.avif", type: "" })).toBe(
      "AVIF",
    );
    expect(detectSourceFormatLabel({ name: "scan.JPEG", type: "" })).toBe(
      "JPG",
    );
  });
});

describe("optionsSchema", () => {
  it("parses valid presets and rejects invalid ones", () => {
    expect(optionsSchema.parse(DEFAULT_OPTIONS)).toEqual(DEFAULT_OPTIONS);
    expect(
      optionsSchema.safeParse({ ...DEFAULT_OPTIONS, format: "tiff" }).success,
    ).toBe(false);
    expect(
      optionsSchema.safeParse({ ...DEFAULT_OPTIONS, icoSize: 512 }).success,
    ).toBe(false);
  });
});
