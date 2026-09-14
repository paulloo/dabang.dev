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
