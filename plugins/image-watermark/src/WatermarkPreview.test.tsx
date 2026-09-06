// @vitest-environment happy-dom
//
// 显式逐文件覆盖：仓库根的 vitest.workspace.ts 不能可靠地把每个 project 自己的
// environment 传下来，这里再钉一次。
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WatermarkPreview, type WatermarkPreviewProps } from "./WatermarkPreview";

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

const baseProps: WatermarkPreviewProps = {
  bitmap: null,
  source: { width: 400, height: 400 },
  placement: { mode: "free", x: 0.5, y: 0.5 },
  statusMessage: null,
  onFreeMove: () => {},
};

function mount(props: Partial<WatermarkPreviewProps>): HTMLElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<WatermarkPreview {...baseProps} {...props} />);
  });
  const canvas = container.querySelector(".watermark-preview");
  if (!(canvas instanceof HTMLElement)) throw new Error("预览未渲染");
  // 画布固定成 400×400 且原点在 (0,0)，clientX 因此等于像素坐标。
  Object.defineProperty(canvas, "getBoundingClientRect", {
    value: () => ({
      x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 400,
      width: 400, height: 400, toJSON: () => ({}),
    }),
  });
  return canvas;
}

function drag(target: Element, from: [number, number], to: [number, number]): void {
  for (const [type, [x, y]] of [
    ["pointerdown", from], ["pointermove", to], ["pointerup", to],
  ] as const) {
    const event = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1 });
    Object.defineProperties(event, { clientX: { value: x }, clientY: { value: y } });
    act(() => void target.dispatchEvent(event));
  }
}

describe("WatermarkPreview", () => {
  it("free 模式下拖拽上报归一化坐标", () => {
    const onFreeMove = vi.fn();
    const canvas = mount({ onFreeMove });

    drag(canvas, [200, 200], [300, 100]);

    expect(onFreeMove).toHaveBeenCalled();
    const [x, y] = onFreeMove.mock.calls.at(-1)!;
    expect(x).toBeCloseTo(0.75, 5);
    expect(y).toBeCloseTo(0.25, 5);
  });

  it("anchor 模式下拖拽不上报——位置由锚点决定", () => {
    const onFreeMove = vi.fn();
    const canvas = mount({
      onFreeMove,
      placement: { mode: "anchor", anchor: "br", offsetX: 3, offsetY: 3 },
    });

    drag(canvas, [200, 200], [300, 100]);

    expect(onFreeMove).not.toHaveBeenCalled();
  });

  it("tile 模式下拖拽不上报", () => {
    const onFreeMove = vi.fn();
    const canvas = mount({
      onFreeMove,
      placement: { mode: "tile", angle: 30, gapX: 10, gapY: 10, stagger: false },
    });

    drag(canvas, [200, 200], [300, 100]);

    expect(onFreeMove).not.toHaveBeenCalled();
  });

  it("拖到画布外时坐标被钳制在 0..1", () => {
    const onFreeMove = vi.fn();
    const canvas = mount({ onFreeMove });

    drag(canvas, [200, 200], [900, -400]);

    const [x, y] = onFreeMove.mock.calls.at(-1)!;
    expect(x).toBeLessThanOrEqual(1);
    expect(x).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThanOrEqual(1);
    expect(y).toBeGreaterThanOrEqual(0);
  });

  it("source 为 null 时渲染空态且不崩溃", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root?.render(<WatermarkPreview {...baseProps} source={null} />);
    });
    expect(container.textContent).toContain("选择");
  });

  it("statusMessage 非空时把它显示出来", () => {
    mount({ statusMessage: "正在读取图片…" });
    expect(container?.textContent).toContain("正在读取图片…");
  });
});
