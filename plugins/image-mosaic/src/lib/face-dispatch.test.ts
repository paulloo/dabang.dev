import { describe, expect, it } from "vitest";
import { assertKnownFaceRequestType, faceErrorMessage } from "./face-dispatch";

describe("faceErrorMessage", () => {
  it("returns an Error's own message", () => {
    expect(faceErrorMessage(new Error("模型加载失败"))).toBe("模型加载失败");
  });

  it("returns a thrown string as-is", () => {
    expect(faceErrorMessage("坏消息")).toBe("坏消息");
  });

  it("falls back to a generic Chinese message for non-Error, non-string values", () => {
    expect(faceErrorMessage(undefined)).toBe("人脸识别失败，请重试或手动框选。");
    expect(faceErrorMessage({ code: 500 })).toBe("人脸识别失败，请重试或手动框选。");
  });

  it("maps a known ORT backend-selection failure to a friendly Chinese message", () => {
    // 真实观察到的原始文案（onnxruntime-web 抛出）：
    // "no available backend found. ERR: [wasm] ...". 用户不该看见这种英文
    // 引擎报错——参见 common/coding-style.md「提供用户友好的错误信息」。
    const message = faceErrorMessage(
      new Error("no available backend found. ERR: [wasm] some low-level detail"),
    );
    expect(message).not.toContain("backend");
    expect(message).not.toContain("ERR:");
    expect(message).toContain("浏览器");
  });

  it("maps a known out-of-memory failure to a friendly Chinese message", () => {
    const message = faceErrorMessage(new Error("out of memory"));
    expect(message).not.toContain("memory");
    expect(message).toMatch(/内存|显存/);
  });

  it("falls back to a generic Chinese message for an unmapped raw engine error, never leaking the raw English text", () => {
    const message = faceErrorMessage(
      new Error("RuntimeError: memory access out of bounds at wasm-function[123]"),
    );
    expect(message).not.toContain("RuntimeError");
    expect(message).not.toContain("wasm-function");
    expect(message).toBe("人脸识别失败，请重试或手动框选。");
  });

  it("passes through an Error message that is already Chinese (our own or fetchModel's), unmapped", () => {
    // fetchModel 的下载失败文案已经是友好中文——不该被这层再改写一遍。
    expect(faceErrorMessage(new Error("模型下载失败：所有下载源均不可用，请检查网络后重试。"))).toBe(
      "模型下载失败：所有下载源均不可用，请检查网络后重试。",
    );
  });
});

describe("assertKnownFaceRequestType", () => {
  it("does not throw for the known type detect", () => {
    expect(() => assertKnownFaceRequestType("detect")).not.toThrow();
  });

  it("throws for an unrecognized type, naming it in the message", () => {
    expect(() => assertKnownFaceRequestType("load")).toThrow("不支持的请求类型：load");
  });

  it("throws for an empty string", () => {
    expect(() => assertKnownFaceRequestType("")).toThrow();
  });
});
