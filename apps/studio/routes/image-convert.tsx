import { AnalyticsPluginProvider } from "@repo/plugin-sdk";
import { ImageConvertPlugin } from "@repo/plugin-image-convert";
import { createFileRoute } from "@tanstack/react-router";

function ImageConvertRoute() {
  return (
    <AnalyticsPluginProvider pluginId="image-convert">
      <ImageConvertPlugin />
    </AnalyticsPluginProvider>
  );
}

export const Route = createFileRoute("/image-convert")({
  component: ImageConvertRoute,
});
