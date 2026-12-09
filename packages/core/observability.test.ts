import { describe, expect, it, vi } from "vitest";
import {
  createClientErrorReporter,
  createStructuredLogger,
  parseClientErrorReport,
  redactUrlPath,
  sanitizeClientStack,
  sanitizeLogText,
  serializeError,
} from "./observability";

describe("observability utilities", () => {
  it("strips query strings and hashes from URLs and paths", () => {
    expect(
      redactUrlPath("https://dabang.dev/tiktok/callback?code=secret&state=xyz#frag"),
    ).toBe("/tiktok/callback");
    expect(redactUrlPath("/yinrui/demos?token=abc123")).toBe("/yinrui/demos");
    expect(redactUrlPath("")).toBe("/");
  });

  it("redacts emails, bearer tokens, local paths, and user filenames while preserving bundle extensions", () => {
    const raw =
      "Failed to decode /Users/alice/Desktop/invoice_2026.pdf for alice@example.com with Bearer eyJabc.def.ghi in app-abc123.js";
    const cleaned = sanitizeLogText(raw);
    expect(cleaned).not.toContain("alice");
    expect(cleaned).not.toContain("invoice_2026.pdf");
    expect(cleaned).not.toContain("eyJabc");
    expect(cleaned).toContain("[email]");
    expect(cleaned).toContain("Bearer [redacted]");
    expect(cleaned).toContain("[path]");
    expect(cleaned).toContain("app-abc123.js");
  });

  it("redacts Windows paths and standalone user filenames", () => {
    const raw = "Cannot open C:\\Users\\bob\\secret_photo.jpg or 合同扫描件.pdf";
    const cleaned = sanitizeLogText(raw);
    expect(cleaned).not.toContain("bob");
    expect(cleaned).not.toContain("secret_photo.jpg");
    expect(cleaned).not.toContain("合同扫描件.pdf");
  });

  it("sanitizes browser stacks by removing origins and query strings", () => {
    const stack = [
      "TypeError: Boom",
      "    at render (https://app.dabang.dev/_studio/assets/index-123.js?v=1:42:10)",
      "    at run (file:///Users/alice/test.js:1:2)",
    ].join("\n");
    const sanitized = sanitizeClientStack(stack);
    expect(sanitized).toBeDefined();
    expect(sanitized).not.toContain("https://app.dabang.dev");
    expect(sanitized).not.toContain("?v=1");
    expect(sanitized).not.toContain("alice");
    expect(sanitized).toContain("/_studio/assets/index-123.js:42:10");
  });

  it("emits single-line structured JSON logs with level derived from status", () => {
    const lines: Array<{ level: string; parsed: Record<string, unknown> }> = [];
    const logger = createStructuredLogger({
      service: "dabang-dev-api",
      env: "production",
      sink(level, line) {
        lines.push({ level, parsed: JSON.parse(line) as Record<string, unknown> });
      },
    });

    logger.logRequest({
      requestId: "ray-1",
      method: "GET",
      url: "https://dabang.dev/tiktok/callback?code=secret",
      status: 200,
      durationMs: 12.6,
      colo: "SJC",
      country: "US",
    });
    logger.logRequest({
      requestId: "ray-2",
      method: "POST",
      url: "/api/trpc/user.me",
      status: 500,
      durationMs: 45,
    });

    expect(lines).toHaveLength(2);
    expect(lines[0]?.level).toBe("info");
    expect(lines[0]?.parsed).toMatchObject({
      service: "dabang-dev-api",
      env: "production",
      event: "http_request",
      requestId: "ray-1",
      path: "/tiktok/callback",
      status: 200,
      durationMs: 13,
      colo: "SJC",
      country: "US",
    });
    expect(lines[1]?.level).toBe("error");
    expect(lines[1]?.parsed.status).toBe(500);
  });

  it("validates and sanitizes client error reports with strict allowlists", () => {
    expect(parseClientErrorReport(null)).toBeNull();
    expect(
      parseClientErrorReport({
        app: "unknown",
        source: "window_error",
        name: "Error",
        message: "x",
        route: "/",
      }),
    ).toBeNull();

    const parsed = parseClientErrorReport({
      app: "studio",
      source: "window_error",
      name: "Error",
      message: "Failed reading secret-passport.png",
      route: "/image-optimize?debug=1",
      appVersion: "2026.12.09",
      extraField: "ignored",
    });
    expect(parsed).toEqual({
      app: "studio",
      source: "window_error",
      name: "Error",
      message: "Failed reading [file]",
      route: "/image-optimize",
      appVersion: "2026.12.09",
    });
    expect(Object.prototype.hasOwnProperty.call(parsed, "extraField")).toBe(false);
  });

  it("deduplicates, rate-limits, and respects opt-out in client error reporter", () => {
    const send = vi.fn();
    let enabled = false;
    const reporter = createClientErrorReporter({
      app: "studio",
      endpoint: "/api/client-logs",
      maxReportsPerSession: 2,
      isEnabled: () => enabled,
      send,
    });

    expect(reporter.report(new Error("boom"), "window_error")).toBe(false);
    expect(send).not.toHaveBeenCalled();

    enabled = true;
    expect(reporter.report(new Error("boom"), "window_error")).toBe(true);
    // Duplicate is suppressed
    expect(reporter.report(new Error("boom"), "window_error")).toBe(false);
    expect(reporter.report(new Error("second"), "unhandled_rejection")).toBe(true);
    // Exceeds session cap
    expect(reporter.report(new Error("third"), "manual")).toBe(false);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("serializes Error instances safely", () => {
    const err = serializeError(new TypeError("Invalid file /home/user/tax.pdf"));
    expect(err.name).toBe("TypeError");
    expect(err.message).not.toContain("tax.pdf");
    expect(err.message).not.toContain("/home/user");
  });
});
