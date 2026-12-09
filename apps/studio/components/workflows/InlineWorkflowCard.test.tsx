// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@repo/i18n";
import type { RunItem } from "../../lib/workflows/use-workflow-run";
import type { InlineWorkflowCardProps } from "./InlineWorkflowCard";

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

const { InlineWorkflowCard } = await import("./InlineWorkflowCard");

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

function makeFile(name: string, type = "image/jpeg"): File {
  return new File([new Uint8Array([1, 2, 3, 4])], name, { type });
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

function makeDoneItem(id: string, name: string): RunItem {
  return {
    id,
    file: makeFile(name),
    status: "done",
    step: null,
    stepCount: 4,
    result: {
      name,
      mime: "image/jpeg",
      bytes: new Uint8Array(218 * 1024),
      width: 2000,
      height: 2000,
      upscaleSkipped: false,
      filename: name.replace(/\.jpg$/, "-amazon.jpg"),
    },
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
  vi.restoreAllMocks();
  if (root) {
    await act(async () => {
      root?.unmount();
    });
  }
  container?.remove();
  container = null;
  root = null;
});

async function mount(props: InlineWorkflowCardProps): Promise<HTMLDivElement> {
  if (!container) {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  }
  await act(async () => {
    root?.render(<InlineWorkflowCard {...props} />);
  });
  return container;
}

function findButton(
  view: HTMLElement,
  text: string | RegExp,
): HTMLButtonElement {
  const button = Array.from(view.querySelectorAll("button")).find((btn) =>
    typeof text === "string"
      ? btn.textContent?.includes(text)
      : text.test(btn.textContent ?? ""),
  );
  if (!button) {
    throw new Error(`Button not found: ${String(text)}`);
  }
  return button;
}

describe("InlineWorkflowCard", () => {
  it("renders null gracefully for an unknown templateId", async () => {
    const view = await mount({ templateId: "non-existent-template" });
    expect(view.querySelector(".ai-inline-wf")).toBeNull();
    expect(view.textContent).toBe("");
  });

  it("renders template name, pipeline steps, zero-upload badge, and initial file count", async () => {
    const initialFiles = [
      makeFile("shoe-front.jpg"),
      makeFile("shoe-side.jpg"),
    ];
    mocks.run = createRunFake({
      items: [
        makePendingItem("1", "shoe-front.jpg"),
        makePendingItem("2", "shoe-side.jpg"),
      ],
    });

    const view = await mount({
      templateId: "amazon-main",
      initialFiles,
    });

    expect(view.querySelector(".ai-inline-wf")).not.toBeNull();
    expect(view.textContent).toContain("Amazon listing images");
    expect(view.textContent).toContain("Local only · 0 bytes uploaded");

    const steps = Array.from(view.querySelectorAll(".ai-inline-wf-step"));
    expect(steps).toHaveLength(4);
    expect(steps[0]?.textContent).toContain("Read image");
    expect(steps[1]?.textContent).toContain("Fit to ratio");
    expect(steps[2]?.textContent).toContain("Resize");
    expect(steps[3]?.textContent).toContain("Export");

    expect(view.querySelector(".ai-inline-wf-count")?.textContent).toBe(
      "2 files",
    );
    expect(mocks.run.addFiles).toHaveBeenCalledTimes(1);
    expect(mocks.run.addFiles).toHaveBeenCalledWith(initialFiles);
  });

  it("clicking Run Locally invokes start(...) and passes loaded model when background removal is ready", async () => {
    mocks.run = createRunFake({
      items: [
        makePendingItem("1", "shoe-front.jpg"),
        makePendingItem("2", "shoe-side.jpg"),
      ],
    });

    const view = await mount({ templateId: "amazon-main" });
    const runBtn = findButton(view, "Run 2 Files Locally");
    expect(runBtn.disabled).toBe(false);

    await act(async () => {
      runBtn.click();
    });

    expect(mocks.run.start).toHaveBeenCalledWith({
      removeBackground: false,
      model: null,
    });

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
    await mount({ templateId: "amazon-main" });

    await act(async () => {
      findButton(view, "Run 2 Files Locally").click();
    });

    expect(load).toHaveBeenCalledTimes(1);
    expect(mocks.run.start).toHaveBeenLastCalledWith({
      removeBackground: true,
      model: { bytes: modelBytes, backend: "webgpu" },
    });
  });

  it("shows Download ZIP, dimensions + KB, thumbnails with object URL cleanup, and per-file download when completed items exist", async () => {
    const createSpy = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:mock-preview");
    const revokeSpy = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => {});

    mocks.run = createRunFake({
      items: [makeDoneItem("done-1", "shoe-front.jpg")],
    });

    const view = await mount({ templateId: "amazon-main" });

    expect(view.textContent).toContain("2000×2000 · 218.0 KB");
    expect(view.textContent).toContain("shoe-front-amazon.jpg");
    expect(createSpy).toHaveBeenCalled();

    const zipBtn = findButton(view, "Download ZIP");
    expect(zipBtn.disabled).toBe(false);
    await act(async () => {
      zipBtn.click();
    });
    expect(mocks.run.downloadAll).toHaveBeenCalledTimes(1);

    const downloadOneBtn = view.querySelector<HTMLButtonElement>(
      'button[aria-label="Download shoe-front-amazon.jpg"]',
    )!;
    await act(async () => {
      downloadOneBtn.click();
    });
    expect(mocks.run.downloadOne).toHaveBeenCalledWith("done-1");

    await act(async () => {
      root?.unmount();
      root = null;
    });
    expect(revokeSpy).toHaveBeenCalledWith("blob:mock-preview");
  });

  it("clicking Open in Workflows calls onOpenFullPage(templateId)", async () => {
    const onOpenFullPage = vi.fn();
    const view = await mount({
      templateId: "amazon-main",
      onOpenFullPage,
    });

    const openBtn = findButton(view, "Open in Workflows");
    await act(async () => {
      openBtn.click();
    });

    expect(onOpenFullPage).toHaveBeenCalledTimes(1);
    expect(onOpenFullPage).toHaveBeenCalledWith("amazon-main");
  });

  it("never auto-downloads uncached 176 MB model even when initialRemoveBackground is true", async () => {
    const check = vi.fn(async () => "needs-consent" as const);
    mocks.model = createModelFake({
      enabled: false,
      status: "needs-consent",
      check,
    });

    const view = await mount({
      templateId: "amazon-main",
      initialRemoveBackground: true,
    });

    expect(mocks.model.download).not.toHaveBeenCalled();
    expect(mocks.model.setEnabled).not.toHaveBeenCalled();
    expect(view.textContent).toContain("176 MB");
    expect(findButton(view, "Download & enable")).toBeTruthy();

    // Also verify when starting from "idle" and check() resolves "needs-consent"
    const idleCheck = vi.fn(async () => "needs-consent" as const);
    const idleDownload = vi.fn(async () => true);
    const idleSetEnabled = vi.fn(async () => {});
    mocks.model = createModelFake({
      enabled: false,
      status: "idle",
      check: idleCheck,
      download: idleDownload,
      setEnabled: idleSetEnabled,
    });

    await mount({
      templateId: "tiktok-shop",
      initialRemoveBackground: true,
    });

    expect(idleCheck).toHaveBeenCalledTimes(1);
    expect(idleDownload).not.toHaveBeenCalled();
    expect(idleSetEnabled).not.toHaveBeenCalled();
    expect(view.textContent).toContain("176 MB");
  });

  it("auto-enables background removal when initialRemoveBackground is true and model is already cached without calling download", async () => {
    const check = vi.fn(async () => "ready" as const);
    const setEnabled = vi.fn(async () => {});
    mocks.model = createModelFake({
      enabled: false,
      status: "idle",
      check,
      setEnabled,
    });

    await mount({
      templateId: "amazon-main",
      initialRemoveBackground: true,
    });

    expect(check).toHaveBeenCalledTimes(1);
    expect(setEnabled).toHaveBeenCalledWith(true);
    expect(mocks.model.download).not.toHaveBeenCalled();
  });

  it("adds valid image files and rejects unsupported files via the inline file input", async () => {
    const view = await mount({ templateId: "youtube-thumbnail" });
    expect(view.querySelector('input[role="switch"]')).toBeNull();

    const input = view.querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.accept).toBe("image/*");
    expect(input.multiple).toBe(true);

    const goodFile = makeFile("cover.png", "image/png");
    const badFile = new File([new Uint8Array([1])], "notes.pdf", {
      type: "application/pdf",
    });
    Object.defineProperty(input, "files", {
      value: [goodFile, badFile],
      configurable: true,
    });

    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(mocks.run.addFiles).toHaveBeenCalledWith([goodFile]);
    expect(view.querySelector('[role="alert"]')?.textContent).toContain(
      "notes.pdf",
    );
  });

  it("supports cancelling a running batch and retrying a failed item", async () => {
    mocks.run = createRunFake({
      items: [makePendingItem("1", "shoe.jpg")],
      running: true,
    });
    const view = await mount({ templateId: "amazon-main" });

    const cancelBtn = findButton(view, "Cancel");
    await act(async () => {
      cancelBtn.click();
    });
    expect(mocks.run.cancel).toHaveBeenCalledTimes(1);

    mocks.run = createRunFake({
      items: [
        {
          id: "err-1",
          file: makeFile("broken.jpg"),
          status: "failed",
          step: 0,
          stepCount: 4,
          result: null,
          error: "decode_failed",
        },
      ],
      running: false,
    });
    await mount({ templateId: "amazon-main" });

    expect(view.textContent).toContain("Couldn't decode this image");
    await act(async () => {
      findButton(view, "Retry").click();
    });
    expect(mocks.run.retry).toHaveBeenCalledWith("err-1", {
      removeBackground: false,
      model: null,
    });
  });
});
