import { describe, expect, it } from "vitest";
import {
  MODEL_DOWNLOAD_FAILED_PREFIX,
  isModelDownloadFailure,
  localizeModelError,
  modelCoreMessages,
} from "./messages";

const RAW = `${modelCoreMessages.en.downloadFailed} (https://a.test/m → HTTP 503)`;

describe("model-core messages", () => {
  it("the English download message starts with the stable prefix", () => {
    expect(
      modelCoreMessages.en.downloadFailed.startsWith(
        MODEL_DOWNLOAD_FAILED_PREFIX,
      ),
    ).toBe(true);
  });

  it("recognises download failures from an Error or a bare message", () => {
    expect(isModelDownloadFailure(new Error(RAW))).toBe(true);
    expect(isModelDownloadFailure(RAW)).toBe(true);
    expect(isModelDownloadFailure(new Error("boom"))).toBe(false);
    expect(isModelDownloadFailure(42)).toBe(false);
  });

  it("localises the download failure and keeps the per-mirror detail", () => {
    expect(localizeModelError(RAW, "en")).toBe(RAW);
    expect(localizeModelError(RAW, "zh")).toBe(
      "模型下载失败：所有下载源均不可用，请检查网络后重试。（https://a.test/m → HTTP 503）",
    );
  });

  it("passes unrelated messages through unchanged", () => {
    expect(localizeModelError("something else", "zh")).toBe("something else");
  });
});
