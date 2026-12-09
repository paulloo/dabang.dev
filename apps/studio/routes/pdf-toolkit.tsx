import { AnalyticsPluginProvider } from "@repo/plugin-sdk";
import { PdfToolkitPlugin } from "@repo/plugin-pdf-toolkit";
import { createFileRoute } from "@tanstack/react-router";

function PdfToolkitRoute() {
  return (
    <AnalyticsPluginProvider pluginId="pdf-toolkit">
      <PdfToolkitPlugin />
    </AnalyticsPluginProvider>
  );
}

export const Route = createFileRoute("/pdf-toolkit")({
  component: PdfToolkitRoute,
});
