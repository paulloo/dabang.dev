import { describe, expect, it } from "vitest";
import { parseModelAsset } from "./registry";

const valid = {
  id: "yunet-face-2023mar",
  label: "YuNet 人脸检测",
  sizeBytes: 232589,
  sha256: "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
  mirrors: ["https://example.com/a.onnx", "https://example.org/a.onnx"],
};

describe("parseModelAsset", () => {
  it("接受合法条目并原样返回", () => {
    expect(parseModelAsset(valid)).toEqual(valid);
  });

  it("拒绝空镜像列表", () => {
    expect(() => parseModelAsset({ ...valid, mirrors: [] })).toThrow();
  });

  it("拒绝非 64 位十六进制的 sha256", () => {
    expect(() => parseModelAsset({ ...valid, sha256: "abc" })).toThrow();
  });

  it("拒绝非正整数的 sizeBytes", () => {
    expect(() => parseModelAsset({ ...valid, sizeBytes: 0 })).toThrow();
  });

  it("id 不得含斜杠——它要进缓存键的路径段", () => {
    expect(() => parseModelAsset({ ...valid, id: "a/b" })).toThrow();
  });

  it("legacyCacheKeys 可省略", () => {
    expect(parseModelAsset(valid).legacyCacheKeys).toBeUndefined();
  });
});
