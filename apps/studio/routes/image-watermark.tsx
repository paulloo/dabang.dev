import { createFileRoute } from "@tanstack/react-router";
import { ImageWatermarkPlugin } from "@repo/plugin-image-watermark";

export const Route = createFileRoute("/image-watermark")({
  component: ImageWatermarkPlugin,
});
