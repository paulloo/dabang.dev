// @vitest-environment node
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { AnalyticsEngineDataPoint } from "../lib/analytics-datapoint";
import type { WorkerEnv } from "./config";
import app from "./index";

const VALID_UUID = "11111111-2222-4333-8444-555555555555";
let env: WorkerEnv;

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  env = {
    ASSETS: { fetch: async () => new Response("asset") },
    PRO_RATE_LIMITER: { limit: async () => ({ success: true }) },
    CREEM_API_KEY: "k",
    PRO_SIGNING_JWK: JSON.stringify(jwk),
    CREEM_API_BASE: "https://test-api.creem.io",
    CREEM_PRO_PRODUCT_ID: "prod_pro",
    PRO_SUCCESS_URL: "http://localhost:5173/pro/success",
    PRO_MODE: "test",
    PRO_SIGNING_KID: "k1",
  };
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("worker entry", () => {
  it("returns not_found for unknown /api/pro routes", async () => {
    const res = await app.request(
      "/api/pro/unknown",
      { method: "POST", body: "{}" },
      env,
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });

  it("returns not_found for other /api routes", async () => {
    const res = await app.request("/api/other", {}, env);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({
      ok: false,
      error: { code: "not_found" },
    });
  });

  it("serves everything else from assets", async () => {
    const res = await app.request("/some/page", {}, env);
    expect(await res.text()).toBe("asset");
  });
});

describe("POST /e analytics ingestion", () => {
  it("writes valid events to Analytics Engine and rejects invalid items while returning 204", async () => {
    const written: AnalyticsEngineDataPoint[] = [];
    const testEnv: WorkerEnv = {
      ...env,
      STUDIO_EVENTS: {
        writeDataPoint(point) {
          written.push(point);
        },
      },
    };

    const res = await app.request(
      "/e",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "198.51.100.7",
        },
        body: JSON.stringify({
          events: [
            {
              event: "session_start",
              anon_id: VALID_UUID,
              browser: "chrome_128",
              app_version: "2026.12.09",
              has_simd: true,
              has_webgpu: false,
              has_opfs: true,
            },
            {
              event: "job_done",
              anon_id: VALID_UUID,
              plugin_id: "image-optimize",
              job_type: "optimize",
              size_bucket: "1_10mb",
              batch_size: 4,
              duration_ms: 310,
              ms_since_session_start: 8_200,
            },
            {
              event: "job_done",
              anon_id: VALID_UUID,
              plugin_id: "image-optimize",
              job_type: "optimize",
              duration_ms: 100,
              ms_since_session_start: 1000,
              filename: "secret.png",
            },
          ],
        }),
      },
      testEnv,
    );

    expect(res.status).toBe(204);
    expect(written).toHaveLength(3);
    expect(written[0]).toEqual({
      indexes: [VALID_UUID],
      blobs: [
        "session_start",
        "",
        "",
        "",
        "",
        "chrome_128",
        "2026.12.09",
        "simd,opfs",
      ],
      doubles: [0, 0, 0],
    });
    expect(written[1]).toEqual({
      indexes: [VALID_UUID],
      blobs: [
        "job_done",
        "image-optimize",
        "optimize",
        "",
        "1_10mb",
        "",
        "",
        "",
      ],
      doubles: [310, 4, 8_200],
    });
    expect(written[2]).toEqual({ blobs: ["_rejected"] });
    expect(JSON.stringify(written)).not.toContain("198.51.100.7");
    expect(JSON.stringify(written)).not.toContain("secret.png");
  });

  it("returns 204 and records _rejected for malformed JSON or oversized batch", async () => {
    const written: AnalyticsEngineDataPoint[] = [];
    const testEnv: WorkerEnv = {
      ...env,
      STUDIO_EVENTS: {
        writeDataPoint(point) {
          written.push(point);
        },
      },
    };

    const bad = await app.request(
      "/e",
      { method: "POST", body: "{oops" },
      testEnv,
    );
    expect(bad.status).toBe(204);

    const oversized = await app.request(
      "/e",
      { method: "POST", body: "x".repeat(17 * 1024) },
      testEnv,
    );
    expect(oversized.status).toBe(204);

    const tooMany = await app.request(
      "/e",
      {
        method: "POST",
        body: JSON.stringify({
          events: Array.from({ length: 51 }, () => ({})),
        }),
      },
      testEnv,
    );
    expect(tooMany.status).toBe(204);

    expect(written).toEqual([
      { blobs: ["_rejected"] },
      { blobs: ["_rejected"] },
      { blobs: ["_rejected"] },
    ]);
  });
});

describe("POST /api/client-logs in studio worker", () => {
  it("logs sanitized structured error and returns 204", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await app.request(
      "/api/client-logs",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "198.51.100.9",
        },
        body: JSON.stringify({
          app: "studio",
          source: "window_error",
          name: "RangeError",
          message: "OOM reading /Users/bob/confidential.mp4",
          route: "/video-compress?foo=bar",
        }),
      },
      env,
    );
    expect(res.status).toBe(204);
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const line = String(errorSpy.mock.calls[0]?.[0]);
    expect(line).not.toContain("198.51.100.9");
    expect(line).not.toContain("confidential.mp4");
    expect(line).not.toContain("foo=bar");
    expect(JSON.parse(line)).toMatchObject({
      service: "dabang-dev-studio",
      event: "client_error",
      path: "/video-compress",
    });
  });
});

describe("POST /api/feedback", () => {
  it("accepts valid submission, logs structured user_feedback, and writes low-cardinality datapoint without message or contact", async () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const written: AnalyticsEngineDataPoint[] = [];
    const testEnv: WorkerEnv = {
      ...env,
      STUDIO_EVENTS: {
        writeDataPoint(point) {
          written.push(point);
        },
      },
    };

    const res = await app.request(
      "/api/feedback",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "198.51.100.42",
        },
        body: JSON.stringify({
          category: "template_request",
          message: "  Please add a Douyin cover template!  ",
          page: " /workflows?utm=test#grid ",
          locale: "zh",
          contact: "  @creator  ",
        }),
      },
      testEnv,
    );

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true });

    const logEntries = infoSpy.mock.calls.map(
      (call) => JSON.parse(String(call[0])) as Record<string, unknown>,
    );
    const feedbackLog = logEntries.find(
      (entry) => entry.event === "user_feedback",
    );
    expect(feedbackLog).toMatchObject({
      service: "dabang-dev-studio",
      level: "info",
      event: "user_feedback",
      path: "/workflows",
      message: "Please add a Douyin cover template!",
      meta: {
        category: "template_request",
        locale: "zh",
        contact: "@creator",
      },
    });
    expect(JSON.stringify(feedbackLog)).not.toContain("198.51.100.42");
    expect(JSON.stringify(feedbackLog)).not.toContain("utm=test");

    expect(written).toEqual([
      {
        blobs: ["feedback", "template_request", "/workflows", "zh"],
        doubles: [1],
      },
    ]);
    expect(JSON.stringify(written)).not.toContain("Douyin");
    expect(JSON.stringify(written)).not.toContain("@creator");
  });

  it("treats empty contact as omitted and fails open when PRO_RATE_LIMITER is absent", async () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const envWithoutLimiter: WorkerEnv = { ...env };
    delete envWithoutLimiter.PRO_RATE_LIMITER;

    const res = await app.request(
      "/api/feedback",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "idea",
          message: "Batch rename preset would be great",
          page: "/image-optimize",
          locale: "en",
          contact: "   ",
        }),
      },
      envWithoutLimiter,
    );

    expect(res.status).toBe(201);
    const logEntries = infoSpy.mock.calls.map(
      (call) => JSON.parse(String(call[0])) as Record<string, unknown>,
    );
    const feedbackLog = logEntries.find(
      (entry) => entry.event === "user_feedback",
    );
    expect(feedbackLog).toMatchObject({
      event: "user_feedback",
      path: "/image-optimize",
      meta: {
        category: "idea",
        locale: "en",
      },
    });
    expect(
      (feedbackLog?.meta as Record<string, unknown>)?.contact,
    ).toBeUndefined();
  });

  it("returns 400 for invalid payloads", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const cases = [
      "not json",
      JSON.stringify({}),
      JSON.stringify({
        category: "unknown",
        message: "Valid length message",
        page: "/",
        locale: "en",
      }),
      JSON.stringify({
        category: "bug",
        message: "hi",
        page: "/",
        locale: "en",
      }),
      JSON.stringify({
        category: "bug",
        message: "a".repeat(501),
        page: "/",
        locale: "en",
      }),
      JSON.stringify({
        category: "bug",
        message: "Valid message",
        page: "https://example.com/workflows",
        locale: "en",
      }),
      JSON.stringify({
        category: "bug",
        message: "Valid message",
        page: "/",
        locale: "fr",
      }),
      JSON.stringify({
        category: "bug",
        message: "Valid message",
        page: "/",
        locale: "en",
        contact: "c".repeat(121),
      }),
    ];

    for (const body of cases) {
      const res = await app.request(
        "/api/feedback",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        },
        env,
      );
      expect(res.status).toBe(400);
    }
  });

  it("returns 413 when payload exceeds 4096 bytes", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const oversizedBody = JSON.stringify({
      category: "bug",
      message: "x".repeat(4100),
      page: "/",
      locale: "en",
    });

    const res = await app.request(
      "/api/feedback",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: oversizedBody,
      },
      env,
    );

    expect(res.status).toBe(413);
  });

  it("returns 429 rate_limited when PRO_RATE_LIMITER rejects", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const throttledEnv: WorkerEnv = {
      ...env,
      PRO_RATE_LIMITER: { limit: async () => ({ success: false }) },
    };

    const res = await app.request(
      "/api/feedback",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category: "bug",
          message: "Something broke on export",
          page: "/workflows",
          locale: "en",
        }),
      },
      throttledEnv,
    );

    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: "rate_limited" });
  });

  it("uses isolated rate-limit keys per endpoint and blocks cross-origin feedback POSTs", async () => {
    const keys: string[] = [];
    const trackedEnv: WorkerEnv = {
      ...env,
      PRO_RATE_LIMITER: {
        limit: async ({ key }) => {
          keys.push(key);
          return { success: true };
        },
      },
    };

    const crossOrigin = await app.request(
      "/api/feedback",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://evil.example",
          "Sec-Fetch-Site": "cross-site",
          "cf-connecting-ip": "198.51.100.55",
        },
        body: JSON.stringify({
          category: "bug",
          message: "Cross-site attempt",
          page: "/",
          locale: "en",
        }),
      },
      trackedEnv,
    );
    expect(crossOrigin.status).toBe(403);

    await app.request(
      "/api/feedback",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "198.51.100.55",
        },
        body: JSON.stringify({
          category: "bug",
          message: "Legit feedback",
          page: "/",
          locale: "en",
        }),
      },
      trackedEnv,
    );
    await app.request(
      "/api/client-logs",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "198.51.100.55",
        },
        body: "{}",
      },
      trackedEnv,
    );
    await app.request(
      "/e",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "cf-connecting-ip": "198.51.100.55",
        },
        body: "{}",
      },
      trackedEnv,
    );

    expect(keys).toEqual([
      "feedback:198.51.100.55",
      "logs:198.51.100.55",
      "e:198.51.100.55",
    ]);
  });
});
