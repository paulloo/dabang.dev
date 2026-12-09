import { afterEach, describe, expect, it, vi } from "vitest";
import app from "../lib/app.js";

describe("POST /api/client-logs", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns 204 and writes structured JSON with redacted filename", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const res = await app.request("/api/client-logs", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "cf-ray": "ray-test-123",
        "cf-connecting-ip": "203.0.113.42",
      },
      body: JSON.stringify({
        app: "web",
        source: "window_error",
        name: "TypeError",
        message: "Failed parsing /Users/alice/secret.pdf",
        route: "/pricing?utm_source=x",
      }),
    });

    expect(res.status).toBe(204);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const logged = JSON.parse(String(errorSpy.mock.calls[0]?.[0])) as Record<string, unknown>;
    expect(logged).toMatchObject({
      level: "error",
      service: "dabang-dev-web",
      event: "client_error",
      requestId: "ray-test-123",
      path: "/pricing",
    });
    expect(JSON.stringify(logged)).not.toContain("203.0.113.42");
    expect(JSON.stringify(logged)).not.toContain("secret.pdf");
    expect(JSON.stringify(logged)).not.toContain("utm_source");
  });

  it("returns 204 silently for malformed JSON or oversized bodies without logging", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const badJson = await app.request("/api/client-logs", {
      method: "POST",
      body: "{bad",
    });
    expect(badJson.status).toBe(204);

    const oversized = await app.request("/api/client-logs", {
      method: "POST",
      body: "a".repeat(9000),
    });
    expect(oversized.status).toBe(204);

    expect(errorSpy).not.toHaveBeenCalled();
  });
});
