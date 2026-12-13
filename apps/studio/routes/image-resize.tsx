import { AnalyticsPluginProvider } from "@repo/plugin-sdk";
import { ImageResizePlugin } from "@repo/plugin-image-resize";
import { createFileRoute } from "@tanstack/react-router";

function ImageResizeRoute() {
  return (
    <AnalyticsPluginProvider pluginId="image-resize">
      <ImageResizePlugin />
    </AnalyticsPluginProvider>
  );
}

export const Route = createFileRoute("/image-resize")({
  component: ImageResizeRoute,
});
