// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@repo/i18n";
import { EntitlementProvider, type Entitlement } from "@repo/plugin-sdk";
import type { RunItem } from "../../lib/workflows/use-workflow-run";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

type ModelHookValue = {
  enabled: boolean;
  setEnabled: ReturnType<typeof vi.fn>;
  decline: ReturnType<typeof vi.fn>;
  status:
    | "idle"
    | "checking"
    | "needs-consent"
    | "downloading"
    | "ready"
    | "unsupported"
    | "error";
  progress: { received: number; total: number | null } | null;
  error: string | null;
  sizeBytes: number;
  sizeMb: number;
  canStart: boolean;
  check: ReturnType<typeof vi.fn>;
  download: ReturnType<typeof vi.fn>;
  cancel: ReturnType<typeof vi.fn>;
  load: ReturnType<typeof vi.fn>;
};

type RunHookValue = {
  items: readonly RunItem[];
  running: boolean;
  addFiles: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  clear: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  cancel: ReturnType<typeof vi.fn>;
  retry: ReturnType<typeof vi.fn>;
  downloadOne: ReturnType<typeof vi.fn>;
  downloadAll: ReturnType<typeof vi.fn>;
};

const mocks: {
  model: ModelHookValue;
  run: RunHookValue;
} = {
  model: null as unknown as ModelHookValue,
  run: null as unknown as RunHookValue,
};

vi.mock("../../lib/workflows/use-workflow-model", () => ({
  useWorkflowModel: () => mocks.model,
}));

vi.mock("../../lib/workflows/use-workflow-run", () => ({
  useWorkflowRun: () => mocks.run,
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    className,
    children,
  }: {
    to: string;
    className?: string;
    children: unknown;
  }) => (
    <a href={to} className={className}>
      {children as string}
    </a>
  ),
}));

const { WorkflowRunPage } = await import("./WorkflowRunPage");

function createModelFake(
  overrides: Partial<ModelHookValue> = {},
): ModelHookValue {
  return {
    enabled: false,
    setEnabled: vi.fn(async () => {}),
    decline: vi.fn(),
    status: "idle",
    progress: null,
    error: null,
    sizeBytes: 176_213_804,
    sizeMb: 176,
    canStart: true,
    check: vi.fn(async () => "ready"),
    download: vi.fn(async () => true),
    cancel: vi.fn(),
    load: vi.fn(async () => ({
      bytes: new ArrayBuffer(8),
      backend: "wasm" as const,
    })),
    ...overrides,
  };
}

function createRunFake(overrides: Partial<RunHookValue> = {}): RunHookValue {
  return {
    items: [],
    running: false,
    addFiles: vi.fn(),
    remove: vi.fn(),
    clear: vi.fn(),
    start: vi.fn(async () => null),
    cancel: vi.fn(async () => {}),
    retry: vi.fn(async () => null),
    downloadOne: vi.fn(),
    downloadAll: vi.fn(),
    ...overrides,
  };
}

function makeFile(name: string): File {
  return new File([new Uint8Array([1, 2, 3])], name, { type: "image/jpeg" });
}

function makePendingItem(id: string, name: string): RunItem {
  return {
    id,
    file: makeFile(name),
    status: "pending",
    step: null,
    stepCount: 0,
    result: null,
    error: null,
  };
}

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  setLocale("en");
  mocks.model = createModelFake();
  mocks.run = createRunFake();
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

async function mount(
  templateId: string,
  entitlement: Entitlement = { tier: "free", upgradeHref: "/pro" },
): Promise<HTMLDivElement> {
  if (!container) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  }
  await act(async () => {
    root?.render(
      <EntitlementProvider value={entitlement}>
        <WorkflowRunPage templateId={templateId} />
      </EntitlementProvider>,
    );
  });
  return container;
}

function findButton(view: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(view.querySelectorAll("button")).find((btn) =>
    btn.textContent?.includes(label),
  );
  if (!button) {
    throw new Error(`Button not found: ${label}`);
  }
  return button;
}

describe("WorkflowRunPage", () => {
  it("renders localized not-found state with back link for unknown templateId", async () => {
    const view = await mount("unknown-template");
    expect(view.textContent).toContain("Template not found");
    const backLink = view.querySelector('a[href="/workflows"]');
    expect(backLink?.textContent).toContain("Back to templates");
    expect(view.querySelector(".drop-zone")).toBeNull();

    await act(async () => {
      setLocale("zh");
    });
    expect(view.textContent).toContain("未找到模板");
    expect(view.textContent).toContain("返回模板列表");
  });

  it("shows 4 steps for Amazon by default and 5 steps with Remove background second when toggled on", async () => {
    const view = await mount("amazon-main");
    let steps = Array.from(view.querySelectorAll(".wf-step-list > li"));
    expect(steps).toHaveLength(4);

    mocks.model = createModelFake({ enabled: true, status: "ready" });
    await mount("amazon-main");

    steps = Array.from(view.querySelectorAll(".wf-step-list > li"));
    expect(steps).toHaveLength(5);

    await act(async () => {
      setLocale("zh");
    });
    expect(steps[1]?.textContent).toContain("去背景");
  });

  it("does not render background removal toggle for templates without support", async () => {
    const view = await mount("youtube-thumbnail");
    expect(view.querySelector('input[role="switch"]')).toBeNull();
  });

  it("handles toggle on with needs-consent, keeps Start disabled, and calls download on consent", async () => {
    mocks.run = createRunFake({ items: [makePendingItem("1", "shoe.jpg")] });
    const view = await mount("amazon-main");

    const toggle = view.querySelector<HTMLInputElement>(
      'input[role="switch"]',
    )!;
    await act(async () => {
      toggle.click();
    });
    expect(mocks.model.setEnabled).toHaveBeenCalledWith(true);

    mocks.model = createModelFake({
      enabled: true,
      status: "needs-consent",
      canStart: false,
    });
    await mount("amazon-main");

    expect(view.textContent).toContain("176 MB");
    const startButton = findButton(view, "Start");
    expect(startButton.disabled).toBe(true);

    const downloadButton = findButton(view, "Download & enable");
    await act(async () => {
      downloadButton.click();
    });
    expect(mocks.model.download).toHaveBeenCalledTimes(1);
  });

  it("shows download progress and cancel button while downloading", async () => {
    mocks.model = createModelFake({
      enabled: true,
      status: "downloading",
      progress: { received: 50, total: 100 },
      canStart: false,
    });
    const view = await mount("amazon-main");

    expect(view.textContent).toContain("50%");
    const progressbar = view.querySelector('[role="progressbar"]');
    expect(progressbar?.getAttribute("aria-valuenow")).toBe("50");

    const cancelDownloadButton = findButton(view, "Cancel download");
    await act(async () => {
      cancelDownloadButton.click();
    });
    expect(mocks.model.cancel).toHaveBeenCalledTimes(1);
  });

  it("switches toggle off and displays alert for unsupported or error model state", async () => {
    mocks.model = createModelFake({ enabled: true, status: "unsupported" });
    const view = await mount("amazon-main");

    const toggle = view.querySelector<HTMLInputElement>(
      'input[role="switch"]',
    )!;
    expect(toggle.checked).toBe(false);
    expect(view.querySelector('[role="alert"]')?.textContent).toContain(
      "can't run local background removal",
    );

    mocks.model = createModelFake({ enabled: true, status: "error" });
    await mount("amazon-main");
    expect(toggle.checked).toBe(false);
    expect(view.querySelector('[role="alert"]')?.textContent).toContain(
      "Couldn't download the background removal model",
    );
  });

  it("calls load() and passes model to start() when background removal is ready", async () => {
    const modelBytes = new ArrayBuffer(16);
    const load = vi.fn(async () => ({
      bytes: modelBytes,
      backend: "webgpu" as const,
    }));
    mocks.model = createModelFake({
      enabled: true,
      status: "ready",
      canStart: true,
      load,
    });
    mocks.run = createRunFake({ items: [makePendingItem("1", "shoe.jpg")] });

    const view = await mount("amazon-main");
    const startButton = findButton(view, "Start");
    expect(startButton.disabled).toBe(false);

    await act(async () => {
      startButton.click();
    });

    expect(load).toHaveBeenCalledTimes(1);
    expect(mocks.run.start).toHaveBeenCalledWith({
      removeBackground: true,
      model: { bytes: modelBytes, backend: "webgpu" },
    });
  });

  it("displays a localized alert when start resolves with model_not_ready", async () => {
    mocks.run = createRunFake({
      items: [makePendingItem("1", "shoe.jpg")],
      start: vi.fn(async () => "model_not_ready"),
    });

    const view = await mount("amazon-main");
    await act(async () => {
      findButton(view, "Start").click();
    });

    const alert = view.querySelector('[role="alert"]');
    expect(alert?.textContent).toContain(
      "Background removal model isn't loaded",
    );
  });

  it("renders Pro Duplicate & edit link for free users and disabled Coming soon button for Pro users", async () => {
    const freeView = await mount("amazon-main", {
      tier: "free",
      upgradeHref: "/pro",
    });
    const upgradeLink =
      freeView.querySelector<HTMLAnchorElement>(".wf-duplicate-link");
    expect(upgradeLink).not.toBeNull();
    expect(upgradeLink?.getAttribute("href")).toBe("/pro");
    expect(upgradeLink?.getAttribute("target")).toBe("_blank");
    expect(upgradeLink?.getAttribute("rel")).toBe("noopener");
    expect(upgradeLink?.textContent).toContain("Duplicate & edit · Pro");

    await mount("amazon-main", { tier: "free", upgradeHref: null });
    expect(freeView.querySelector(".wf-duplicate-link")).toBeNull();

    await mount("amazon-main", { tier: "pro", upgradeHref: null });
    const proBtn =
      freeView.querySelector<HTMLButtonElement>(".wf-duplicate-btn");
    expect(proBtn).not.toBeNull();
    expect(proBtn?.disabled).toBe(true);
    expect(proBtn?.textContent).toContain("Coming soon (019)");
  });

  it("renders queue item progress, done item with upscaleSkipped note & download, and failed item retry", async () => {
    const items: RunItem[] = [
      {
        id: "running-1",
        file: makeFile("live.jpg"),
        status: "running",
        step: 1,
        stepCount: 4,
        result: null,
        error: null,
      },
      {
        id: "done-1",
        file: makeFile("small.jpg"),
        status: "done",
        step: null,
        stepCount: 4,
        result: {
          name: "small.jpg",
          mime: "image/jpeg",
          bytes: new Uint8Array([1, 2, 3, 4]),
          width: 300,
          height: 300,
          upscaleSkipped: true,
          filename: "small-amazon.jpg",
        },
        error: null,
      },
      {
        id: "failed-1",
        file: makeFile("bad.jpg"),
        status: "failed",
        step: 0,
        stepCount: 4,
        result: null,
        error: "decode_failed",
      },
    ];

    mocks.run = createRunFake({ items });
    const view = await mount("amazon-main");

    expect(view.textContent).toContain("Step 2 / 4");
    expect(view.textContent).toContain("300×300");
    expect(view.textContent).toContain(
      "Source smaller than recommended — kept original size",
    );
    expect(view.textContent).toContain("Couldn't decode this image");

    const downloadOneBtn = view.querySelector<HTMLButtonElement>(
      'button[aria-label="Download small-amazon.jpg"]',
    )!;
    await act(async () => {
      downloadOneBtn.click();
    });
    expect(mocks.run.downloadOne).toHaveBeenCalledWith("done-1");

    const downloadAllBtn = findButton(view, "Download all");
    expect(downloadAllBtn.disabled).toBe(false);
    await act(async () => {
      downloadAllBtn.click();
    });
    expect(mocks.run.downloadAll).toHaveBeenCalledTimes(1);

    const retryBtn = findButton(view, "Retry");
    await act(async () => {
      retryBtn.click();
    });
    expect(mocks.run.retry).toHaveBeenCalledWith("failed-1", {
      removeBackground: false,
      model: null,
    });
  });

  it("handles toggling background removal off, cancelling a running batch, clearing items, and rejecting invalid dropped files", async () => {
    mocks.model = createModelFake({ enabled: true, status: "ready" });
    mocks.run = createRunFake({
      items: [makePendingItem("1", "a.jpg")],
      running: false,
    });
    const view = await mount("amazon-main");

    const toggle = view.querySelector<HTMLInputElement>(
      'input[role="switch"]',
    )!;
    expect(toggle.checked).toBe(true);
    await act(async () => {
      toggle.click();
    });
    expect(mocks.model.setEnabled).toHaveBeenCalledWith(false);

    mocks.run = createRunFake({
      items: [makePendingItem("1", "a.jpg")],
      running: true,
    });
    await mount("amazon-main");
    expect(toggle.disabled).toBe(true);

    const cancelBtn = findButton(view, "Cancel");
    await act(async () => {
      cancelBtn.click();
    });
    expect(mocks.run.cancel).toHaveBeenCalledTimes(1);

    mocks.run = createRunFake({
      items: [makePendingItem("1", "a.jpg")],
      running: false,
    });
    await mount("amazon-main");

    const input = view.querySelector<HTMLInputElement>('input[type="file"]')!;
    const badFile = new File([new Uint8Array([1])], "doc.pdf", {
      type: "application/pdf",
    });
    const goodFile = makeFile("photo.jpg");
    Object.defineProperty(input, "files", {
      value: [badFile, goodFile],
      configurable: true,
    });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(mocks.run.addFiles).toHaveBeenCalledWith([goodFile]);
    expect(view.querySelector('[role="alert"]')?.textContent).toContain(
      "doc.pdf",
    );

    const clearBtn = findButton(view, "Clear");
    await act(async () => {
      clearBtn.click();
    });
    expect(mocks.run.clear).toHaveBeenCalledTimes(1);
  });
});
