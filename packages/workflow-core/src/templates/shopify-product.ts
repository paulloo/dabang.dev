import type { WorkflowTemplate } from "./types";

export const shopifyProduct: WorkflowTemplate = {
  id: "shopify-product",
  slug: "shopify",
  name: { en: "Shopify product photos", zh: "Shopify 商品照片" },
  description: {
    en: "Square 2048×2048 white-background product photo for store zoom.",
    zh: "白底 2048×2048 正方形商品照，支持店铺放大预览。",
  },
  platformNote: {
    en: "Square 1:1, 2048×2048 px recommended for crisp zoom.",
    zh: "推荐 1:1 正方形、2048×2048px，保证放大清晰度。",
  },
  sourceUrl: "https://pixc.com/blog/shopify-image-sizes-guide/",
  supportsBackgroundRemoval: true,
  summary: { aspect: "1:1", size: "2048×2048", format: "JPEG" },
  workflow: {
    id: "shopify-product",
    version: 1,
    name: "Shopify product photos",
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
        options: { longSide: 2048, upscale: false },
      },
      {
        capability: "image.encode",
        options: { format: "jpeg", quality: 0.85, background: "#ffffff" },
      },
    ],
  },
};
