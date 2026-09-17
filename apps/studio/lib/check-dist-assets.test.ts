import { describe, expect, it } from "vitest";
import { MAX_ASSET_BYTES, findAssetViolations } from "./check-dist-assets";

describe("findAssetViolations", () => {
  it("flags a file at or over the 25 MiB Cloudflare per-asset limit", () => {
    const violations = findAssetViolations([
      { path: "assets/big-AbCd1234.wasm", size: MAX_ASSET_BYTES },
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0].file).toBe("assets/big-AbCd1234.wasm");
    expect(violations[0].reason).toContain("25 MiB");
  });

  it("does not flag a file comfortably under the limit", () => {
    expect(findAssetViolations([{ path: "assets/small-AbCd1234.js", size: 1024 }])).toEqual([]);
  });

  it("flags any file whose name contains 'jsep', regardless of size", () => {
    const violations = findAssetViolations([
      { path: "assets/ort-wasm-simd-threaded.jsep-AbCd1234.wasm", size: 100 },
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0].reason).toContain("jsep");
  });

  it("a file can trip both rules at once, reported as two violations", () => {
    const violations = findAssetViolations([
      {
        path: "assets/ort-wasm-simd-threaded.jsep-AbCd1234.wasm",
        size: MAX_ASSET_BYTES + 1,
      },
    ]);
    expect(violations).toHaveLength(2);
  });

  it("flags an unhashed file under the immutable-cached assets directory", () => {
    const violations = findAssetViolations([
      { path: "_studio/assets/worker.js", size: 100 },
    ]);
    expect(violations).toHaveLength(1);
    expect(violations[0].reason).toContain("immutable");
  });

  it("flags an unhashed file in the worker build's assets directory", () => {
    const violations = findAssetViolations([{ path: "assets/worker.js", size: 100 }]);
    expect(violations).toHaveLength(1);
    expect(violations[0].reason).toContain("immutable");
  });

  it("accepts hashed files under the immutable-cached assets directory", () => {
    expect(
      findAssetViolations([
        { path: "_studio/assets/index-Cf0v3yXj.js", size: 100 },
        { path: "_studio/assets/pdf.worker.min-CHFwMXne.mjs", size: 100 },
        { path: "_studio/assets/ort-wasm-simd-threaded-Cpm-ox6i.wasm", size: 100 },
      ]),
    ).toEqual([]);
  });

  it("does not require hashes outside the immutable-cached assets directory", () => {
    expect(
      findAssetViolations([
        { path: "index.html", size: 100 },
        { path: "_studio/pdfjs/standard_fonts/FoxitSerif.pfb", size: 100 },
      ]),
    ).toEqual([]);
  });

  it("a clean asset list passes with no violations", () => {
    expect(
      findAssetViolations([
        { path: "assets/index-Cf0v3yXj.js", size: 500_000 },
        { path: "assets/ort-wasm-simd-threaded-Cpm-ox6i.wasm", size: 13_000_000 },
        { path: "assets/ort-wasm-simd-threaded.jspi-D0D2SwKZ.wasm", size: 15_000_000 },
      ]),
    ).toEqual([]);
  });
});
