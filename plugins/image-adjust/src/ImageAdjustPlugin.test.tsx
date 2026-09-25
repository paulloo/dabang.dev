// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setLocale } from "@repo/i18n";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ImageAdjustPlugin } from "./ImageAdjustPlugin";

// Tells React this environment drives updates through act().
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  setLocale("en");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<ImageAdjustPlugin />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("ImageAdjustPlugin i18n", () => {
  it("renders English by default", () => {
    expect(container.textContent).toContain("Blur radius");
    expect(container.textContent).toContain("Export image");
    expect(container.textContent).toContain("Drop an image here");
  });

  it("switches to Chinese when the locale changes", () => {
    act(() => setLocale("zh"));
    expect(container.textContent).toContain("模糊半径");
    expect(container.textContent).toContain("导出图片");
    expect(
      container.querySelector('[role="group"]')?.getAttribute("aria-label"),
    ).toBe("调整模式");
  });
});
