import { createFileRoute } from "@tanstack/react-router";
import { ImageOptimizePlugin } from "@repo/plugin-image-optimize";

export const Route = createFileRoute("/image-optimize")({
  component: ImageOptimizePlugin,
});
