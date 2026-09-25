// @vitest-environment happy-dom
import { setLocale } from "@repo/i18n";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { VideoResizePlugin } from "./VideoResizePlugin";

// React's act() checks this flag before allowing synchronous flushing in a
// non-browser test environment; happy-dom doesn't set it automatically.
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function mount(): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root?.render(<VideoResizePlugin />));
  return container;
}

function optionLabels(el: HTMLElement, selector: string): (string | null)[] {
  return Array.from(el.querySelectorAll(`${selector} option`)).map(
    (option) => option.textContent,
  );
}

beforeEach(() => setLocale("en"));

afterEach(() => {
  if (root && container) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

describe("VideoResizePlugin i18n", () => {
  it("renders English copy and option labels by default", () => {
    const el = mount();
    expect(el.querySelector(".process-button")?.textContent).toBe(
      "Start resizing",
    );
    expect(optionLabels(el, "#ratio")[0]).toBe("9:16 portrait");
    expect(optionLabels(el, "#short-side")[0]).toBe("2160 (4K class)");
    expect(optionLabels(el, "#output")[0]).toBe("Keep original format");
  });

  it("switches to Chinese when the locale changes", () => {
    const el = mount();
    act(() => setLocale("zh"));
    expect(el.querySelector(".process-button")?.textContent).toBe(
      "开始调整画幅",
    );
    expect(optionLabels(el, "#ratio")[0]).toBe("9:16 竖屏");
    expect(optionLabels(el, "#short-side")[0]).toBe("2160（4K 级）");
    expect(el.querySelector(".mode-switch button")?.textContent).toBe("按比例");
  });
});
