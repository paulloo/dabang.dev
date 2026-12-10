import { createFileRoute } from "@tanstack/react-router";
import { AutomationsView } from "../components/automations/AutomationsView";

export const Route = createFileRoute("/automations")({
  component: AutomationsView,
});
