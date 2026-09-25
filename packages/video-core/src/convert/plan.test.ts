import {
  QUALITY_HIGH,
  QUALITY_LOW,
  QUALITY_MEDIUM,
  type Quality,
} from "mediabunny";
import { setLocale } from "@repo/i18n";
import { beforeEach, describe, expect, it } from "vitest";
import {
  H264_FALLBACK,
  describePlanFallback,
  pickOutputPlan,
  sourceContainer,
  type ConversionRequest,
  type EncodeProbe,
  type QualityLevel,
} from "./plan";
import type { SourceInfo } from "../queue/types";

const source: SourceInfo = {
  width: 1920,
  height: 1080,
  codec: "avc",
  canDecode: true,
};

const allowAll: EncodeProbe = {
  video: async () => true,
  audio: async () => true,
};

const noH264: EncodeProbe = {
  video: async (codec) => codec !== "avc",
  audio: async () => true,
};

const noVp9: EncodeProbe = {
  video: async (codec) => codec !== "vp9" && codec !== "avc",
  audio: async () => true,
};

const request = (over: Partial<ConversionRequest> = {}): ConversionRequest => ({
  container: "source",
  quality: "medium",
  target: null,
  ...over,
});

describe("sourceContainer", () => {
  it("keeps webm as webm", () => {
    expect(sourceContainer("clip.webm")).toBe("webm");
    expect(sourceContainer("clip.ogv")).toBe("webm");
  });

  it("maps mp4-family and everything else to mp4", () => {
    expect(sourceContainer("clip.mp4")).toBe("mp4");
    expect(sourceContainer("clip.mov")).toBe("mp4");
    expect(sourceContainer("clip.mkv")).toBe("mp4");
    expect(sourceContainer("clip.avi")).toBe("mp4");
    expect(sourceContainer("noextension")).toBe("mp4");
  });

  it("is case-insensitive", () => {
    expect(sourceContainer("CLIP.WEBM")).toBe("webm");
  });
});

describe("pickOutputPlan", () => {
  beforeEach(() => setLocale("en"));

  it("keeps the source container and picks avc + aac for mp4", async () => {
    const { plan, fallbackNotice } = await pickOutputPlan(
      request(),
      source,
      "clip.mp4",
      allowAll,
    );
    expect(plan.container).toBe("mp4");
    expect(plan.video.codec).toBe("avc");
    expect(plan.audio.codec).toBe("aac");
    expect(fallbackNotice).toBeNull();
  });

  it("keeps the source container and picks vp9 + opus for webm", async () => {
    const { plan } = await pickOutputPlan(
      request(),
      source,
      "clip.webm",
      allowAll,
    );
    expect(plan.container).toBe("webm");
    expect(plan.video.codec).toBe("vp9");
    expect(plan.audio.codec).toBe("opus");
  });

  it("falls back from mp4 to webm with a notice when H.264 cannot be encoded", async () => {
    const { plan, fallbackNotice } = await pickOutputPlan(
      request(),
      source,
      "clip.mp4",
      noH264,
    );
    expect(plan.container).toBe("webm");
    expect(plan.video.codec).toBe("vp9");
    expect(fallbackNotice).toBe(describePlanFallback(H264_FALLBACK));
  });

  it("reports the H.264 fallback as a locale-independent code", async () => {
    const { fallback } = await pickOutputPlan(
      request(),
      source,
      "clip.mp4",
      noH264,
    );
    expect(fallback).toBe("h264-unavailable");
  });

  it("resolves the fallback notice in Chinese when the locale is zh", async () => {
    setLocale("zh");
    const { fallbackNotice } = await pickOutputPlan(
      request(),
      source,
      "clip.mp4",
      noH264,
    );
    expect(fallbackNotice).toBe(
      "此浏览器无法编码 H.264，将改为输出 WebM（VP9/VP8 + Opus）。",
    );
    expect(describePlanFallback(H264_FALLBACK)).toContain("WebM");
  });

  it("falls back from vp9 to vp8 without a notice", async () => {
    const { plan, fallbackNotice } = await pickOutputPlan(
      request({ container: "webm" }),
      source,
      "clip.mp4",
      noVp9,
    );
    expect(plan.video.codec).toBe("vp8");
    expect(fallbackNotice).toBeNull();
  });

  it("honours an explicit container over the source extension", async () => {
    const { plan } = await pickOutputPlan(
      request({ container: "webm" }),
      source,
      "clip.mp4",
      allowAll,
    );
    expect(plan.container).toBe("webm");
  });

  it("omits dimensions when no target is requested", async () => {
    const { plan } = await pickOutputPlan(
      request(),
      source,
      "clip.mp4",
      allowAll,
    );
    expect(plan.video.width).toBeUndefined();
    expect(plan.video.height).toBeUndefined();
    expect(plan.video.fit).toBeUndefined();
  });

  it("passes the requested target through, fit included", async () => {
    const { plan } = await pickOutputPlan(
      request({ target: { width: 1080, height: 1920, fit: "cover" } }),
      source,
      "clip.mp4",
      allowAll,
    );
    expect(plan.video.width).toBe(1080);
    expect(plan.video.height).toBe(1920);
    expect(plan.video.fit).toBe("cover");
  });

  it("throws when the browser can encode neither vp9 nor vp8", async () => {
    const nothing: EncodeProbe = {
      video: async () => false,
      audio: async () => true,
    };
    await expect(
      pickOutputPlan(request(), source, "clip.mp4", nothing),
    ).rejects.toThrow("can't encode any supported video format");
  });

  // Regression guard for the mapping table itself: without this, transposing
  // `low` and `high` in QUALITY_BY_LEVEL would silently flip output quality
  // for both plugins with no other test failing.
  describe("quality → mediabunny bitrate mapping", () => {
    const EXPECTED_QUALITY_BY_LEVEL: Record<QualityLevel, Quality> = {
      low: QUALITY_LOW,
      medium: QUALITY_MEDIUM,
      high: QUALITY_HIGH,
    };

    it.each(
      Object.entries(EXPECTED_QUALITY_BY_LEVEL) as [QualityLevel, Quality][],
    )(
      "maps quality %s to the matching mediabunny QUALITY_* constant for both video and audio",
      async (quality, expectedBitrate) => {
        const { plan } = await pickOutputPlan(
          request({ quality }),
          source,
          "clip.mp4",
          allowAll,
        );
        expect(plan.video.bitrate).toBe(expectedBitrate);
        expect(plan.audio.bitrate).toBe(expectedBitrate);
      },
    );
  });

  describe("crop", () => {
    it("passes a crop rectangle through to the plan untouched", async () => {
      const crop = { left: 100, top: 50, width: 800, height: 600 };
      const { plan } = await pickOutputPlan(
        request({ crop, target: { width: 800, height: 600, fit: "fill" } }),
        source,
        "clip.mp4",
        allowAll,
      );
      expect(plan.video.crop).toEqual(crop);
    });

    it("leaves crop undefined when the request has none", async () => {
      const { plan } = await pickOutputPlan(
        request(),
        source,
        "clip.mp4",
        allowAll,
      );
      expect(plan.video.crop).toBeUndefined();
    });
  });
});
