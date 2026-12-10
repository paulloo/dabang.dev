import { useCallback, useEffect, useMemo, useState } from "react";
import { AnalyticsPluginProvider } from "@repo/plugin-sdk";
import { AiChatPlugin, type ExternalLlmProvider } from "@repo/plugin-ai-chat";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { InlineWorkflowCard } from "../components/workflows/InlineWorkflowCard";
import {
  fetchLocalEngines,
  isLocalRuntimeHosted,
  streamLocalLlmChat,
} from "../lib/runtime-client";

function AiChatRoute() {
  const navigate = useNavigate();
  const localHosted = isLocalRuntimeHosted();
  const [ollamaInfo, setOllamaInfo] = useState<{
    endpoint?: string;
    models: readonly string[];
  } | null>(null);

  useEffect(() => {
    if (!localHosted) return;
    let cancelled = false;
    void fetchLocalEngines()
      .then((res) => {
        if (cancelled) return;
        const ollama = res.engines.find(
          (e) => e.id === "ollama-compat" && e.available && e.models?.length,
        );
        if (ollama?.models?.length) {
          setOllamaInfo({
            endpoint: ollama.endpoint,
            models: ollama.models,
          });
        }
      })
      .catch(() => {
        // Stay gracefully in Browser WebGPU mode if token/service unavailable.
      });
    return () => {
      cancelled = true;
    };
  }, [localHosted]);

  const externalLlm = useMemo<ExternalLlmProvider | null>(() => {
    if (!ollamaInfo || ollamaInfo.models.length === 0) return null;
    return {
      id: "ollama-compat",
      label: { en: "Local Ollama", zh: "本机 Ollama" },
      endpoint: ollamaInfo.endpoint,
      models: ollamaInfo.models,
      streamChat: ({ model, messages, signal, onDelta }) =>
        streamLocalLlmChat({
          model,
          messages,
          endpoint: ollamaInfo.endpoint,
          signal,
          onDelta,
        }),
    };
  }, [ollamaInfo]);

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
        externalLlm={externalLlm}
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
