import { describe, expect, it } from "vitest";
import { MAX_ASSET_BYTES, findAssetViolations } from "./check-dist-assets";

describe("findAssetViolations", () => {
  it("flags a file at or over the 25 MiB Cloudflare per-asset limit", () => {
    const violations = findAssetViolations([
      { path: "assets/big.wasm", size: MAX_ASSET_BYTES },
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0].file).toBe("assets/big.wasm");
    expect(violations[0].reason).toContain("25 MiB");
  });

  it("does not flag a file comfortably under the limit", () => {
    expect(findAssetViolations([{ path: "assets/small.js", size: 1024 }])).toEqual([]);
  });

  it("flags any file whose name contains 'jsep', regardless of size", () => {
    const violations = findAssetViolations([
      { path: "assets/ort-wasm-simd-threaded.jsep-ABC123.wasm", size: 100 },
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0].reason).toContain("jsep");
  });

  it("a file can trip both rules at once, reported as two violations", () => {
    const violations = findAssetViolations([
      {
        path: "assets/ort-wasm-simd-threaded.jsep-ABC123.wasm",
        size: MAX_ASSET_BYTES + 1,
      },
    ]);
    expect(violations).toHaveLength(2);
  });

  it("a clean asset list passes with no violations", () => {
    expect(
      findAssetViolations([
        { path: "assets/index.js", size: 500_000 },
        { path: "assets/ort-wasm-simd-threaded.wasm", size: 13_000_000 },
        { path: "assets/ort-wasm-simd-threaded.jspi.wasm", size: 15_000_000 },
      ]),
    ).toEqual([]);
  });
});
