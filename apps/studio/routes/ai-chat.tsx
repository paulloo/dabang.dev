import { AnalyticsPluginProvider } from "@repo/plugin-sdk";
import { AiChatPlugin } from "@repo/plugin-ai-chat";
import { createFileRoute } from "@tanstack/react-router";

function AiChatRoute() {
  return (
    <AnalyticsPluginProvider pluginId="ai-chat">
      <AiChatPlugin />
    </AnalyticsPluginProvider>
  );
}

export const Route = createFileRoute("/ai-chat")({
  component: AiChatRoute,
});
