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
      blobs: ["session_start", "", "", "", "", "chrome_128", "2026.12.09", "simd,opfs"],
      doubles: [0, 0, 0],
    });
    expect(written[1]).toEqual({
      indexes: [VALID_UUID],
      blobs: ["job_done", "image-optimize", "optimize", "", "1_10mb", "", "", ""],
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

    const bad = await app.request("/e", { method: "POST", body: "{oops" }, testEnv);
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
        body: JSON.stringify({ events: Array.from({ length: 51 }, () => ({})) }),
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
