import { createFileRoute } from "@tanstack/react-router";
import { PdfToolkitPlugin } from "@repo/plugin-pdf-toolkit";

export const Route = createFileRoute("/pdf-toolkit")({
  component: PdfToolkitPlugin,
});
