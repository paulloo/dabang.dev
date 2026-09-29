import { describe, expect, it } from "vitest";
import { MAX_IMPORT_BYTES, buildPresetExport, parsePresetExport, uniqueName } from "./export-format";

describe("preset export", () => {
  it("round-trips", () => {
    const text = buildPresetExport("ns", 1, [{ name: "A", options: { q: 1 } }]);
    expect(parsePresetExport(text, "ns")).toEqual({
      ok: true, optionsVersion: 1, presets: [{ name: "A", options: { q: 1 } }],
    });
  });
  it.each([
    ["not json", "invalid_file"],
    [JSON.stringify({ format: "other" }), "invalid_file"],
    [buildPresetExport("other-ns", 1, []), "wrong_namespace"],
    ["x".repeat(MAX_IMPORT_BYTES + 1), "too_large"],
  ])("rejects %#", (text, error) => {
    expect(parsePresetExport(text, "ns")).toEqual({ ok: false, error });
  });
});

describe("import size limit", () => {
  it("counts UTF-8 bytes, not UTF-16 units", () => {
    const text = "中".repeat(400_000);
    expect(text.length).toBeLessThan(MAX_IMPORT_BYTES);
    expect(parsePresetExport(text, "ns")).toEqual({ ok: false, error: "too_large" });
  });
});

describe("uniqueName", () => {
  it("appends (2), (3)…", () => {
    expect(uniqueName("A", [])).toBe("A");
    expect(uniqueName("A", ["A"])).toBe("A (2)");
    expect(uniqueName("A", ["A", "A (2)"])).toBe("A (3)");
  });
});
