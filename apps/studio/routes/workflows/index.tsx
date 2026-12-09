import { createFileRoute } from "@tanstack/react-router";
import { TemplateList } from "../../components/workflows/TemplateList";

export const Route = createFileRoute("/workflows/")({
  component: TemplateList,
});
