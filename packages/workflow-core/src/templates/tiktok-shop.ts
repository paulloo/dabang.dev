import type { WorkflowTemplate } from "./types";

export const tiktokShop: WorkflowTemplate = {
  id: "tiktok-shop",
  slug: "tiktok-shop",
  name: { en: "TikTok Shop product images", zh: "TikTok Shop 商品图" },
  description: {
    en: "Square white-background product photo under 5 MB.",
    zh: "白底正方形商品图，体积不超过 5 MB。",
  },
  platformNote: {
    en: "1:1, at least 600 px (800+ recommended), JPG/PNG up to 5 MB.",
    zh: "1:1，≥600px（推荐 ≥800），JPG/PNG ≤5MB。",
  },
  sourceUrl:
    "https://www.pixel-prep.com/blog/tiktok-shop-product-image-requirements-2026",
  supportsBackgroundRemoval: true,
  summary: { aspect: "1:1", size: "1200×1200", format: "JPEG" },
  workflow: {
    id: "tiktok-shop",
    version: 1,
    name: "TikTok Shop product images",
    steps: [
      { capability: "image.decode", options: {} },
      {
        capability: "image.fit",
        options: {
          aspect: "1:1",
          mode: "contain",
          background: "#ffffff",
          marginPct: 5,
        },
      },
      {
        capability: "image.resize",
        options: { longSide: 1200, upscale: false },
      },
      {
        capability: "image.encode",
        options: {
          format: "jpeg",
          quality: 0.9,
          background: "#ffffff",
          maxBytes: 5_000_000,
        },
      },
    ],
  },
};
