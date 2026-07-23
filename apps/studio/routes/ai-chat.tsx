import { createFileRoute } from "@tanstack/react-router";
import { AiChatPlugin } from "@repo/plugin-ai-chat";

export const Route = createFileRoute("/ai-chat")({
  component: AiChatPlugin,
});
