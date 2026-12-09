// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ANALYTICS_AID_KEY,
  ANALYTICS_ENABLED_KEY,
  AnalyticsPluginProvider,
  ERROR_CODES,
  analyticsEventSchema,
  bucketFileSize,
  classifyErrorCode,
  flushAnalytics,
  getOrCreateAnonId,
  initAnalytics,
  isAnalyticsEnabled,
  parseBrowser,
  resetAnalyticsForTests,
  setAnalyticsEnabled,
  trackJob,
  usePluginWorker,
  type AnalyticsEvent,
} from "../../index";
import type { PluginWorkerRequest, PluginWorkerResponse } from "../worker-protocol";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const VALID_UUID = "11111111-2222-4333-8444-555555555555";

describe("analytics events & privacy redlines", () => {
  it("validates event allowlist and rejects unknown fields or invalid identifiers", () => {
    const valid = analyticsEventSchema.safeParse({
      event: "job_done",
      anon_id: VALID_UUID,
      plugin_id: "image-optimize",
      job_type: "optimize",
      size_bucket: "1_10mb",
      batch_size: 10,
      duration_ms: 420,
      ms_since_session_start: 15_000,
    });
    expect(valid.success).toBe(true);

    const withExtra = analyticsEventSchema.safeParse({
      event: "job_done",
      anon_id: VALID_UUID,
      plugin_id: "image-optimize",
      job_type: "optimize",
      duration_ms: 420,
      ms_since_session_start: 15_000,
      filename: "secret.jpg",
    });
    expect(withExtra.success).toBe(false);

    const withFilenameAsJobType = analyticsEventSchema.safeParse({
      event: "job_start",
      anon_id: VALID_UUID,
      plugin_id: "image-optimize",
      job_type: "secret_passport.jpg",
    });
    expect(withFilenameAsJobType.success).toBe(false);

    const withInvalidErrorCode = analyticsEventSchema.safeParse({
      event: "job_error",
      anon_id: VALID_UUID,
      plugin_id: "image-optimize",
      job_type: "optimize",
      duration_ms: 100,
      error_code: "Could not read secret.png",
    });
    expect(withInvalidErrorCode.success).toBe(false);
  });

  it("buckets file sizes accurately around 1 MiB, 10 MiB, and 100 MiB boundaries", () => {
    const mib = 1024 * 1024;
    expect(bucketFileSize(0)).toBe("lt_1mb");
    expect(bucketFileSize(mib - 1)).toBe("lt_1mb");
    expect(bucketFileSize(mib)).toBe("1_10mb");
    expect(bucketFileSize(10 * mib - 1)).toBe("1_10mb");
    expect(bucketFileSize(10 * mib)).toBe("10_100mb");
    expect(bucketFileSize(100 * mib - 1)).toBe("10_100mb");
    expect(bucketFileSize(100 * mib)).toBe("gt_100mb");
  });

  it("maps error messages to strict enum codes and never leaks filenames", () => {
    const samples = [
      new Error("Failed to decode /Users/alice/passport_2026.jpg"),
      new Error("Out of memory processing 合同扫描件_机密.pdf"),
      new Error("Unsupported format for secret-video.mkv"),
      new Error("Random failure involving salary_sheet.xlsx"),
      new DOMException("Operation aborted for invoice.pdf", "AbortError"),
    ];

    for (const sample of samples) {
      const code = classifyErrorCode(sample);
      expect(ERROR_CODES).toContain(code);
      expect(code).not.toContain("passport");
      expect(code).not.toContain("合同");
      expect(code).not.toContain("secret-video");
      expect(code).not.toContain("salary");
      expect(code).not.toContain("invoice");
    }

    expect(classifyErrorCode(samples[0])).toBe("decode_failed");
    expect(classifyErrorCode(samples[1])).toBe("oom");
    expect(classifyErrorCode(samples[2])).toBe("unsupported_format");
    expect(classifyErrorCode(samples[3])).toBe("unknown");
    expect(classifyErrorCode(samples[4])).toBe("user_cancelled");
  });

  it("parses User-Agent into low-cardinality family_major strings", () => {
    expect(
      parseBrowser(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/128.0.0.0 Safari/537.36",
      ),
    ).toBe("chrome_128");
    expect(
      parseBrowser(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15",
      ),
    ).toBe("safari_17");
    expect(parseBrowser("CustomBot/1.0")).toBe("unknown");
  });
});

describe("analytics consent, opt-out gating & transport", () => {
  beforeEach(() => {
    localStorage.clear();
    resetAnalyticsForTests();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    resetAnalyticsForTests();
    localStorage.clear();
  });

  it("respects DNT=1 by defaulting analytics to disabled", () => {
    const dntSpy = vi
      .spyOn(navigator, "doNotTrack", "get")
      .mockReturnValue("1");
    expect(isAnalyticsEnabled()).toBe(false);
    expect(getOrCreateAnonId()).toBeNull();
    dntSpy.mockRestore();
  });

  it("makes zero network calls and clears anon_id when opted out", () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(null, { status: 204 }));
    const beaconSpy = vi
      .spyOn(navigator, "sendBeacon")
      .mockReturnValue(true);

    setAnalyticsEnabled(false);
    expect(localStorage.getItem(ANALYTICS_ENABLED_KEY)).toBe("false");
    expect(localStorage.getItem(ANALYTICS_AID_KEY)).toBeNull();

    const dispose = initAnalytics({ appVersion: "1.0.0", flushIntervalMs: 0 });
    trackJob({
      pluginId: "video-compress",
      jobType: "compress",
      outcome: "done",
      durationMs: 1200,
      sizeBytes: 5 * 1024 * 1024,
      batchSize: 1,
    });
    flushAnalytics();
    dispose();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(beaconSpy).not.toHaveBeenCalled();
    expect(localStorage.getItem(ANALYTICS_AID_KEY)).toBeNull();
  });

  it("buffers and sends validated payloads with ms_since_session_start when enabled", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T00:00:00.000Z"));
    setAnalyticsEnabled(true);

    const sentPayloads: Array<{ events: AnalyticsEvent[] }> = [];
    const dispose = initAnalytics({
      appVersion: "2026.12.09",
      endpoint: "/e",
      flushIntervalMs: 0,
      send: (_endpoint, body) => {
        sentPayloads.push(JSON.parse(body) as { events: AnalyticsEvent[] });
      },
    });

    vi.advanceTimersByTime(12_345);
    trackJob({
      pluginId: "video-resize",
      jobType: "resize",
      outcome: "done",
      durationMs: 850,
      sizeBytes: 12 * 1024 * 1024,
      batchSize: 3,
    });
    flushAnalytics();
    dispose();
    vi.useRealTimers();

    expect(sentPayloads).toHaveLength(1);
    const events = sentPayloads[0]?.events ?? [];
    expect(events.map((e) => e.event)).toEqual([
      "session_start",
      "job_start",
      "job_done",
    ]);
    const done = events[2];
    expect(done).toMatchObject({
      event: "job_done",
      plugin_id: "video-resize",
      job_type: "resize",
      size_bucket: "10_100mb",
      batch_size: 3,
      duration_ms: 850,
      ms_since_session_start: 12_345,
    });
  });
});

class FakeWorker extends EventTarget {
  posted: PluginWorkerRequest[] = [];
  terminated = false;

  postMessage(message: PluginWorkerRequest): void {
    this.posted.push(message);
  }

  reply(message: PluginWorkerResponse): void {
    this.dispatchEvent(new MessageEvent("message", { data: message }));
  }

  terminate(): void {
    this.terminated = true;
  }
}

describe("usePluginWorker automatic analytics", () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  beforeEach(() => {
    localStorage.clear();
    resetAnalyticsForTests();
    setAnalyticsEnabled(true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    container?.remove();
    resetAnalyticsForTests();
    localStorage.clear();
  });

  it("tracks done, error, and unmount worker_terminated without changing promise outcomes", async () => {
    const events: AnalyticsEvent[] = [];
    const dispose = initAnalytics({
      appVersion: "1.0.0",
      flushIntervalMs: 0,
      send: (_endpoint, body) => {
        const parsed = JSON.parse(body) as { events: AnalyticsEvent[] };
        events.push(...parsed.events);
      },
    });

    const worker = new FakeWorker();
    let runFn!: ReturnType<typeof usePluginWorker>["run"];

    function Harness() {
      const { run } = usePluginWorker(() => worker as unknown as Worker);
      runFn = run;
      return null;
    }

    act(() => {
      root?.render(
        <AnalyticsPluginProvider pluginId="image-optimize">
          <Harness />
        </AnalyticsPluginProvider>,
      );
    });

    // 1. Success path
    const p1 = runFn<unknown, string>("optimize", { file: "x" });
    const req1 = worker.posted[0]!;
    worker.reply({ requestId: req1.requestId, status: "done", result: "ok" });
    await expect(p1).resolves.toBe("ok");

    // 2. Error path (with filename in error message)
    const p2 = runFn<unknown, string>("optimize", { file: "x" });
    const req2 = worker.posted[1]!;
    worker.reply({
      requestId: req2.requestId,
      status: "error",
      message: "Failed to decode private_id_card.png",
    });
    await expect(p2).rejects.toThrow("Failed to decode private_id_card.png");

    // 3. Unmount termination path
    const p3 = runFn<unknown, string>("optimize", { file: "x" });
    act(() => {
      root?.unmount();
      root = null;
    });
    await expect(p3).rejects.toThrow("Worker terminated before request completed");

    flushAnalytics();
    dispose();

    const jobEvents = events.filter((e) => e.event !== "session_start");
    expect(jobEvents.map((e) => e.event)).toEqual([
      "job_start",
      "job_done",
      "job_start",
      "job_error",
      "job_start",
      "job_error",
    ]);

    expect(jobEvents[3]).toMatchObject({
      event: "job_error",
      plugin_id: "image-optimize",
      error_code: "decode_failed",
    });
    expect(jobEvents[5]).toMatchObject({
      event: "job_error",
      plugin_id: "image-optimize",
      error_code: "worker_terminated",
    });
    expect(JSON.stringify(events)).not.toContain("private_id_card");
  });
});
