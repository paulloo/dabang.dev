// @vitest-environment happy-dom
import { setLocale } from "@repo/i18n";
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
  setLocale("en");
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
    expect(labels).toEqual([
      "Merge",
      "Split / Extract",
      "Reorder / Delete",
      "Edit pages",
      "Watermark",
      "Page numbers",
      "To images",
    ]);
    act(() => tab(host, "Split / Extract").click());
    expect(tab(host, "Split / Extract").className).toBe("active");
    expect(tab(host, "Merge").className).toBe("");
  });

  it("switches to Chinese live, including stored errors", async () => {
    const host = mount();
    await dropFiles(host, [new File(["x"], "a.png", { type: "image/png" })]);
    expect(host.textContent).toContain(
      "Skipped: a.png (Only PDF files are supported)",
    );
    act(() => setLocale("zh"));
    expect(host.querySelector("h1")?.textContent).toBe(
      "PDF 合并、拆分、编辑、水印与页码",
    );
    expect(tab(host, "拆分 / 提取")).toBeTruthy();
    expect(host.textContent).toContain("已跳过：a.png（仅支持 PDF 文件）");
    expect(host.textContent).toContain("导出合并结果");
  });

  it("skips non-PDF files without calling the worker", async () => {
    const host = mount();
    await dropFiles(host, [new File(["x"], "a.png", { type: "image/png" })]);
    expect(host.textContent).toContain(
      "Skipped: a.png (Only PDF files are supported)",
    );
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
    expect(host.textContent).toContain("3 pages");
    act(() => tab(host, "Split / Extract").click());
    expect(host.querySelectorAll(".page-grid button")).toHaveLength(3);
    const input = host.querySelector<HTMLInputElement>(
      ".pdf-selection input:not([type])",
    );
    expect(input?.value).toBe("1-3");
  });

  it("toggles a page off in the grid and rewrites the range", async () => {
    const host = mount();
    await dropFiles(host, [pdf()]);
    act(() => tab(host, "Reorder / Delete").click());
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
    expect(host.textContent).toContain(
      "Add at least two readable PDFs to merge.",
    );
  });
  it("exports page edits through the organize worker call", async () => {
    runMock.mockImplementation(async (type: string) => {
      if (type === "probe") return { pageCount: 3 };
      if (type === "organize") return { bytes: new Uint8Array([1]) };
      throw new Error(`unexpected worker call: ${type}`);
    });
    const createUrl = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:out");
    const revokeUrl = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => undefined);
    // happy-dom 会对带 href 的 <a>.click() 发起真实导航，下载在这里只需被触发、不需被执行。
    const anchorClick = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => undefined);
    const host = mount();
    await dropFiles(host, [pdf("scan.pdf")]);
    act(() => tab(host, "Edit pages").click());
    act(() =>
      host
        .querySelector<HTMLButtonElement>('button[aria-label="Delete page 2"]')
        ?.click(),
    );
    const exportButton = host.querySelector<HTMLButtonElement>(
      ".pdf-actionbar > button",
    );
    expect(exportButton?.textContent).toBe("Export edited PDF");
    await act(async () => exportButton?.click());
    await flush();
    expect(runMock).toHaveBeenCalledWith(
      "organize",
      expect.objectContaining({
        ops: [
          { kind: "source", sourcePage: 1, rotationDelta: 0 },
          { kind: "source", sourcePage: 3, rotationDelta: 0 },
        ],
      }),
      undefined,
      expect.any(Array),
    );
    expect(anchorClick).toHaveBeenCalledTimes(1);
    createUrl.mockRestore();
    revokeUrl.mockRestore();
    anchorClick.mockRestore();
  });

  it("disables page-number export while the template is invalid", async () => {
    const host = mount();
    await dropFiles(host, [pdf()]);
    act(() => tab(host, "Page numbers").click());
    // 参数面板是按需加载的，等懒加载模块落地。
    await vi.waitFor(() => {
      if (!host.querySelector("#pdf-number-template"))
        throw new Error("面板未加载");
    });
    const template = host.querySelector<HTMLInputElement>(
      "#pdf-number-template",
    );
    if (!template) throw new Error("缺少模板输入框");
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    act(() => {
      setter?.call(template, "no number");
      template.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const exportButton = host.querySelector<HTMLButtonElement>(
      ".pdf-actionbar > button",
    );
    expect(exportButton?.textContent).toBe("Export numbered PDF");
    expect(exportButton?.disabled).toBe(true);
    expect(host.textContent).toContain("The template must include {n}.");
  });

  it("asks before removing the active file with unsaved page edits", async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    const host = mount();
    await dropFiles(host, [pdf("a.pdf"), pdf("b.pdf")]);
    act(() => tab(host, "Edit pages").click());
    act(() =>
      host
        .querySelector<HTMLButtonElement>('button[aria-label="Delete page 1"]')
        ?.click(),
    );
    const removeButton = (name: string) =>
      host.querySelector<HTMLButtonElement>(
        `button[aria-label="Remove ${name}"]`,
      );

    // 移除非当前文件不影响编辑，不应打扰用户。
    act(() => removeButton("b.pdf")?.click());
    expect(confirm).not.toHaveBeenCalled();

    act(() => removeButton("a.pdf")?.click());
    expect(confirm).toHaveBeenCalledWith(
      "Removing this file will discard your page edits. Continue?",
    );
    expect(host.querySelectorAll(".pdf-list li")).toHaveLength(1);
    expect(host.querySelectorAll(".organize-card")).toHaveLength(2);
    vi.unstubAllGlobals();
  });

  it("asks before switching files with unsaved page edits", async () => {
    // happy-dom 未实现 window.confirm，只能整体 stub。
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    const host = mount();
    await dropFiles(host, [pdf("a.pdf"), pdf("b.pdf")]);
    act(() => tab(host, "Edit pages").click());
    act(() =>
      host
        .querySelector<HTMLButtonElement>('button[aria-label="Delete page 1"]')
        ?.click(),
    );
    const radios = host.querySelectorAll<HTMLInputElement>(
      '.pdf-list input[type="radio"]',
    );
    act(() => radios[1].click());
    expect(confirm).toHaveBeenCalledWith(
      "Switching files will discard your page edits. Continue?",
    );
    expect(radios[0].checked).toBe(true);
    vi.unstubAllGlobals();
  });

  it("reveals stitch direction and gap controls when switching To images output to Stitch into one image", async () => {
    const host = mount();
    await dropFiles(host, [pdf("deck.pdf")]);
    act(() => tab(host, "To images").click());

    // Stitch-only controls stay hidden under default per-page mode.
    expect(host.textContent).not.toContain("Stitch layout");

    const stitchRadio = host.querySelectorAll<HTMLInputElement>(
      'input[name="image-output-mode"]',
    )[1];
    expect(stitchRadio).toBeDefined();
    act(() => stitchRadio?.click());

    expect(host.textContent).toContain("Stitch layout");
    expect(host.textContent).toContain("Vertical (long image)");
    expect(host.textContent).toContain("Horizontal (side by side)");
    expect(host.textContent).toContain("Grid (rows × columns)");
    expect(host.textContent).toContain("Page gap");

    // Switch to Grid (rows x columns)
    const gridRadio = host.querySelectorAll<HTMLInputElement>(
      'input[name="image-stitch-direction"]',
    )[2];
    expect(gridRadio).toBeDefined();
    act(() => gridRadio?.click());
    expect(host.textContent).toContain("Columns");
    expect(host.textContent).toContain("Rows (optional)");
    expect(host.textContent).toContain("3 selected page(s) → 2 col × 2 row");

    act(() => setLocale("zh"));
    expect(host.textContent).toContain("拼成一张图");
    expect(host.textContent).toContain("网格（几行几列）");
    expect(host.textContent).toContain("当前已选 3 页 → 排为 2 列 × 2 行");
  });

  it("resets page range when removing the active PDF so the next PDF selects all pages", async () => {
    runMock
      .mockResolvedValueOnce({ pageCount: 2 })
      .mockResolvedValueOnce({ pageCount: 6 });

    const host = mount();
    await dropFiles(host, [pdf("two-pages.pdf")]);
    act(() => tab(host, "To images").click());
    const rangeInput = () =>
      host.querySelector<HTMLInputElement>(".pdf-selection input");
    expect(rangeInput()?.value).toBe("1-2");

    // Remove the 2-page PDF, then load a 6-page PDF: range must reset to 1-6 (not stay stuck on 1-2).
    const removeBtn = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Remove two-pages.pdf"]',
    );
    act(() => removeBtn?.click());
    await dropFiles(host, [pdf("six-pages.pdf")]);
    expect(rangeInput()?.value).toBe("1-6");
  });
});
