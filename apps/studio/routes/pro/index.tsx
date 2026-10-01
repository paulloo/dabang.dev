import { createFileRoute } from "@tanstack/react-router";
import { ProPage } from "../../components/pro/ProPage";

export const Route = createFileRoute("/pro/")({
  component: ProPage,
});
