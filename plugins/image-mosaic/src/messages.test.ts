import { describe, expect, it } from "vitest";
import { IMAGE_CORE_ERRORS } from "@repo/image-core";
import { MODEL_DOWNLOAD_FAILED_PREFIX } from "@repo/model-core";
import { FACE_ERRORS } from "./lib/face-dispatch";
import { WORKER_ERRORS } from "./lib/worker-dispatch";
import { GENERIC_ERROR, imageMosaicMessages, localizeError } from "./messages";

describe("文案常量", () => {
  it("空结果文案不得声称“图中没有人脸”，只能说明模型没识别到、可以手动框选", () => {
    const { en, zh } = imageMosaicMessages;
    expect(zh.noFaces).toContain("没有识别到");
    expect(zh.noFaces).toContain("手动框选");
    expect(zh.noFaces).not.toContain("图中没有人脸");
    expect(en.noFaces).toContain("No faces detected");
    expect(en.noFaces).toContain("manually");
    expect(en.noFaces).not.toMatch(/no faces in/i);
  });

  it("首次确认文案说明一次性下载体积与离线打码", () => {
    const { en, zh } = imageMosaicMessages;
    expect(zh.faceConfirm).toContain("227 KB");
    expect(zh.faceConfirm).toContain("一次性下载");
    expect(zh.faceConfirm).toContain("不需要联网");
    expect(en.faceConfirm).toContain("227 KB");
    expect(en.faceConfirm).toContain("one-time");
    expect(en.faceConfirm).toContain("offline");
  });
});

describe("localizeError", () => {
  it("translates pixel-worker errors", () => {
    expect(localizeError(WORKER_ERRORS.noImage, "zh")).toBe(
      "请先选择一张图片。",
    );
    expect(localizeError(WORKER_ERRORS.noImage, "en")).toBe(
      WORKER_ERRORS.noImage,
    );
  });

  it("translates face-worker errors", () => {
    expect(localizeError(FACE_ERRORS.failed, "zh")).toBe(
      "人脸识别失败，请重试或手动框选。",
    );
    expect(localizeError(FACE_ERRORS.outOfMemory, "zh")).toContain("内存不足");
  });

  it("translates the generic sentinel", () => {
    expect(localizeError(GENERIC_ERROR, "zh")).toBe("处理失败，请重试。");
    expect(localizeError(GENERIC_ERROR, "en")).toBe(GENERIC_ERROR);
  });

  it("delegates model-core download failures", () => {
    const download = `${MODEL_DOWNLOAD_FAILED_PREFIX} no download source is reachable. Check your connection and try again. (a: 404)`;
    expect(localizeError(download, "zh")).toContain("模型下载失败");
  });

  it("delegates image-core errors", () => {
    expect(localizeError(IMAGE_CORE_ERRORS.invalidSize, "zh")).not.toBe(
      IMAGE_CORE_ERRORS.invalidSize,
    );
  });

  it("passes unknown text through", () => {
    expect(localizeError("boom", "zh")).toBe("boom");
  });
});
