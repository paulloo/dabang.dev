// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { runMock } = vi.hoisted(() => ({ runMock: vi.fn() }));
vi.mock("@repo/plugin-sdk", () => ({
  usePluginWorker: () => ({ run: runMock }),
}));

vi.mock("./hooks/use-page-thumbnails", async () => {
  const actual = await vi.importActual<
    typeof import("./hooks/use-page-thumbnails")
  >("./hooks/use-page-thumbnails");
  return { ...actual, usePageThumbnails: () => actual.EMPTY_THUMBNAILS };
});

import { PdfToolkitPlugin } from "./PdfToolkitPlugin";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  runMock.mockReset();
  runMock.mockImplementation(async (type: string) => {
    if (type === "probe") return { pageCount: 3 };
    throw new Error(`unexpected worker call: ${type}`);
  });
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

function mount(): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(<PdfToolkitPlugin />));
  return container;
}

async function flush(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function pdf(name = "a.pdf"): File {
  return new File([new Uint8Array([37, 80, 68, 70])], name, {
    type: "application/pdf",
  });
}

async function dropFiles(host: HTMLElement, files: File[]): Promise<void> {
  const zone = host.querySelector(".pdf-dropzone");
  if (!zone) throw new Error("拖放区未渲染");
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", { value: { files } });
  act(() => {
    zone.dispatchEvent(event);
  });
  await flush();
}

function tab(host: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(
    host.querySelectorAll<HTMLButtonElement>(".pdf-tabs button"),
  ).find((candidate) => candidate.textContent === label);
  if (!button) throw new Error(`找不到 tab：${label}`);
  return button;
}

describe("PdfToolkitPlugin shell", () => {
  it("renders the mode tabs and switches the active one", () => {
    const host = mount();
    const labels = Array.from(host.querySelectorAll(".pdf-tabs button")).map(
      (b) => b.textContent,
    );
    expect(labels).toEqual(["合并", "拆分 / 提取", "重排 / 删除", "转图片"]);
    act(() => tab(host, "拆分 / 提取").click());
    expect(tab(host, "拆分 / 提取").className).toBe("active");
    expect(tab(host, "合并").className).toBe("");
  });

  it("skips non-PDF files without calling the worker", async () => {
    const host = mount();
    await dropFiles(host, [new File(["x"], "a.png", { type: "image/png" })]);
    expect(host.textContent).toContain("已跳过：a.png（仅支持 PDF 文件）");
    expect(runMock).not.toHaveBeenCalled();
  });

  it("probes a PDF and shows its page count and page grid", async () => {
    const host = mount();
    await dropFiles(host, [pdf()]);
    expect(runMock).toHaveBeenCalledWith(
      "probe",
      expect.anything(),
      undefined,
      expect.any(Array),
    );
    expect(host.textContent).toContain("3 页");
    act(() => tab(host, "拆分 / 提取").click());
    expect(host.querySelectorAll(".page-grid button")).toHaveLength(3);
    const input = host.querySelector<HTMLInputElement>(
      ".pdf-selection input:not([type])",
    );
    expect(input?.value).toBe("1-3");
  });

  it("toggles a page off in the grid and rewrites the range", async () => {
    const host = mount();
    await dropFiles(host, [pdf()]);
    act(() => tab(host, "重排 / 删除").click());
    const first =
      host.querySelectorAll<HTMLButtonElement>(".page-grid button")[0];
    act(() => first.click());
    const input = host.querySelector<HTMLInputElement>(
      ".pdf-selection input:not([type])",
    );
    expect(input?.value).toBe("2-3");
  });

  it("refuses to merge fewer than two ready files", async () => {
    const host = mount();
    await dropFiles(host, [pdf()]);
    const exportButton = host.querySelector<HTMLButtonElement>(
      ".pdf-actionbar > button",
    );
    await act(async () => exportButton?.click());
    expect(host.textContent).toContain("至少需要两份可用的 PDF 才能合并");
  });
});
