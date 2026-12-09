import { createFileRoute } from "@tanstack/react-router";
import { WorkflowRunPage } from "../../components/workflows/WorkflowRunPage";

export const Route = createFileRoute("/workflows/$templateId")({
  component: function WorkflowRunRoute() {
    const { templateId } = Route.useParams();
    return <WorkflowRunPage templateId={templateId} />;
  },
});
