import { AnalyticsPluginProvider } from "@repo/plugin-sdk";
import { VideoCompressPlugin } from "@repo/plugin-video-compress";
import { createFileRoute } from "@tanstack/react-router";

function VideoCompressRoute() {
  return (
    <AnalyticsPluginProvider pluginId="video-compress">
      <VideoCompressPlugin />
    </AnalyticsPluginProvider>
  );
}

export const Route = createFileRoute("/video-compress")({
  component: VideoCompressRoute,
});
