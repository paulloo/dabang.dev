import { describe, expect, it } from "vitest";
import { modelCacheKey } from "./cache-key";
import type { ModelAsset } from "./registry";

const asset: ModelAsset = {
  id: "yunet-face-2023mar",
  label: "YuNet 人脸检测",
  sizeBytes: 232589,
  sha256: "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
  mirrors: ["https://huggingface.co/a.onnx", "https://hf-mirror.com/a.onnx"],
};

describe("modelCacheKey", () => {
  it("由 id 与 sha256 派生", () => {
    expect(modelCacheKey(asset)).toBe(
      "https://models.dabang.dev/yunet-face-2023mar/8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
    );
  });

  it("换镜像顺序不改变键——这正是它存在的理由", () => {
    const swapped: ModelAsset = { ...asset, mirrors: [...asset.mirrors].reverse() };
    expect(modelCacheKey(swapped)).toBe(modelCacheKey(asset));
  });

  it("换 sha256 就是另一份资产", () => {
    const other: ModelAsset = { ...asset, sha256: "0".repeat(64) };
    expect(modelCacheKey(other)).not.toBe(modelCacheKey(asset));
  });

  it("产出的键是合法 URL——Cache API 要求键能构造成 Request", () => {
    expect(() => new URL(modelCacheKey(asset))).not.toThrow();
  });
});
