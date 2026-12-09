import { AnalyticsPluginProvider } from "@repo/plugin-sdk";
import { ImageAdjustPlugin } from "@repo/plugin-image-adjust";
import { createFileRoute } from "@tanstack/react-router";

function ImageAdjustRoute() {
  return (
    <AnalyticsPluginProvider pluginId="image-adjust">
      <ImageAdjustPlugin />
    </AnalyticsPluginProvider>
  );
}

export const Route = createFileRoute("/image-adjust")({
  component: ImageAdjustRoute,
});
