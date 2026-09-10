import { describe, expect, it } from "vitest";
import { assertKnownRequestType, errorMessage } from "./worker-dispatch";

describe("errorMessage", () => {
  it("returns an Error's own message", () => {
    expect(errorMessage(new Error("解码失败"))).toBe("解码失败");
  });

  it("returns a thrown string as-is", () => {
    expect(errorMessage("坏消息")).toBe("坏消息");
  });

  it("falls back to a generic Chinese message for non-Error, non-string values", () => {
    expect(errorMessage(undefined)).toBe("图片处理失败，请换一张图片重试。");
    expect(errorMessage({ code: 500 })).toBe("图片处理失败，请换一张图片重试。");
    expect(errorMessage(42)).toBe("图片处理失败，请换一张图片重试。");
  });
});

describe("assertKnownRequestType", () => {
  it.each(["load", "preview", "export", "release"])(
    "does not throw for the known type %s",
    (type) => {
      expect(() => assertKnownRequestType(type)).not.toThrow();
    },
  );

  it("throws for an unrecognized type, naming it in the message", () => {
    expect(() => assertKnownRequestType("detect-faces")).toThrow(
      "不支持的请求类型：detect-faces",
    );
  });

  it("throws for an empty string", () => {
    expect(() => assertKnownRequestType("")).toThrow();
  });
});
