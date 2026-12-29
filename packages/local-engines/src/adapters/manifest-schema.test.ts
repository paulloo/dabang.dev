import { describe, expect, it } from "vitest";
import { compileDeclarativeOptionsSchema } from "./manifest-schema";

describe("declarative option constraints", () => {
  const schema = compileDeclarativeOptionsSchema({
    type: "object",
    properties: {
      text: {
        type: "string",
        default: "CONFIDENTIAL",
        pattern: "[^@%\\\\\\n\\r][^%\\\\\\n\\r]{0,199}",
        maxLength: 200,
      },
      pages: {
        type: "string",
        default: "1-1",
        pattern:
          "r?([0-9]{1,6}|z)(-r?([0-9]{1,6}|z))?(,r?([0-9]{1,6}|z)(-r?([0-9]{1,6}|z))?)*(:(odd|even))?",
      },
      free: { type: "string" },
    },
  });

  it("accepts benign values", () => {
    expect(
      schema.safeParse({ text: "© ACME 2026", pages: "1,3-z" }).success,
    ).toBe(true);
  });

  it("rejects ImageMagick file-read and escape payloads", () => {
    expect(schema.safeParse({ text: "@/etc/passwd" }).success).toBe(false);
    expect(schema.safeParse({ text: "%[exif:*]" }).success).toBe(false);
  });

  it("rejects qpdf response files and extra inputs in page specs", () => {
    expect(schema.safeParse({ pages: "@args.txt" }).success).toBe(false);
    expect(schema.safeParse({ pages: "1-2 other.pdf" }).success).toBe(false);
  });

  it("caps unconstrained strings", () => {
    expect(schema.safeParse({ free: "x".repeat(5000) }).success).toBe(false);
  });
});
