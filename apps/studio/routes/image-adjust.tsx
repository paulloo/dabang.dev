import { createFileRoute } from "@tanstack/react-router";
import { ImageAdjustPlugin } from "@repo/plugin-image-adjust";

export const Route = createFileRoute("/image-adjust")({
  component: ImageAdjustPlugin,
});
