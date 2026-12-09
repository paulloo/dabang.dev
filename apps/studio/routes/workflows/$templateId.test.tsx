// @vitest-environment happy-dom
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { jobStartEventSchema, usePluginId } from "@repo/plugin-sdk";
import { WORKFLOW_TEMPLATES } from "@repo/workflow-core";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let activeTemplateId = "amazon-main";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: { component: ComponentType }) => ({
    options,
    useParams: () => ({ templateId: activeTemplateId }),
  }),
}));

vi.mock("../../components/workflows/WorkflowRunPage", () => ({
  WorkflowRunPage: ({ templateId }: { templateId: string }) => {
    const pluginId = usePluginId();
    return (
      <div
        data-testid="workflow-run-page"
        data-template-id={templateId}
        data-plugin-id={pluginId ?? ""}
      />
    );
  },
}));

const { Route, toWorkflowPluginId } = await import("./$templateId");
const WorkflowRunRoute = (
  Route as unknown as { options: { component: ComponentType } }
).options.component;

const SAMPLE_UUID = "11111111-2222-4333-8444-555555555555";

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  activeTemplateId = "amazon-main";
});

afterEach(async () => {
  if (root) {
    await act(async () => {
      root?.unmount();
    });
  }
  container?.remove();
  container = null;
  root = null;
});

async function mountRoute(templateId: string): Promise<HTMLDivElement> {
  activeTemplateId = templateId;
  if (!container) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  }
  await act(async () => {
    root?.render(<WorkflowRunRoute />);
  });
  return container;
}

describe("toWorkflowPluginId", () => {
  it("produces valid 010 analytics identifiers for all 5 workflow templates", () => {
    expect(WORKFLOW_TEMPLATES).toHaveLength(5);

    for (const template of WORKFLOW_TEMPLATES) {
      const pluginId = toWorkflowPluginId(template.id);
      expect(pluginId).toBe(`workflow-${template.id}`);

      const parsed = jobStartEventSchema.safeParse({
        event: "job_start",
        anon_id: SAMPLE_UUID,
        plugin_id: pluginId,
        job_type: "run",
      });
      expect(parsed.success).toBe(true);
    }
  });

  it("enforces the 48-character 010 identifier cap and sanitizes malformed templateIds", () => {
    const maxValid = "a".repeat(39);
    expect(toWorkflowPluginId(maxValid)).toBe(`workflow-${maxValid}`);
    expect(toWorkflowPluginId(maxValid)).toHaveLength(48);
    expect(toWorkflowPluginId("unknown-template")).toBe(
      "workflow-unknown-template",
    );
    expect(
      jobStartEventSchema.safeParse({
        event: "job_start",
        anon_id: SAMPLE_UUID,
        plugin_id: toWorkflowPluginId("unknown-template"),
        job_type: "run",
      }).success,
    ).toBe(true);

    const malformed = [
      "",
      "a".repeat(40),
      "Amazon-Main",
      "../secret",
      "bad template",
      "template.jpg",
      "unknown?foo=bar",
      "模板",
    ];

    for (const input of malformed) {
      const pluginId = toWorkflowPluginId(input);
      expect(pluginId).toBe("workflows");
      expect(
        jobStartEventSchema.safeParse({
          event: "job_start",
          anon_id: SAMPLE_UUID,
          plugin_id: pluginId,
          job_type: "run",
        }).success,
      ).toBe(true);
    }
  });
});

describe("WorkflowRunRoute AnalyticsPluginProvider wrapping", () => {
  it("provides workflow-<templateId> context to WorkflowRunPage for valid templates", async () => {
    for (const template of WORKFLOW_TEMPLATES) {
      const view = await mountRoute(template.id);
      const node = view.querySelector("[data-testid='workflow-run-page']");
      expect(node?.getAttribute("data-template-id")).toBe(template.id);
      expect(node?.getAttribute("data-plugin-id")).toBe(
        `workflow-${template.id}`,
      );
    }
  });

  it("falls back to workflows context when templateId param is malformed", async () => {
    const view = await mountRoute("../etc/passwd");
    const node = view.querySelector("[data-testid='workflow-run-page']");
    expect(node?.getAttribute("data-template-id")).toBe("../etc/passwd");
    expect(node?.getAttribute("data-plugin-id")).toBe("workflows");
  });
});
