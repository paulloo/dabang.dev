import { AnalyticsPluginProvider } from "@repo/plugin-sdk";
import { createFileRoute } from "@tanstack/react-router";
import { WorkflowRunPage } from "../../components/workflows/WorkflowRunPage";

const WORKFLOW_TEMPLATE_ID_REGEX = /^[a-z0-9_-]{1,39}$/;

/**
 * Maps a dynamic `templateId` route param to a 010-analytics `plugin_id`
 * (`workflow-<templateId>` matching `^[a-z0-9_-]{1,48}$`), falling back to
 * `"workflows"` for empty, oversized, or non-allowlisted values.
 */
export function toWorkflowPluginId(templateId: string): string {
  return WORKFLOW_TEMPLATE_ID_REGEX.test(templateId)
    ? `workflow-${templateId}`
    : "workflows";
}

function WorkflowRunRoute() {
  const { templateId } = Route.useParams();
  return (
    <AnalyticsPluginProvider pluginId={toWorkflowPluginId(templateId)}>
      <WorkflowRunPage templateId={templateId} />
    </AnalyticsPluginProvider>
  );
}

export const Route = createFileRoute("/workflows/$templateId")({
  component: WorkflowRunRoute,
});
