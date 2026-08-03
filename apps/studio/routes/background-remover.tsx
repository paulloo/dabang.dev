import { createFileRoute } from "@tanstack/react-router";
import { BackgroundRemoverPlugin } from "@repo/plugin-background-remover";

export const Route = createFileRoute("/background-remover")({
  component: BackgroundRemoverPlugin,
});
