import type { AnalyticsEvent } from "@repo/plugin-sdk";

export interface AnalyticsEngineDataPoint {
  indexes?: string[];
  blobs?: string[];
  doubles?: number[];
}

function formatCaps(event: {
  has_simd: boolean;
  has_webgpu: boolean;
  has_opfs: boolean;
}): string {
  const flags: string[] = [];
  if (event.has_simd) flags.push("simd");
  if (event.has_webgpu) flags.push("webgpu");
  if (event.has_opfs) flags.push("opfs");
  return flags.join(",");
}

/**
 * Maps a validated AnalyticsEvent to the Cloudflare Analytics Engine schema
 * defined in specs/010-analytics/spec.md.
 *
 * index:   anon_id
 * blob1:   event          blob2: plugin_id     blob3: job_type
 * blob4:   error_code     blob5: size_bucket   blob6: browser
 * blob7:   app_version    blob8: caps
 * double1: duration_ms    double2: batch_size  double3: ms_since_session_start
 */
export function eventToDataPoint(
  event: AnalyticsEvent,
): AnalyticsEngineDataPoint {
  switch (event.event) {
    case "session_start":
      return {
        indexes: [event.anon_id],
        blobs: [
          event.event,
          "",
          "",
          "",
          "",
          event.browser,
          event.app_version,
          formatCaps(event),
        ],
        doubles: [0, 0, 0],
      };

    case "job_start":
      return {
        indexes: [event.anon_id],
        blobs: [
          event.event,
          event.plugin_id,
          event.job_type,
          "",
          event.size_bucket ?? "",
          "",
          "",
          "",
        ],
        doubles: [0, event.batch_size ?? 0, 0],
      };

    case "job_done":
      return {
        indexes: [event.anon_id],
        blobs: [
          event.event,
          event.plugin_id,
          event.job_type,
          "",
          event.size_bucket ?? "",
          "",
          "",
          "",
        ],
        doubles: [
          event.duration_ms,
          event.batch_size ?? 0,
          event.ms_since_session_start,
        ],
      };

    case "job_error":
      return {
        indexes: [event.anon_id],
        blobs: [
          event.event,
          event.plugin_id,
          event.job_type,
          event.error_code,
          event.size_bucket ?? "",
          "",
          "",
          "",
        ],
        doubles: [event.duration_ms, event.batch_size ?? 0, 0],
      };
  }
}

export function rejectedDataPoint(): AnalyticsEngineDataPoint {
  return {
    blobs: ["_rejected"],
  };
}
