import { describe, expect, it } from "vitest";
import { WORKFLOW_ERROR_CODES, codeOf, failure } from "./errors";

describe("workflow errors", () => {
  it("round-trips every defined error code through an Error message", () => {
    for (const code of WORKFLOW_ERROR_CODES) {
      expect(codeOf(failure(code))).toBe(code);
    }
  });

  it("maps AbortError to cancelled", () => {
    expect(codeOf(new DOMException("x", "AbortError"))).toBe("cancelled");
  });

  it.each([
    new Error("boom"),
    "string",
    null,
    undefined,
    new Error("wf:not_a_code"),
  ])("maps unknown %j to internal_error", (error) => {
    expect(codeOf(error)).toBe("internal_error");
  });
});
