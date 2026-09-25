// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setLocale } from "@repo/i18n";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ImageOptimizePlugin } from "./ImageOptimizePlugin";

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
  act(() => root.render(<ImageOptimizePlugin />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("ImageOptimizePlugin i18n", () => {
  it("renders English by default", () => {
    expect(container.textContent).toContain("Output settings");
    expect(container.textContent).toContain("Three steps. No server.");
    expect(container.textContent).toContain("Choose images");
  });

  it("switches to Chinese when the locale changes", () => {
    act(() => setLocale("zh"));
    expect(container.textContent).toContain("输出设置");
    expect(container.textContent).toContain("只有三步，没有服务器。");
    expect(
      container.querySelector("section.workspace")?.getAttribute("aria-label"),
    ).toBe("图片处理工作区");
  });
});
