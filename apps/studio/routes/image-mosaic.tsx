import { AnalyticsPluginProvider } from "@repo/plugin-sdk";
import { ImageMosaicPlugin } from "@repo/plugin-image-mosaic";
import { createFileRoute } from "@tanstack/react-router";

function ImageMosaicRoute() {
  return (
    <AnalyticsPluginProvider pluginId="image-mosaic">
      <ImageMosaicPlugin />
    </AnalyticsPluginProvider>
  );
}

export const Route = createFileRoute("/image-mosaic")({
  component: ImageMosaicRoute,
});
