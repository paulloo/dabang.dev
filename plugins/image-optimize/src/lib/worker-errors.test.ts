import { describe, expect, it } from "vitest";
import { imageOptimizeMessages } from "../messages";
import { WORKER_FAILED, settingsErrorCode } from "../protocol";
import { describeSettingsIssue, describeWorkerError } from "./worker-errors";

const en = imageOptimizeMessages.en;
const zh = imageOptimizeMessages.zh;

describe("describeWorkerError", () => {
  it("translates the generic failure code", () => {
    expect(describeWorkerError(WORKER_FAILED, en)).toBe(en.errors.failed);
    expect(describeWorkerError(WORKER_FAILED, zh)).toBe(
      "图片处理失败，请换一张图片重试。",
    );
  });

  it("translates settings issue codes with their ranges", () => {
    expect(describeWorkerError(settingsErrorCode("method"), en)).toBe(
      "Compression effort must be a whole number from 0 to 6.",
    );
    expect(describeWorkerError(settingsErrorCode("targetWidth"), zh)).toBe(
      "目标宽度必须是 1 到 8192 之间的整数。",
    );
  });

  it("maps the Rust core's Chinese messages to English", () => {
    expect(
      describeWorkerError(
        "仅支持 JPG、PNG、BMP、WebP、GIF、TIFF 和 ICO 图片",
        en,
      ),
    ).toBe("Only JPG, PNG, BMP, WebP, GIF, TIFF and ICO images are supported.");
    expect(describeWorkerError("图片内容为空", zh)).toBe("图片内容为空");
  });

  it("keeps the decoder's detail when translating a decode failure", () => {
    expect(describeWorkerError("图片解码失败：bad marker", en)).toBe(
      "Couldn't decode the image: bad marker",
    );
  });

  it("passes unknown messages through unchanged", () => {
    expect(describeWorkerError("Worker terminated", en)).toBe(
      "Worker terminated",
    );
    expect(describeWorkerError("error:settings:bogus", en)).toBe(
      "error:settings:bogus",
    );
  });
});

describe("describeSettingsIssue", () => {
  it("fills in the range bounds", () => {
    expect(describeSettingsIssue("quality", en)).toBe(
      "Quality must be a whole number from 1 to 100.",
    );
  });
});
