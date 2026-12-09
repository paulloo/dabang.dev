// @vitest-environment happy-dom
import { act, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@repo/i18n";
import { WORKFLOW_TEMPLATES } from "@repo/workflow-core";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: { component: ComponentType }) => ({
    options,
  }),
  Link: ({
    to,
    params,
    className,
    children,
  }: {
    to: string;
    params?: Record<string, string>;
    className?: string;
    children: unknown;
  }) => {
    const href = params
      ? Object.entries(params).reduce(
          (acc, [key, value]) => acc.replace(`$${key}`, value),
          to,
        )
      : to;
    return (
      <a href={href} className={className}>
        {children as string}
      </a>
    );
  },
}));

const { Route } = await import("../../routes/index");
const StudioHome = (
  Route as unknown as { options: { component: ComponentType } }
).options.component;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  setLocale("en");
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

async function mount(): Promise<HTMLDivElement> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<StudioHome />);
  });
  return container;
}

describe("StudioHome workflows & templates entry points", () => {
  it("links Workflows card to /workflows, template chips to each run route, and keeps PDF coming soon", async () => {
    const view = await mount();
    const nextSection = view.querySelector(".studio-next");
    expect(nextSection).not.toBeNull();

    const workflowsCard = nextSection?.querySelector(".studio-scaffold-live");
    expect(workflowsCard?.querySelector(".studio-tag-soon")).toBeNull();
    const workflowsLink = workflowsCard?.querySelector("a");
    expect(workflowsLink?.getAttribute("href")).toBe("/workflows");

    const templateLinks = Array.from(
      nextSection?.querySelectorAll(".studio-template-list a") ?? [],
    );
    expect(templateLinks).toHaveLength(WORKFLOW_TEMPLATES.length);
    expect(templateLinks.map((a) => a.getAttribute("href"))).toEqual(
      WORKFLOW_TEMPLATES.map((t) => `/workflows/${t.id}`),
    );

    const pdfItem = nextSection?.querySelector(
      '.studio-template-list [aria-disabled="true"]',
    );
    expect(pdfItem).not.toBeNull();
    expect(pdfItem?.textContent).toContain("PDF knowledge base");
    expect(pdfItem?.textContent).toContain("Coming soon");
    expect(pdfItem?.querySelector("a")).toBeNull();

    await act(async () => {
      setLocale("zh");
    });
    expect(pdfItem?.textContent).toContain("PDF 知识库");
    expect(pdfItem?.textContent).toContain("即将推出");
  });
});
