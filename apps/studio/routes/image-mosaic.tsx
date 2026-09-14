import { createFileRoute } from "@tanstack/react-router";
import { ImageMosaicPlugin } from "@repo/plugin-image-mosaic";

export const Route = createFileRoute("/image-mosaic")({
  component: ImageMosaicPlugin,
});
