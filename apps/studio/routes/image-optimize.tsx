import { AnalyticsPluginProvider } from "@repo/plugin-sdk";
import { ImageOptimizePlugin } from "@repo/plugin-image-optimize";
import { createFileRoute } from "@tanstack/react-router";

function ImageOptimizeRoute() {
  return (
    <AnalyticsPluginProvider pluginId="image-optimize">
      <ImageOptimizePlugin />
    </AnalyticsPluginProvider>
  );
}

export const Route = createFileRoute("/image-optimize")({
  component: ImageOptimizeRoute,
});
