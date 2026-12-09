import type { WorkflowTemplate } from "./types";

export const amazonMain: WorkflowTemplate = {
  id: "amazon-main",
  slug: "amazon",
  name: { en: "Amazon listing images", zh: "亚马逊商品详情图" },
  description: {
    en: "Pure white background, square, product filling about 85% of the frame.",
    zh: "纯白背景、正方形，主体约占画面 85%。",
  },
  platformNote: {
    en: "Main image: RGB 255 white, longest side ≥ 1000 px (2000 recommended), JPEG preferred.",
    zh: "主图：纯白 RGB 255，最长边 ≥1000px（推荐 2000），优先 JPEG。",
  },
  sourceUrl:
    "https://www.sellerlabs.com/blog/amazon-product-image-requirements-2026/",
  supportsBackgroundRemoval: true,
  summary: { aspect: "1:1", size: "2000×2000", format: "JPEG" },
  workflow: {
    id: "amazon-main",
    version: 1,
    name: "Amazon listing images",
    steps: [
      { capability: "image.decode", options: {} },
      {
        capability: "image.fit",
        options: {
          aspect: "1:1",
          mode: "contain",
          background: "#ffffff",
          marginPct: 7.5,
        },
      },
      {
        capability: "image.resize",
        options: { longSide: 2000, upscale: false },
      },
      {
        capability: "image.encode",
        options: { format: "jpeg", quality: 0.9, background: "#ffffff" },
      },
    ],
  },
};
