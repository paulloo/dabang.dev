import type { WorkflowTemplate } from "./types";

export const xiaohongshuNote: WorkflowTemplate = {
  id: "xiaohongshu-note",
  slug: "xiaohongshu",
  name: { en: "Xiaohongshu post images", zh: "小红书笔记配图" },
  description: {
    en: "Vertical 3:4 full-bleed cover crop sized to 1080×1440.",
    zh: "竖屏 3:4 全画幅裁剪，输出 1080×1440 配图。",
  },
  platformNote: {
    en: "3:4 portrait, 1080×1440 px recommended, up to 20 MB.",
    zh: "3:4 竖图，推荐 1080×1440px，≤20MB。",
  },
  sourceUrl: "https://www.cardcrafter.cn/blog/xiaohongshu-image-size-faq",
  supportsBackgroundRemoval: false,
  summary: { aspect: "3:4", size: "1080×1440", format: "JPEG" },
  workflow: {
    id: "xiaohongshu-note",
    version: 1,
    name: "Xiaohongshu post images",
    steps: [
      { capability: "image.decode", options: {} },
      {
        capability: "image.fit",
        options: {
          aspect: "3:4",
          mode: "cover",
          background: "#ffffff",
          marginPct: 0,
        },
      },
      {
        capability: "image.resize",
        options: { longSide: 1440, upscale: false },
      },
      {
        capability: "image.encode",
        options: { format: "jpeg", quality: 0.9, background: "#ffffff" },
      },
    ],
  },
};
