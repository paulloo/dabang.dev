import { AnalyticsPluginProvider } from "@repo/plugin-sdk";
import { ImageWatermarkPlugin } from "@repo/plugin-image-watermark";
import { createFileRoute } from "@tanstack/react-router";

function ImageWatermarkRoute() {
  return (
    <AnalyticsPluginProvider pluginId="image-watermark">
      <ImageWatermarkPlugin />
    </AnalyticsPluginProvider>
  );
}

export const Route = createFileRoute("/image-watermark")({
  component: ImageWatermarkRoute,
});
