import { describe, expect, it } from "vitest";
import { modelRegistry, totalCachedBytes } from "./model-registry";

describe("modelRegistry", () => {
  it("每个条目的 id 唯一", () => {
    const ids = modelRegistry.map((asset) => asset.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("包含 background-remover 的 ISNet", () => {
    expect(modelRegistry.some((asset) => asset.id === "isnet-general-use")).toBe(true);
  });

  it("包含 image-mosaic 的 YuNet", () => {
    expect(modelRegistry.some((asset) => asset.id === "yunet-face-2023mar")).toBe(true);
  });

  it("每个条目至少两个镜像——单点源在国内经常不可达", () => {
    for (const asset of modelRegistry) {
      expect(asset.mirrors.length).toBeGreaterThanOrEqual(2);
    }
  });
});

describe("totalCachedBytes", () => {
  it("求和", () => {
    expect(totalCachedBytes([{ bytes: 10 }, { bytes: 32 }])).toBe(42);
  });

  it("空列表为 0", () => {
    expect(totalCachedBytes([])).toBe(0);
  });
});
