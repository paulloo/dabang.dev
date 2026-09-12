// @vitest-environment happy-dom
//
// 显式逐文件覆盖：仓库根的 vitest.workspace.ts 不能可靠地把每个 project 自己的
// environment 传下来（与 RegionCanvas.test.tsx / RegionList.test.tsx 同样的理由）。
//
// 这里只测「不挂真实 canvas / worker 也能验证」的那部分表层：两条必须出现的安全
// 提示文案、以及未加载图片时工具切换按钮的激活态。加载图片、预览、导出都要经过
// `usePluginWorker`，而 happy-dom 没有 `Worker` 全局——真实交互链路留给手动走查
// （task-23-report.md 里的浏览器验证）。这不是在假装测了 worker：下面从不断言
// 任何 postMessage 调用或 worker 收到的载荷，Worker 桩只是为了让「卸载时释放」
// 的 effect 不在 happy-dom 里因 `Worker is not defined` 而抛错。
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ImageMosaicPlugin } from "./ImageMosaicPlugin";

/** 什么都不做的最小桩：只需要 `new Worker(...)` 不抛错，不需要真的收发消息。 */
class NoopWorker {
  addEventListener(): void {}
  removeEventListener(): void {}
  postMessage(): void {}
  terminate(): void {}
}

beforeAll(() => {
  (globalThis as { Worker?: unknown }).Worker = NoopWorker;
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  if (root && container) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

function mount(): HTMLElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<ImageMosaicPlugin />);
  });
  return container;
}

describe("ImageMosaicPlugin: 安全提示文案", () => {
  it("显示纯色块不可逆的提示，明确说明马赛克/模糊仍可能被复原", () => {
    const panel = mount();
    const notes = Array.from(panel.querySelectorAll(".mosaic-note")).map(
      (el) => el.textContent ?? "",
    );
    const irreversibilityNote = notes.find((text) => text.includes("不可逆"));
    expect(irreversibilityNote).toBeDefined();
    expect(irreversibilityNote).toContain("纯色块");
    expect(irreversibilityNote).toContain("马赛克");
    expect(irreversibilityNote).toContain("模糊");
  });

  it("显示导出会清除 EXIF 的提示，并指向图片隐私清理", () => {
    const panel = mount();
    const notes = Array.from(panel.querySelectorAll(".mosaic-note")).map(
      (el) => el.textContent ?? "",
    );
    const exifNote = notes.find((text) => text.includes("EXIF"));
    expect(exifNote).toBeDefined();

    const link = panel.querySelector<HTMLAnchorElement>('a[href="/image-privacy"]');
    expect(link).not.toBeNull();
    expect(link?.textContent).toContain("图片隐私清理");
  });
});

describe("ImageMosaicPlugin: 工具切换", () => {
  it("默认矩形工具处于激活态，选择工具不是", () => {
    const panel = mount();
    const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>(".mode-switch button"));
    const rectButton = buttons.find((btn) => btn.textContent === "矩形");
    const selectButton = buttons.find((btn) => btn.textContent === "选择");

    expect(rectButton?.className).toContain("is-active");
    expect(selectButton?.className).not.toContain("is-active");
  });

  it("点击选择工具后激活态切换过去，矩形按钮不再激活", () => {
    const panel = mount();
    const buttons = Array.from(panel.querySelectorAll<HTMLButtonElement>(".mode-switch button"));
    const selectButton = buttons.find((btn) => btn.textContent === "选择");
    if (!selectButton) throw new Error("未找到选择工具按钮");

    act(() => selectButton.click());

    const rectButton = Array.from(
      panel.querySelectorAll<HTMLButtonElement>(".mode-switch button"),
    ).find((btn) => btn.textContent === "矩形");
    expect(selectButton.className).toContain("is-active");
    expect(rectButton?.className).not.toContain("is-active");
  });
});

describe("ImageMosaicPlugin: 未加载图片时的初始状态", () => {
  it("显示拖入提示，区域列表为空态，导出按钮被禁用", () => {
    const panel = mount();
    expect(panel.textContent).toContain("拖入一张图片");
    expect(panel.textContent).toContain("还没有遮盖区域");

    const exportButton = Array.from(panel.querySelectorAll("button")).find(
      (btn) => btn.textContent === "导出图片",
    );
    expect(exportButton).toBeInstanceOf(HTMLButtonElement);
    expect((exportButton as HTMLButtonElement).disabled).toBe(true);
  });
});
