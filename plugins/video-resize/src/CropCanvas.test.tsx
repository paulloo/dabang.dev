// @vitest-environment happy-dom
//
// Explicit per-file override: the repo-root vitest.workspace.ts doesn't reliably
// propagate each project's own environment setting, so pin it here too.
import { setLocale } from "@repo/i18n";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CropCanvas, type CropCanvasProps } from "./CropCanvas";
import { DEFAULT_CROP_VIEW, videoCenterAnchor } from "./lib/crop-view";

// React's act() checks this flag before allowing synchronous flushing in a
// non-browser test environment; happy-dom doesn't set it automatically.
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let created: string[] = [];
let revoked: string[] = [];
let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  setLocale("en");
  created = [];
  revoked = [];
  let counter = 0;
  // happy-dom has no real object URL store; stub it so the test can assert
  // that every URL handed out is eventually released.
  URL.createObjectURL = vi.fn(() => {
    counter += 1;
    const url = `blob:test-${counter}`;
    created.push(url);
    return url;
  });
  URL.revokeObjectURL = vi.fn((url: string) => {
    revoked.push(url);
  });
});

afterEach(() => {
  if (root && container) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
  vi.useRealTimers();
});

function fakeFile(name: string, size = 1000): File {
  return new File([new Uint8Array(size)], name, { type: "video/mp4" });
}

const baseProps: Omit<CropCanvasProps, "file"> = {
  source: null,
  frame: { width: 1080, height: 1920 },
  view: DEFAULT_CROP_VIEW,
  disabled: false,
  disabledReason: null,
  statusMessage: null,
  onViewChange: () => {},
};

function Harness({ file }: { file: File | null }) {
  return <CropCanvas {...baseProps} file={file} />;
}

function mount(file: File | null): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<Harness file={file} />);
  });
}

function mountWithProps(props: CropCanvasProps): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<CropCanvas {...props} />);
  });
}

function rerender(file: File | null): void {
  act(() => {
    root?.render(<Harness file={file} />);
  });
}

describe("CropCanvas: objectURL lifecycle", () => {
  it("revokes the previous URL when `file` changes", () => {
    mount(fakeFile("a.mp4"));
    expect(created).toHaveLength(1);
    expect(revoked).toHaveLength(0);

    rerender(fakeFile("b.mp4"));

    expect(created).toHaveLength(2);
    expect(revoked).toEqual([created[0]]);
  });

  it("revokes the outstanding URL on unmount", () => {
    mount(fakeFile("a.mp4"));
    expect(created).toHaveLength(1);

    act(() => root?.unmount());
    root = null;

    expect(revoked).toEqual([created[0]]);
  });

  it("does not create a URL when `file` is null", () => {
    mount(null);
    expect(created).toHaveLength(0);
    expect(revoked).toHaveLength(0);
  });
});

describe("CropCanvas: editing gestures", () => {
  it("zooms around the actual video centre even when the pointer is off-centre", () => {
    vi.useFakeTimers();
    const onViewChange = vi.fn();
    const startView = { zoom: 2, centerX: 0.42, centerY: 0.55 };
    mountWithProps({
      ...baseProps,
      file: fakeFile("a.mp4"),
      source: { width: 1920, height: 1080 },
      view: startView,
      onViewChange,
    });
    const frame = container?.querySelector(".crop-frame");
    expect(frame).toBeInstanceOf(HTMLElement);

    const wheel = new WheelEvent("wheel", {
      bubbles: true,
      cancelable: true,
      deltaY: -100,
    });
    // happy-dom's WheelEvent constructor currently drops mouse coordinates.
    Object.defineProperties(wheel, {
      clientX: { value: 12 },
      clientY: { value: 18 },
      deltaMode: { value: 0 },
    });
    act(() => {
      frame?.dispatchEvent(wheel);
      vi.advanceTimersByTime(200);
    });

    expect(wheel.defaultPrevented).toBe(true);
    expect(onViewChange).toHaveBeenCalledTimes(1);
    const committed = onViewChange.mock.calls[0]?.[0];
    expect(committed.zoom).toBeGreaterThan(startView.zoom);
    const source = { width: 1920, height: 1080 };
    const before = videoCenterAnchor(startView, baseProps.frame, source);
    const after = videoCenterAnchor(committed, baseProps.frame, source);
    expect(after.x).toBeCloseTo(before.x, 10);
    expect(after.y).toBeCloseTo(before.y, 10);
  });

  it("resizes the video from a corner handle without moving its centre", () => {
    const onViewChange = vi.fn();
    const startView = { zoom: 2, centerX: 0.42, centerY: 0.55 };
    mountWithProps({
      ...baseProps,
      file: fakeFile("a.mp4"),
      source: { width: 1920, height: 1080 },
      view: startView,
      onViewChange,
    });
    const frame = container?.querySelector(".crop-frame");
    const handle = container?.querySelector('[data-resize-handle="se"]');
    const selection = container?.querySelector(".crop-resize-box");
    expect(frame).toBeInstanceOf(HTMLElement);
    expect(handle).toBeInstanceOf(HTMLElement);
    expect(selection).toBeInstanceOf(HTMLElement);
    Object.defineProperty(frame, "getBoundingClientRect", {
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
    });
    Object.defineProperty(selection, "getBoundingClientRect", {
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
    });

    const dispatchPointer = (
      type: string,
      clientX: number,
      clientY: number,
    ) => {
      const event = new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 7,
      });
      Object.defineProperties(event, {
        clientX: { value: clientX },
        clientY: { value: clientY },
      });
      act(() => handle?.dispatchEvent(event));
    };

    dispatchPointer("pointerdown", 400, 400);
    dispatchPointer("pointermove", 450, 450);
    dispatchPointer("pointerup", 450, 450);

    expect(onViewChange).toHaveBeenCalledTimes(1);
    const committed = onViewChange.mock.calls[0]?.[0];
    expect(committed.zoom).toBeCloseTo(2.5, 6);
    const source = { width: 1920, height: 1080 };
    const before = videoCenterAnchor(startView, baseProps.frame, source);
    const after = videoCenterAnchor(committed, baseProps.frame, source);
    expect(after.x).toBeCloseTo(before.x, 10);
    expect(after.y).toBeCloseTo(before.y, 10);
  });
});

describe("CropCanvas: localized empty state", () => {
  it("prompts in English by default", () => {
    mount(null);
    expect(container?.querySelector(".crop-empty")?.textContent).toBe(
      "Choose a video to start framing",
    );
  });

  it("switches the prompt to Chinese when the locale changes", () => {
    mount(null);
    act(() => setLocale("zh"));
    expect(container?.querySelector(".crop-empty")?.textContent).toBe(
      "选择一个视频开始取景",
    );
  });
});
