import { describe, expect, it } from "vitest";
import {
  WORKER_ERRORS,
  assertKnownRequestType,
  errorMessage,
} from "./worker-dispatch";

describe("errorMessage", () => {
  it("returns an Error's own message", () => {
    expect(errorMessage(new Error("解码失败"))).toBe("解码失败");
  });

  it("returns a thrown string as-is", () => {
    expect(errorMessage("坏消息")).toBe("坏消息");
  });

  it("falls back to the English generic message for non-Error, non-string values", () => {
    expect(errorMessage(undefined)).toBe(WORKER_ERRORS.processFailed);
    expect(errorMessage({ code: 500 })).toBe(WORKER_ERRORS.processFailed);
    expect(errorMessage(42)).toBe(WORKER_ERRORS.processFailed);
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
      "Unsupported request type: detect-faces",
    );
  });

  it("throws for an empty string", () => {
    expect(() => assertKnownRequestType("")).toThrow();
  });
});
