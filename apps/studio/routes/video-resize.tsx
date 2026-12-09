import { AnalyticsPluginProvider } from "@repo/plugin-sdk";
import { VideoResizePlugin } from "@repo/plugin-video-resize";
import { createFileRoute } from "@tanstack/react-router";

function VideoResizeRoute() {
  return (
    <AnalyticsPluginProvider pluginId="video-resize">
      <VideoResizePlugin />
    </AnalyticsPluginProvider>
  );
}

export const Route = createFileRoute("/video-resize")({
  component: VideoResizeRoute,
});
