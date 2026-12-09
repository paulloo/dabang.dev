// @vitest-environment node
import { describe, expect, it } from "vitest";
import { WORKFLOW_ERROR_CODES } from "@repo/workflow-core";
import { describeStep } from "./describe-step";
import { workflowMessages } from "./messages";

describe("describeStep", () => {
  it("describes decode and remove-background with empty details in both locales", () => {
    expect(
      describeStep({ capability: "image.decode", options: {} }, "en"),
    ).toEqual({
      name: "Read image",
      detail: "",
    });
    expect(
      describeStep({ capability: "image.decode", options: {} }, "zh"),
    ).toEqual({
      name: "读取图片",
      detail: "",
    });
    expect(
      describeStep(
        { capability: "image.remove-background", options: {} },
        "en",
      ),
    ).toEqual({
      name: "Remove background",
      detail: "",
    });
    expect(
      describeStep(
        { capability: "image.remove-background", options: {} },
        "zh",
      ),
    ).toEqual({
      name: "去背景",
      detail: "",
    });
  });

  it("describes fit contain and cover with white, transparent, and custom hex backgrounds", () => {
    const contain = {
      capability: "image.fit",
      options: {
        aspect: "1:1",
        mode: "contain",
        background: "#ffffff",
        marginPct: 7.5,
      },
    };
    expect(describeStep(contain, "zh")).toEqual({
      name: "适配比例",
      detail: "1:1 · 留边 7.5% · 白底",
    });
    expect(describeStep(contain, "en")).toEqual({
      name: "Fit to ratio",
      detail: "1:1 · 7.5% margin · white",
    });

    const cover = {
      capability: "image.fit",
      options: {
        aspect: "3:4",
        mode: "cover",
        background: "#ffffff",
        marginPct: 0,
      },
    };
    expect(describeStep(cover, "zh")).toEqual({
      name: "适配比例",
      detail: "3:4 · 裁剪",
    });
    expect(describeStep(cover, "en")).toEqual({
      name: "Fit to ratio",
      detail: "3:4 · crop",
    });

    const custom = {
      capability: "image.fit",
      options: {
        aspect: "1:1",
        mode: "contain",
        background: "#123456",
        marginPct: 5,
      },
    };
    expect(describeStep(custom, "zh").detail).toBe("1:1 · 留边 5% · #123456");
    expect(describeStep(custom, "en").detail).toBe("1:1 · 5% margin · #123456");

    const transparent = {
      capability: "image.fit",
      options: {
        aspect: "1:1",
        mode: "contain",
        background: "transparent",
        marginPct: 0,
      },
    };
    expect(describeStep(transparent, "zh").detail).toBe("1:1 · 透明");
    expect(describeStep(transparent, "en").detail).toBe("1:1 · transparent");
  });

  it("describes resize in both locales", () => {
    const step = {
      capability: "image.resize",
      options: { longSide: 2000, upscale: false },
    };
    expect(describeStep(step, "zh")).toEqual({
      name: "缩放",
      detail: "长边 2000px",
    });
    expect(describeStep(step, "en")).toEqual({
      name: "Resize",
      detail: "long side 2000px",
    });
  });

  it("describes encode with and without maxBytes in both locales", () => {
    const plainJpeg = {
      capability: "image.encode",
      options: { format: "jpeg", quality: 0.9, background: "#ffffff" },
    };
    expect(describeStep(plainJpeg, "zh")).toEqual({
      name: "导出",
      detail: "JPEG · 质量 90%",
    });
    expect(describeStep(plainJpeg, "en")).toEqual({
      name: "Export",
      detail: "JPEG · quality 90%",
    });

    const cappedJpeg = {
      capability: "image.encode",
      options: {
        format: "jpeg",
        quality: 0.9,
        background: "#ffffff",
        maxBytes: 2_000_000,
      },
    };
    expect(describeStep(cappedJpeg, "zh").detail).toBe(
      "JPEG · 质量 90% · ≤ 2.0 MB",
    );
    expect(describeStep(cappedJpeg, "en").detail).toBe(
      "JPEG · quality 90% · ≤ 2.0 MB",
    );

    const png = {
      capability: "image.encode",
      options: { format: "png", quality: 1, background: "#ffffff" },
    };
    expect(describeStep(png, "en").detail).toBe("PNG");
  });

  it("falls back to raw capability id for unknown capabilities", () => {
    expect(
      describeStep({ capability: "pdf.extract", options: {} }, "en"),
    ).toEqual({
      name: "pdf.extract",
      detail: "",
    });
  });

  it("localizes every workflow error code in both locales", () => {
    for (const code of WORKFLOW_ERROR_CODES) {
      expect(workflowMessages.en.errors[code].length).toBeGreaterThan(0);
      expect(workflowMessages.zh.errors[code].length).toBeGreaterThan(0);
    }
    expect(workflowMessages.en.errors.model_not_ready).toBe(
      "Background removal model isn't loaded",
    );
    expect(workflowMessages.zh.errors.size_limit_unreachable).toBe(
      "降到最低质量仍超过体积上限",
    );
  });
});
