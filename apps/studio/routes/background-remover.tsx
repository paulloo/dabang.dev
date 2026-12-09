import { AnalyticsPluginProvider } from "@repo/plugin-sdk";
import { BackgroundRemoverPlugin } from "@repo/plugin-background-remover";
import { createFileRoute } from "@tanstack/react-router";

function BackgroundRemoverRoute() {
  return (
    <AnalyticsPluginProvider pluginId="background-remover">
      <BackgroundRemoverPlugin />
    </AnalyticsPluginProvider>
  );
}

export const Route = createFileRoute("/background-remover")({
  component: BackgroundRemoverRoute,
});
