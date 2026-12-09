import { describe, expect, it } from "vitest";
import {
  TOOL_CATALOG,
  WORKFLOW_CATALOG,
  buildInstantReply,
  buildSystemPrompt,
  getToolItem,
  getWorkflowItem,
  matchLocalAction,
  parseLlmActionBlock,
} from "./actions";

describe("workflow and tool catalogs", () => {
  it("exposes all 5 image workflows and 9 standalone local tools", () => {
    expect(WORKFLOW_CATALOG).toHaveLength(5);
    expect(TOOL_CATALOG).toHaveLength(9);

    const amazon = getWorkflowItem("amazon-main");
    expect(amazon.title.en).toBe("Amazon Main Image");
    expect(amazon.title.zh).toBe("亚马逊商品主图");
    expect(amazon.steps).toEqual([
      "Decode",
      "Fit 1:1 #FFFFFF",
      "Resize 2000px",
      "JPEG",
    ]);

    expect(getToolItem("/pdf-toolkit").title.zh).toBe("PDF 工具箱");
    expect(getWorkflowItem("unknown-workflow")).toBeUndefined();
    expect(getToolItem("/unknown-route")).toBeUndefined();
  });
});

describe("matchLocalAction", () => {
  it("matches all 5 image workflows and background removal flags", () => {
    expect(
      matchLocalAction("帮我把这几张商品图做成亚马逊主图，去背景", 3),
    ).toEqual({
      type: "workflow",
      templateId: "amazon-main",
      removeBackground: true,
    });

    expect(
      matchLocalAction("Prepare product photos for Shopify store", 0),
    ).toEqual({
      type: "workflow",
      templateId: "shopify-product",
      removeBackground: false,
    });

    expect(matchLocalAction("做小红书 3:4 封面图", 1)).toEqual({
      type: "workflow",
      templateId: "xiaohongshu-note",
      removeBackground: false,
    });

    expect(matchLocalAction("YouTube thumbnail under 2MB", 0)).toEqual({
      type: "workflow",
      templateId: "youtube-thumbnail",
      removeBackground: false,
    });

    expect(matchLocalAction("TikTok Shop 商品图", 0)).toEqual({
      type: "workflow",
      templateId: "tiktok-shop",
      removeBackground: false,
    });

    expect(
      matchLocalAction("TikTok Shop product photos with cutout", 2),
    ).toEqual({
      type: "workflow",
      templateId: "tiktok-shop",
      removeBackground: true,
    });
  });

  it("forces removeBackground=false for non-product crop workflows", () => {
    expect(matchLocalAction("做小红书 3:4 封面图并去背景", 1)).toEqual({
      type: "workflow",
      templateId: "xiaohongshu-note",
      removeBackground: false,
    });
  });

  it("matches all 9 standalone local tools in English and Chinese", () => {
    expect(matchLocalAction("清除照片 EXIF 和 GPS 定位", 0)).toEqual({
      type: "tool",
      route: "/image-privacy",
    });

    expect(matchLocalAction("给图片打码 / 模糊人脸", 0)).toEqual({
      type: "tool",
      route: "/image-mosaic",
    });

    expect(
      matchLocalAction("Blur faces and pixelate license plate", 1),
    ).toEqual({
      type: "tool",
      route: "/image-mosaic",
    });

    expect(matchLocalAction("加水印", 0)).toEqual({
      type: "tool",
      route: "/image-watermark",
    });

    expect(matchLocalAction("给图片做高斯模糊或锐化", 0)).toEqual({
      type: "tool",
      route: "/image-adjust",
    });

    expect(matchLocalAction("给图片抠图去背景", 0)).toEqual({
      type: "tool",
      route: "/background-remover",
    });

    expect(matchLocalAction("把图片转成 WebP / 压缩图片", 0)).toEqual({
      type: "tool",
      route: "/image-optimize",
    });

    expect(matchLocalAction("合并或拆分 PDF / PDF 加页码", 0)).toEqual({
      type: "tool",
      route: "/pdf-toolkit",
    });

    expect(matchLocalAction("压缩视频", 0)).toEqual({
      type: "tool",
      route: "/video-compress",
    });

    expect(matchLocalAction("调整视频尺寸/分辨率", 0)).toEqual({
      type: "tool",
      route: "/video-resize",
    });
  });

  it("routes generic optimization requests to /image-optimize when files are attached", () => {
    expect(matchLocalAction("optimize", 2)).toEqual({
      type: "tool",
      route: "/image-optimize",
    });
    expect(matchLocalAction("处理一下", 1)).toEqual({
      type: "tool",
      route: "/image-optimize",
    });
    expect(matchLocalAction("compress", 4)).toEqual({
      type: "tool",
      route: "/image-optimize",
    });
  });

  it("returns null for pure chat and non-processing questions", () => {
    expect(matchLocalAction("什么是 WebGPU？", 0)).toBeNull();
    expect(matchLocalAction("Write a haiku", 0)).toBeNull();
    expect(matchLocalAction("Explain how EXIF metadata works", 0)).toBeNull();
    expect(matchLocalAction("帮我写一篇小红书种草文案", 0)).toBeNull();
    expect(matchLocalAction("   ", 0)).toBeNull();
  });
});

describe("parseLlmActionBlock", () => {
  it("parses and strips a valid workflow action block", () => {
    const raw = `Here is the Amazon workflow.\n\n\`\`\`dabang-action
{"type":"workflow","templateId":"amazon-main","removeBackground":true}
\`\`\``;
    expect(parseLlmActionBlock(raw)).toEqual({
      cleanText: "Here is the Amazon workflow.",
      action: {
        type: "workflow",
        templateId: "amazon-main",
        removeBackground: true,
      },
    });
  });

  it("parses and strips a valid tool action block", () => {
    const raw = `Use Image Privacy to strip metadata.\n\n\`\`\`dabang-action
{"type":"tool","route":"/image-privacy"}
\`\`\``;
    expect(parseLlmActionBlock(raw)).toEqual({
      cleanText: "Use Image Privacy to strip metadata.",
      action: {
        type: "tool",
        route: "/image-privacy",
      },
    });
  });

  it("clamps removeBackground to false when workflow does not support it", () => {
    const raw = `Crop for YouTube.\n\`\`\`dabang-action
{"type":"workflow","templateId":"youtube-thumbnail","removeBackground":true}
\`\`\``;
    expect(parseLlmActionBlock(raw)).toEqual({
      cleanText: "Crop for YouTube.",
      action: {
        type: "workflow",
        templateId: "youtube-thumbnail",
        removeBackground: false,
      },
    });
  });

  it("rejects arbitrary routes, unknown templates, and malformed JSON while stripping the block", () => {
    expect(
      parseLlmActionBlock(
        `Try this:\n\`\`\`dabang-action\n{"type":"tool","route":"/admin"}\n\`\`\``,
      ),
    ).toEqual({ cleanText: "Try this:", action: null });

    expect(
      parseLlmActionBlock(
        `Try this:\n\`\`\`dabang-action\n{"type":"tool","route":"https://evil.test"}\n\`\`\``,
      ),
    ).toEqual({ cleanText: "Try this:", action: null });

    expect(
      parseLlmActionBlock(
        `Try this:\n\`\`\`dabang-action\n{"type":"workflow","templateId":"unknown-id"}\n\`\`\``,
      ),
    ).toEqual({ cleanText: "Try this:", action: null });

    expect(
      parseLlmActionBlock(
        `Try this:\n\`\`\`dabang-action\n{not-valid-json}\n\`\`\``,
      ),
    ).toEqual({ cleanText: "Try this:", action: null });
  });

  it("leaves ordinary code blocks intact and strips incomplete streaming action blocks", () => {
    const withNormalCode = "Example:\n```ts\nconst x = 1;\n```\nDone.";
    expect(parseLlmActionBlock(withNormalCode)).toEqual({
      cleanText: withNormalCode,
      action: null,
    });

    const streaming = 'Ready to run.\n\n```dabang-action\n{"type":"tool"';
    expect(parseLlmActionBlock(streaming)).toEqual({
      cleanText: "Ready to run.",
      action: null,
    });
  });
});

describe("buildSystemPrompt and buildInstantReply", () => {
  it("lists all workflows and tools in the system prompt", () => {
    const prompt = buildSystemPrompt();
    for (const wf of WORKFLOW_CATALOG) {
      expect(prompt).toContain(wf.id);
    }
    for (const tool of TOOL_CATALOG) {
      expect(prompt).toContain(tool.route);
    }
    expect(prompt).toContain("dabang-action");
  });

  it("builds localized instant replies for workflows and tools", () => {
    const wfEn = buildInstantReply(
      { type: "workflow", templateId: "amazon-main", removeBackground: true },
      2,
      "en",
    );
    expect(wfEn).toContain("Amazon Main Image");
    expect(wfEn).toContain("background removal");
    expect(wfEn).toContain("2 attached files");

    const wfZh = buildInstantReply(
      { type: "workflow", templateId: "amazon-main", removeBackground: true },
      2,
      "zh",
    );
    expect(wfZh).toContain("亚马逊商品主图");
    expect(wfZh).toContain("去背景");
    expect(wfZh).toContain("2 个附件");

    const toolEn = buildInstantReply(
      { type: "tool", route: "/image-privacy" },
      0,
      "en",
    );
    expect(toolEn).toContain("Image Privacy");

    const toolZh = buildInstantReply(
      { type: "tool", route: "/pdf-toolkit" },
      1,
      "zh",
    );
    expect(toolZh).toContain("PDF 工具箱");
  });
});
