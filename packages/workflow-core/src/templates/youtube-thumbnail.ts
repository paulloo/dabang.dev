import type { WorkflowTemplate } from "./types";

export const youtubeThumbnail: WorkflowTemplate = {
  id: "youtube-thumbnail",
  slug: "youtube",
  name: { en: "YouTube thumbnails", zh: "YouTube 缩略图" },
  description: {
    en: "Widescreen 16:9 crop at 1280×720, compressed under 2 MB.",
    zh: "16:9 宽屏裁剪至 1280×720，体积控制在 2 MB 以内。",
  },
  platformNote: {
    en: "1280×720, under 2 MB.",
    zh: "1280×720，小于 2MB。",
  },
  sourceUrl: "https://thumbnailtest.com/guides/youtube-thumbnail-size/",
  supportsBackgroundRemoval: false,
  summary: { aspect: "16:9", size: "1280×720", format: "JPEG" },
  workflow: {
    id: "youtube-thumbnail",
    version: 1,
    name: "YouTube thumbnails",
    steps: [
      { capability: "image.decode", options: {} },
      {
        capability: "image.fit",
        options: {
          aspect: "16:9",
          mode: "cover",
          background: "#ffffff",
          marginPct: 0,
        },
      },
      {
        capability: "image.resize",
        options: { longSide: 1280, upscale: false },
      },
      {
        capability: "image.encode",
        options: {
          format: "jpeg",
          quality: 0.9,
          background: "#ffffff",
          maxBytes: 2_000_000,
        },
      },
    ],
  },
};
