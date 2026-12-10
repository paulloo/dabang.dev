import { createFileRoute, Navigate } from "@tanstack/react-router";

/**
 * Legacy `/ai-chat` route sunset per ADR-004 / OQ-004:
 * Redirects bookmarks to `/workflows` without pulling `@repo/plugin-ai-chat` or WebLLM into Studio bundles.
 */
function AiChatRedirectRoute() {
  return <Navigate to="/workflows" replace />;
}

export const Route = createFileRoute("/ai-chat")({
  component: AiChatRedirectRoute,
});
