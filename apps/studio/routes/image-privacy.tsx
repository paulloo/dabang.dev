import { createFileRoute } from "@tanstack/react-router";
import { ImagePrivacyPlugin } from "@repo/plugin-image-privacy";

export const Route = createFileRoute("/image-privacy")({
  component: ImagePrivacyPlugin,
});
