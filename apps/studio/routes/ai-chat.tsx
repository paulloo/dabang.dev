import { useCallback } from "react";
import { AnalyticsPluginProvider } from "@repo/plugin-sdk";
import { AiChatPlugin } from "@repo/plugin-ai-chat";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { InlineWorkflowCard } from "../components/workflows/InlineWorkflowCard";

function AiChatRoute() {
  const navigate = useNavigate();

  const handleNavigate = useCallback(
    (path: string) => {
      if (path.startsWith("/workflows/")) {
        const templateId = path.slice("/workflows/".length);
        if (templateId) {
          void navigate({
            to: "/workflows/$templateId",
            params: { templateId },
          });
          return;
        }
        void navigate({ to: "/workflows" });
        return;
      }
      void navigate({
        to: path as Parameters<typeof navigate>[0]["to"],
      });
    },
    [navigate],
  );

  return (
    <AnalyticsPluginProvider pluginId="ai-chat">
      <AiChatPlugin
        onNavigate={handleNavigate}
        renderWorkflowAction={({
          templateId,
          initialFiles,
          initialRemoveBackground,
          onOpenFullPage,
        }) => (
          <InlineWorkflowCard
            templateId={templateId}
            initialFiles={initialFiles}
            initialRemoveBackground={initialRemoveBackground}
            onOpenFullPage={onOpenFullPage}
          />
        )}
      />
    </AnalyticsPluginProvider>
  );
}

export const Route = createFileRoute("/ai-chat")({
  component: AiChatRoute,
});
