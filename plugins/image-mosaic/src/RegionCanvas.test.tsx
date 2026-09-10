// @vitest-environment happy-dom
//
// 显式逐文件覆盖：仓库根的 vitest.workspace.ts 不能可靠地把每个 project 自己的
// environment 传下来，这里再钉一次。
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RegionCanvas, type RegionCanvasProps } from "./RegionCanvas";
import { createRegion } from "./lib/regions";

// React 的 act() 在非浏览器环境下会先查这个标志；happy-dom 不会自动设置。
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  // happy-dom 没有实现指针捕获；组件在 pointerdown 里会调它。
  Element.prototype.setPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
});

afterEach(() => {
  if (root && container) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

const rectRegion = createRegion(
  { kind: "rect", rect: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 } },
  "mosaic",
  "r1",
);

const baseProps: RegionCanvasProps = {
  previewBitmap: null,
  source: { width: 400, height: 400 },
  regions: [],
  selectedId: null,
  tool: "select",
  brushRadius: 24,
  compareOriginal: false,
  originalBitmap: null,
  onSelect: () => {},
  onCreate: () => {},
  onChangeShape: () => {},
  onDelete: () => {},
};

/** 画布固定成 400×400 且原点在 (0,0)，这样 clientX 就等于像素坐标。 */
function stubBounds(element: Element): void {
  Object.defineProperty(element, "getBoundingClientRect", {
    value: () => ({
      x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 400,
      width: 400, height: 400, toJSON: () => ({}),
    }),
  });
}

function mount(props: Partial<RegionCanvasProps>): HTMLElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<RegionCanvas {...baseProps} {...props} />);
  });
  const canvas = container.querySelector(".mosaic-canvas");
  if (!(canvas instanceof HTMLElement)) throw new Error("画布未渲染");
  stubBounds(canvas);
  return canvas;
}

function pointer(target: Element, type: string, clientX: number, clientY: number): void {
  const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1 });
  Object.defineProperties(event, {
    clientX: { value: clientX },
    clientY: { value: clientY },
  });
  act(() => void target.dispatchEvent(event));
}

function drag(target: Element, from: [number, number], to: [number, number]): void {
  pointer(target, "pointerdown", from[0], from[1]);
  pointer(target, "pointermove", to[0], to[1]);
  pointer(target, "pointerup", to[0], to[1]);
}

describe("RegionCanvas: 创建", () => {
  it("rect 工具下拖拽产生归一化的 rect 形状", () => {
    const onCreate = vi.fn();
    const canvas = mount({ tool: "rect", onCreate });

    drag(canvas, [100, 100], [300, 200]);

    expect(onCreate).toHaveBeenCalledTimes(1);
    const shape = onCreate.mock.calls[0][0];
    expect(shape.kind).toBe("rect");
    expect(shape.rect.x).toBeCloseTo(0.25, 5);
    expect(shape.rect.y).toBeCloseTo(0.25, 5);
    expect(shape.rect.width).toBeCloseTo(0.5, 5);
    expect(shape.rect.height).toBeCloseTo(0.25, 5);
  });

  it("反向拖拽也产生正矩形", () => {
    const onCreate = vi.fn();
    const canvas = mount({ tool: "rect", onCreate });

    drag(canvas, [300, 300], [100, 100]);

    const shape = onCreate.mock.calls[0][0];
    expect(shape.rect.width).toBeGreaterThan(0);
    expect(shape.rect.height).toBeGreaterThan(0);
    expect(shape.rect.x).toBeCloseTo(0.25, 5);
  });

  it("brush 工具下拖拽产生 stroke 形状，且带上当前笔刷半径", () => {
    const onCreate = vi.fn();
    const canvas = mount({ tool: "brush", brushRadius: 24, onCreate });

    pointer(canvas, "pointerdown", 100, 100);
    pointer(canvas, "pointermove", 150, 120);
    pointer(canvas, "pointermove", 200, 140);
    pointer(canvas, "pointerup", 200, 140);

    const shape = onCreate.mock.calls[0][0];
    expect(shape.kind).toBe("stroke");
    expect(shape.points.length).toBeGreaterThan(1);
    expect(shape.radius).toBe(24);
  });
});

describe("RegionCanvas: 选择与编辑", () => {
  it("点击矩形内部会选中它", () => {
    const onSelect = vi.fn();
    const canvas = mount({ regions: [rectRegion], onSelect });

    pointer(canvas, "pointerdown", 200, 200);
    pointer(canvas, "pointerup", 200, 200);

    expect(onSelect).toHaveBeenCalledWith("r1");
  });

  it("点击空白处取消选中", () => {
    const onSelect = vi.fn();
    const canvas = mount({ regions: [rectRegion], selectedId: "r1", onSelect });

    pointer(canvas, "pointerdown", 10, 10);
    pointer(canvas, "pointerup", 10, 10);

    expect(onSelect).toHaveBeenCalledWith(null);
  });

  it("拖动已选中的矩形调用 onChangeShape 而不是 onCreate", () => {
    const onChangeShape = vi.fn();
    const onCreate = vi.fn();
    const canvas = mount({
      regions: [rectRegion], selectedId: "r1", onChangeShape, onCreate,
    });

    drag(canvas, [200, 200], [240, 200]);

    expect(onCreate).not.toHaveBeenCalled();
    expect(onChangeShape).toHaveBeenCalled();
    const [id, shape] = onChangeShape.mock.calls.at(-1)!;
    expect(id).toBe("r1");
    expect(shape.rect.x).toBeGreaterThan(rectRegion.shape.kind === "rect" ? rectRegion.shape.rect.x : 0);
  });

  it("拖手柄改尺寸而不是改位置", () => {
    const onChangeShape = vi.fn();
    mount({ regions: [rectRegion], selectedId: "r1", onChangeShape });
    const handle = container?.querySelector('[data-resize-handle="se"]');
    expect(handle).toBeInstanceOf(HTMLElement);

    pointer(handle!, "pointerdown", 300, 300);
    pointer(handle!, "pointermove", 340, 340);
    pointer(handle!, "pointerup", 340, 340);

    const shape = onChangeShape.mock.calls.at(-1)![1];
    expect(shape.rect.x).toBeCloseTo(0.25, 5);
    expect(shape.rect.width).toBeGreaterThan(0.5);
  });

  it("选中后按 Delete 调用 onDelete", () => {
    const onDelete = vi.fn();
    mount({ regions: [rectRegion], selectedId: "r1", onDelete });
    const box = container?.querySelector(".mosaic-rect");

    act(() => void box?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Delete", bubbles: true }),
    ));

    expect(onDelete).toHaveBeenCalledWith("r1");
  });

  it("选中后按方向键微调位置", () => {
    const onChangeShape = vi.fn();
    mount({ regions: [rectRegion], selectedId: "r1", onChangeShape });
    const box = container?.querySelector(".mosaic-rect");

    act(() => void box?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    ));

    const shape = onChangeShape.mock.calls.at(-1)![1];
    expect(shape.rect.x).toBeGreaterThan(0.25);
  });
});

describe("RegionCanvas: 空态", () => {
  it("source 为 null 时不崩溃且不渲染区域", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(<RegionCanvas {...baseProps} source={null} regions={[rectRegion]} />);
    });
    expect(container.querySelectorAll(".mosaic-rect")).toHaveLength(0);
  });
});
