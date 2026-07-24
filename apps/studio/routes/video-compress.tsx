import { createFileRoute } from "@tanstack/react-router";
import { VideoCompressPlugin } from "@repo/plugin-video-compress";

export const Route = createFileRoute("/video-compress")({
  component: VideoCompressPlugin,
});
