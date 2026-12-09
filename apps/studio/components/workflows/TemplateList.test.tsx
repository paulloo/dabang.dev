// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@repo/i18n";
import {
  ALL_WORKFLOW_TEMPLATES,
  WORKFLOW_TEMPLATES,
} from "@repo/workflow-core";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@tanstack/react-router", () => ({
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

const { TemplateList } = await import("./TemplateList");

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
    root?.render(<TemplateList />);
  });
  return container;
}

describe("TemplateList", () => {
  it("renders browser and Local Runtime clickable template cards linking to each run route", async () => {
    const view = await mount();
    const links = Array.from(view.querySelectorAll("a"));

    expect(links).toHaveLength(ALL_WORKFLOW_TEMPLATES.length);
    expect(links.map((link) => link.getAttribute("href"))).toEqual(
      ALL_WORKFLOW_TEMPLATES.map((t) => `/workflows/${t.id}`),
    );

    for (const template of ALL_WORKFLOW_TEMPLATES) {
      expect(view.textContent).toContain(template.name.en);
      expect(view.textContent).toContain(template.platformNote.en);
      expect(view.textContent).toContain(template.summary.aspect);
      expect(view.textContent).toContain(template.summary.size);
      expect(view.textContent).toContain(template.summary.format);
    }
  });

  it("renders the PDF knowledge base card as coming soon and non-clickable", async () => {
    const view = await mount();
    const pdfCard = view.querySelector('[aria-disabled="true"]');

    expect(pdfCard).not.toBeNull();
    expect(pdfCard?.textContent).toContain("PDF knowledge base");
    expect(pdfCard?.textContent).toContain("Coming soon");
    expect(pdfCard?.querySelector("a")).toBeNull();
    expect(pdfCard?.querySelector("button")).toBeNull();
  });

  it("localizes template names, platform notes, and coming soon label in zh", async () => {
    const view = await mount();
    await act(async () => {
      setLocale("zh");
    });

    for (const template of WORKFLOW_TEMPLATES) {
      expect(view.textContent).toContain(template.name.zh);
      expect(view.textContent).toContain(template.platformNote.zh);
    }

    const pdfCard = view.querySelector('[aria-disabled="true"]');
    expect(pdfCard?.textContent).toContain("PDF 知识库");
    expect(pdfCard?.textContent).toContain("即将推出");
  });
});
