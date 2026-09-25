import { describe, expect, it } from "vitest";
import { MODEL_DOWNLOAD_FAILED_PREFIX } from "@repo/model-core";
import {
  FACE_ERRORS,
  assertKnownFaceRequestType,
  faceErrorMessage,
} from "./face-dispatch";

describe("faceErrorMessage", () => {
  it("folds an arbitrary Error into the generic message", () => {
    expect(faceErrorMessage(new Error("model load failed"))).toBe(
      FACE_ERRORS.failed,
    );
  });

  it("returns a thrown string as-is", () => {
    expect(faceErrorMessage("坏消息")).toBe("坏消息");
  });

  it("falls back to the generic message for non-Error, non-string values", () => {
    expect(faceErrorMessage(undefined)).toBe(FACE_ERRORS.failed);
    expect(faceErrorMessage({ code: 500 })).toBe(FACE_ERRORS.failed);
  });

  it("maps a known ORT backend-selection failure to a friendly Chinese message", () => {
    // 真实观察到的原始文案（onnxruntime-web 抛出）：
    // "no available backend found. ERR: [wasm] ...". 用户不该看见这种英文
    // 引擎报错——参见 common/coding-style.md「提供用户友好的错误信息」。
    const message = faceErrorMessage(
      new Error(
        "no available backend found. ERR: [wasm] some low-level detail",
      ),
    );
    expect(message).not.toContain("backend");
    expect(message).not.toContain("ERR:");
    expect(message).toBe(FACE_ERRORS.noBackend);
  });

  it("maps a known out-of-memory failure to a friendly Chinese message", () => {
    const message = faceErrorMessage(new Error("out of memory"));
    expect(message).not.toContain("out of memory");
    expect(message).toBe(FACE_ERRORS.outOfMemory);
  });

  it("falls back to a generic Chinese message for an unmapped raw engine error, never leaking the raw English text", () => {
    const message = faceErrorMessage(
      new Error(
        "RuntimeError: memory access out of bounds at wasm-function[123]",
      ),
    );
    expect(message).not.toContain("RuntimeError");
    expect(message).not.toContain("wasm-function");
    expect(message).toBe(FACE_ERRORS.failed);
  });

  it("passes through fetchModel's download failure so the main thread can localize it", () => {
    const download = `${MODEL_DOWNLOAD_FAILED_PREFIX} no download source is reachable.`;
    expect(faceErrorMessage(new Error(download))).toBe(download);
  });
});

describe("assertKnownFaceRequestType", () => {
  it("does not throw for the known type detect", () => {
    expect(() => assertKnownFaceRequestType("detect")).not.toThrow();
  });

  it("throws for an unrecognized type, naming it in the message", () => {
    expect(() => assertKnownFaceRequestType("load")).toThrow(
      "Unsupported request type: load",
    );
  });

  it("throws for an empty string", () => {
    expect(() => assertKnownFaceRequestType("")).toThrow();
  });
});
