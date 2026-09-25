// @vitest-environment happy-dom
//
// 显式逐文件覆盖：仓库根的 vitest.workspace.ts 不能可靠地把每个 project 自己的
// environment 传下来（与 RegionCanvas.test.tsx / RegionList.test.tsx 同样的理由）。
//
// 大部分用例测的是「不挂真实 canvas / worker 也能验证」的表层：两条必须出现的
// 安全提示文案、未加载图片时工具切换按钮的激活态。真实的预览/导出像素链路留给
// 手动走查（task-23-report.md 里的浏览器验证），happy-dom 没有 `Worker` 全局，
// 也没有真实的图片解码能力，测不出那部分。
//
// 「创建区域后」这组用例是例外：它验证的是 handleCreate 这个纯粹的状态转移
// （工具是否保持在 rect、新区域是否被选中），这段逻辑完全在 React 状态里，不碰
// 像素，但要触发它必须先让 `loaded` 变真、挂出一个真实的 RegionCanvas。为此这里
// 用一个真的会收发消息的 FakeWorker，回声固定的 4x4 空白位图去满足 load 的往返。
// 这依然不是在测 worker——下面从不断言 postMessage 收到了什么或被调用几次，
// FakeWorker 只是把组件推进到「已加载」状态的必要脚手架。
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setLocale } from "@repo/i18n";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { ImageMosaicPlugin } from "./ImageMosaicPlugin";

type FakeMessage = {
  data: { requestId: string; status: "done"; result: unknown };
};

/**
 * 一个真正能收发消息的最小桩：`load`/`preview`/`export` 一律回声一张 4x4 的
 * 空白位图，`release` 回声 null。不做任何真实解码/像素运算，也不校验收到的
 * payload——只是把 usePluginWorker 的往返跑通。
 */
class FakeWorker {
  private listeners = new Map<string, Set<(event: FakeMessage) => void>>();

  addEventListener(type: string, fn: (event: FakeMessage) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)?.add(fn);
  }

  removeEventListener(type: string, fn: (event: FakeMessage) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  postMessage(request: { requestId: string; type: string }): void {
    queueMicrotask(() => {
      const message: FakeMessage = { data: buildFakeResponse(request) };
      for (const fn of this.listeners.get("message") ?? []) fn(message);
    });
  }

  terminate(): void {}
}

function buildFakeResponse(request: {
  requestId: string;
  type: string;
}): FakeMessage["data"] {
  const bytes = new Uint8Array(4 * 4 * 4);
  const { requestId, type } = request;
  if (type === "load") {
    return {
      requestId,
      status: "done",
      result: {
        bytes,
        width: 4,
        height: 4,
        sourceWidth: 4,
        sourceHeight: 4,
        ratio: 1,
        clamped: false,
      },
    };
  }
  if (type === "preview") {
    return {
      requestId,
      status: "done",
      result: { bytes, width: 4, height: 4 },
    };
  }
  if (type === "export") {
    return {
      requestId,
      status: "done",
      result: { bytes, width: 4, height: 4, clamped: false },
    };
  }
  return { requestId, status: "done", result: null }; // release
}

/**
 * happy-dom has no global `ImageData` — `toImageData()` in the plugin calls
 * `new ImageData(...)` to wrap worker bytes, which throws `ImageData is not
 * defined` without this. Minimal polyfill, not a mock of application logic.
 */
class FakeImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  constructor(data: Uint8ClampedArray, width: number, height?: number) {
    this.data = data;
    this.width = width;
    this.height = height ?? data.length / (4 * width);
  }
}

beforeAll(() => {
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  (globalThis as { ImageData?: unknown }).ImageData = FakeImageData;
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  setLocale("en");
});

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
    const irreversibilityNote = notes.find((text) =>
      text.includes("irreversible"),
    );
    expect(irreversibilityNote).toBeDefined();
    expect(irreversibilityNote).toContain("solid blocks");
    expect(irreversibilityNote).toContain("Pixelation");
    expect(irreversibilityNote).toContain("blur");
  });

  it("显示导出会清除 EXIF 的提示，并指向图片隐私清理", () => {
    const panel = mount();
    const notes = Array.from(panel.querySelectorAll(".mosaic-note")).map(
      (el) => el.textContent ?? "",
    );
    const exifNote = notes.find((text) => text.includes("EXIF"));
    expect(exifNote).toBeDefined();

    const link = panel.querySelector<HTMLAnchorElement>(
      'a[href="/image-privacy"]',
    );
    expect(link).not.toBeNull();
    expect(link?.textContent).toContain("Image Privacy");
  });
});

describe("ImageMosaicPlugin: 工具切换", () => {
  it("默认矩形工具处于激活态，选择工具不是", () => {
    const panel = mount();
    const buttons = Array.from(
      panel.querySelectorAll<HTMLButtonElement>(".mode-switch button"),
    );
    const rectButton = buttons.find((btn) => btn.textContent === "Box");
    const selectButton = buttons.find((btn) => btn.textContent === "Select");

    expect(rectButton?.className).toContain("is-active");
    expect(selectButton?.className).not.toContain("is-active");
  });

  it("点击选择工具后激活态切换过去，矩形按钮不再激活", () => {
    const panel = mount();
    const buttons = Array.from(
      panel.querySelectorAll<HTMLButtonElement>(".mode-switch button"),
    );
    const selectButton = buttons.find((btn) => btn.textContent === "Select");
    if (!selectButton) throw new Error("未找到选择工具按钮");

    act(() => selectButton.click());

    const rectButton = Array.from(
      panel.querySelectorAll<HTMLButtonElement>(".mode-switch button"),
    ).find((btn) => btn.textContent === "Box");
    expect(selectButton.className).toContain("is-active");
    expect(rectButton?.className).not.toContain("is-active");
  });
});

describe("ImageMosaicPlugin: 工具切换（笔刷）", () => {
  it("点击笔刷按钮激活笔刷工具，选择/矩形都不再激活", () => {
    const panel = mount();
    const buttons = Array.from(
      panel.querySelectorAll<HTMLButtonElement>(".mode-switch button"),
    );
    const brushButton = buttons.find((btn) => btn.textContent === "Brush");
    if (!brushButton) throw new Error("未找到笔刷按钮");

    act(() => brushButton.click());

    const after = Array.from(
      panel.querySelectorAll<HTMLButtonElement>(".mode-switch button"),
    );
    expect(
      after.find((btn) => btn.textContent === "Brush")?.className,
    ).toContain("is-active");
    expect(
      after.find((btn) => btn.textContent === "Box")?.className,
    ).not.toContain("is-active");
    expect(
      after.find((btn) => btn.textContent === "Select")?.className,
    ).not.toContain("is-active");
  });

  it("只有选中笔刷工具时才显示粗细滑杆，范围 4–120，默认 24", () => {
    const panel = mount();
    expect(panel.querySelector("#mosaic-brush-radius")).toBeNull();

    const brushButton = Array.from(
      panel.querySelectorAll<HTMLButtonElement>(".mode-switch button"),
    ).find((btn) => btn.textContent === "Brush");
    act(() => brushButton?.click());

    const range = panel.querySelector<HTMLInputElement>("#mosaic-brush-radius");
    expect(range).not.toBeNull();
    expect(range?.min).toBe("4");
    expect(range?.max).toBe("120");
    expect(range?.value).toBe("24");
  });
});

describe("ImageMosaicPlugin: 未加载图片时的初始状态", () => {
  it("显示拖入提示，区域列表为空态，导出按钮被禁用", () => {
    const panel = mount();
    expect(panel.textContent).toContain("Drop an image here");
    expect(panel.textContent).toContain("No redacted areas yet");

    const exportButton = Array.from(panel.querySelectorAll("button")).find(
      (btn) => btn.textContent === "Export image",
    );
    expect(exportButton).toBeInstanceOf(HTMLButtonElement);
    expect((exportButton as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("ImageMosaicPlugin: 创建区域后的工具与选中状态", () => {
  // happy-dom 没实现指针捕获，也没有真实布局；组件在 pointerdown 里调
  // setPointerCapture，画布尺寸换算靠 getBoundingClientRect——两者都要桩掉，
  // 与 RegionCanvas.test.tsx 同样的理由。
  beforeEach(() => {
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
  });

  function selectFile(panel: HTMLElement, file: File): void {
    const input = panel.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("未找到文件选择输入框");
    Object.defineProperty(input, "files", {
      value: [file],
      configurable: true,
    });
    act(() => void input.dispatchEvent(new Event("change", { bubbles: true })));
  }

  async function mountLoaded(): Promise<HTMLElement> {
    const panel = mount();
    const file = new File([new Uint8Array(10)], "test.png", {
      type: "image/png",
    });
    selectFile(panel, file);
    // 让 FakeWorker 的 queueMicrotask 回复、usePluginWorker 的 promise 解决、
    // addFiles 里的 setLoaded 都跑完——一次 setTimeout(0) 足够排在所有微任务后面。
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    return panel;
  }

  function stubCanvasBounds(canvas: Element): void {
    Object.defineProperty(canvas, "getBoundingClientRect", {
      value: () => ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 400,
        bottom: 400,
        width: 400,
        height: 400,
        toJSON: () => ({}),
      }),
      configurable: true,
    });
  }

  function pointer(
    target: Element,
    type: string,
    clientX: number,
    clientY: number,
  ): void {
    const event = new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId: 1,
    });
    Object.defineProperties(event, {
      clientX: { value: clientX },
      clientY: { value: clientY },
    });
    act(() => void target.dispatchEvent(event));
  }

  function drag(
    target: Element,
    from: [number, number],
    to: [number, number],
  ): void {
    pointer(target, "pointerdown", from[0], from[1]);
    pointer(target, "pointermove", to[0], to[1]);
    pointer(target, "pointerup", to[0], to[1]);
  }

  function activeToolLabel(panel: HTMLElement): string | undefined {
    return Array.from(
      panel.querySelectorAll<HTMLButtonElement>(".mode-switch button"),
    ).find((btn) => btn.className.includes("is-active"))?.textContent;
  }

  it("画完一个矩形后仍停留在矩形工具，新区域被自动选中", async () => {
    const panel = await mountLoaded();
    const canvas = panel.querySelector(".mosaic-canvas");
    if (!(canvas instanceof HTMLElement)) throw new Error("画布未挂载");
    stubCanvasBounds(canvas);

    drag(canvas, [50, 50], [150, 150]);

    // 主要场景是一张照片里遮住好几张脸：画完一个之后工具必须还是矩形，
    // 不能被悄悄切回选择——否则每画一个都要多点一次工具栏。
    expect(activeToolLabel(panel)).toBe("Box");

    const rows = panel.querySelectorAll(".mosaic-region-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].className).toContain("is-selected");
  });

  it("可以连续画两个矩形而不用碰工具栏，新画的那个被选中", async () => {
    const panel = await mountLoaded();
    const canvas = panel.querySelector(".mosaic-canvas");
    if (!(canvas instanceof HTMLElement)) throw new Error("画布未挂载");
    stubCanvasBounds(canvas);

    drag(canvas, [50, 50], [100, 100]);
    drag(canvas, [200, 200], [260, 260]);

    expect(activeToolLabel(panel)).toBe("Box");

    const rows = panel.querySelectorAll(".mosaic-region-row");
    expect(rows).toHaveLength(2);
    expect(rows[0].className).not.toContain("is-selected");
    expect(rows[1].className).toContain("is-selected");
  });

  function selectToolButton(panel: HTMLElement): HTMLButtonElement {
    const button = Array.from(
      panel.querySelectorAll<HTMLButtonElement>(".mode-switch button"),
    ).find((btn) => btn.textContent === "Select");
    if (!button) throw new Error("未找到选择工具按钮");
    return button;
  }

  function findButton(panel: HTMLElement, label: string): HTMLButtonElement {
    const button = Array.from(panel.querySelectorAll("button")).find(
      (btn) => btn.textContent === label,
    );
    if (!(button instanceof HTMLButtonElement))
      throw new Error(`未找到「${label}」按钮`);
    return button;
  }

  function rectLeftPercent(panel: HTMLElement): number {
    const rect = panel.querySelector<HTMLElement>(".mosaic-rect");
    if (!rect) throw new Error("矩形未渲染");
    return Number.parseFloat(rect.style.left);
  }

  /**
   * React 会覆盖 `HTMLInputElement.prototype.value` 的 setter 来记录自己上次
   * 渲染的值；直接写 `input.value = x` 会被这个覆盖的 setter 拦下，React 察觉
   * 不到变化，也就不会触发合成 onChange。先走原生 prototype 的 setter 绕过
   * 这层拦截——`@testing-library/user-event` 内部用的也是这个技巧。与
   * RegionList.test.tsx 里的同名函数逻辑一致（本文件不共享测试工具，保持
   * 各测试文件独立自洽）。
   */
  function setInputValue(input: HTMLInputElement, value: string): void {
    const nativeSetter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    nativeSetter?.call(input, value);
    act(() => void input.dispatchEvent(new Event("input", { bubbles: true })));
  }

  function strengthValue(panel: HTMLElement): string {
    const range = panel.querySelector<HTMLInputElement>('input[type="range"]');
    if (!range) throw new Error("未找到强度滑杆");
    return range.value;
  }

  it("一次连续拖拽产生若干次 onChangeShape 之后，一次撤销回到拖拽前的位置——而不是拖拽中间的某一帧", async () => {
    const panel = await mountLoaded();
    const canvas = panel.querySelector(".mosaic-canvas");
    if (!(canvas instanceof HTMLElement)) throw new Error("画布未挂载");
    stubCanvasBounds(canvas);

    // 先画一个矩形（这是它自己的一步历史），再切到「选择」工具才能拖动它本体。
    drag(canvas, [50, 50], [150, 150]);
    act(() => selectToolButton(panel).click());

    const beforeDragLeft = rectLeftPercent(panel);

    // 一次连续手势里产生好几次 pointermove（也就是好几次 onChangeShape）。
    pointer(canvas, "pointerdown", 100, 100);
    pointer(canvas, "pointermove", 110, 100);
    pointer(canvas, "pointermove", 130, 100);
    pointer(canvas, "pointermove", 160, 100);
    pointer(canvas, "pointerup", 160, 100);

    const afterDragLeft = rectLeftPercent(panel);
    expect(afterDragLeft).not.toBeCloseTo(beforeDragLeft, 5);

    act(() => findButton(panel, "Undo").click());

    // 必须回到拖拽开始前的位置，而不是三次 pointermove 里任何一次的中间帧。
    expect(rectLeftPercent(panel)).toBeCloseTo(beforeDragLeft, 5);

    // 拖拽只应记为一步：这一次撤销之后，「创建区域」那一步仍然可撤销。
    expect(findButton(panel, "Undo").disabled).toBe(false);
  });

  it("一次连续拖动强度滑杆产生若干次 onChange 之后，一次撤销回到拖动前的强度——而不是拖动中间的某个值", async () => {
    const panel = await mountLoaded();
    const canvas = panel.querySelector(".mosaic-canvas");
    if (!(canvas instanceof HTMLElement)) throw new Error("画布未挂载");
    stubCanvasBounds(canvas);

    // 画一个矩形——默认 mosaic 效果，强度初始值是 DEFAULT_STRENGTH.mosaic。
    drag(canvas, [50, 50], [150, 150]);
    const beforeDragStrength = strengthValue(panel);

    const range = panel.querySelector<HTMLInputElement>('input[type="range"]');
    if (!range) throw new Error("未找到强度滑杆");

    // 一次连续拖动滑杆产生好几次 onChange，中途不松手。
    setInputValue(range, "40");
    setInputValue(range, "70");
    setInputValue(range, "100");

    expect(strengthValue(panel)).not.toBe(beforeDragStrength);

    // 松手（pointerup）才提交这一步。
    act(
      () => void range.dispatchEvent(new Event("pointerup", { bubbles: true })),
    );

    act(() => findButton(panel, "Undo").click());

    // 必须回到拖动开始前的强度，而不是 40 或 70 这类中间值。
    expect(strengthValue(panel)).toBe(beforeDragStrength);

    // 拖动只应记为一步：这一次撤销之后，「创建区域」那一步仍然可撤销。
    expect(findButton(panel, "Undo").disabled).toBe(false);
  });

  it("选中笔刷工具后拖拽画布，生成涂抹区域而不是矩形", async () => {
    const panel = await mountLoaded();
    act(() => findButton(panel, "Brush").click());
    const canvas = panel.querySelector(".mosaic-canvas");
    if (!(canvas instanceof HTMLElement)) throw new Error("画布未挂载");
    stubCanvasBounds(canvas);

    pointer(canvas, "pointerdown", 50, 50);
    pointer(canvas, "pointermove", 100, 80);
    pointer(canvas, "pointerup", 100, 80);

    const rows = panel.querySelectorAll(".mosaic-region-row");
    expect(rows).toHaveLength(1);
    expect(rows[0].querySelector(".mosaic-region-shape")?.textContent).toBe(
      "Brushed area 1",
    );
  });

  it("笔刷粗细滑杆的当前值原样传给画出的笔画，不是常量、也不按比例缩放", async () => {
    const panel = await mountLoaded();
    act(() => findButton(panel, "Brush").click());
    const range = panel.querySelector<HTMLInputElement>("#mosaic-brush-radius");
    if (!range) throw new Error("未找到笔刷粗细滑杆");

    // 80 是个跟任何「代理图缩放比例」都对不上的任意值——如果外壳把它乘以某个
    // ratio 再传给 RegionCanvas，落地的半径就不会精确等于 80。
    setInputValue(range, "80");

    const canvas = panel.querySelector(".mosaic-canvas");
    if (!(canvas instanceof HTMLElement)) throw new Error("画布未挂载");
    stubCanvasBounds(canvas);
    pointer(canvas, "pointerdown", 50, 50);
    pointer(canvas, "pointermove", 100, 80);
    pointer(canvas, "pointerup", 100, 80);

    const row = panel.querySelector(".mosaic-region-row");
    expect(row?.querySelector(".mosaic-region-radius")?.textContent).toBe(
      "Radius 80px",
    );
  });

  it("调粗细滑杆不会改动已经画好的笔画，只影响接下来新画的那一条", async () => {
    const panel = await mountLoaded();
    act(() => findButton(panel, "Brush").click());
    const canvas = panel.querySelector(".mosaic-canvas");
    if (!(canvas instanceof HTMLElement)) throw new Error("画布未挂载");
    stubCanvasBounds(canvas);

    // 第一笔用默认半径（24）画。
    pointer(canvas, "pointerdown", 50, 50);
    pointer(canvas, "pointermove", 90, 60);
    pointer(canvas, "pointerup", 90, 60);

    // 调粗，再画第二笔。
    const range = panel.querySelector<HTMLInputElement>("#mosaic-brush-radius");
    if (!range) throw new Error("未找到笔刷粗细滑杆");
    setInputValue(range, "100");

    pointer(canvas, "pointerdown", 150, 150);
    pointer(canvas, "pointermove", 200, 180);
    pointer(canvas, "pointerup", 200, 180);

    const rows = panel.querySelectorAll(".mosaic-region-row");
    expect(rows).toHaveLength(2);
    // 已经画好的第一条必须还是它诞生那一刻的半径——不能被后来的滑杆调整
    // 追溯性地改掉。
    expect(rows[0].querySelector(".mosaic-region-radius")?.textContent).toBe(
      "Radius 24px",
    );
    expect(rows[1].querySelector(".mosaic-region-radius")?.textContent).toBe(
      "Radius 100px",
    );
  });
});

describe("ImageMosaicPlugin: 中文界面", () => {
  it("切换到 zh 后显示中文文案", () => {
    const panel = mount();
    act(() => setLocale("zh"));

    expect(panel.textContent).toContain("图片打码");
    expect(panel.textContent).toContain("拖入一张图片");
    expect(panel.textContent).toContain("还没有遮盖区域");
    const link = panel.querySelector<HTMLAnchorElement>(
      'a[href="/image-privacy"]',
    );
    expect(link?.textContent).toBe("图片隐私清理");
    const exportButton = Array.from(panel.querySelectorAll("button")).find(
      (btn) => btn.textContent === "导出图片",
    );
    expect(exportButton).toBeInstanceOf(HTMLButtonElement);
  });
});
