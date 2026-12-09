import { AnalyticsPluginProvider } from "@repo/plugin-sdk";
import { ImagePrivacyPlugin } from "@repo/plugin-image-privacy";
import { createFileRoute } from "@tanstack/react-router";

function ImagePrivacyRoute() {
  return (
    <AnalyticsPluginProvider pluginId="image-privacy">
      <ImagePrivacyPlugin />
    </AnalyticsPluginProvider>
  );
}

export const Route = createFileRoute("/image-privacy")({
  component: ImagePrivacyRoute,
});
