import { createFileRoute } from "@tanstack/react-router";
import { VideoResizePlugin } from "@repo/plugin-video-resize";

export const Route = createFileRoute("/video-resize")({
  component: VideoResizePlugin,
});
