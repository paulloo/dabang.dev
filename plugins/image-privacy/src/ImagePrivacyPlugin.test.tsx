// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setLocale } from "@repo/i18n";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ImagePrivacyPlugin } from "./ImagePrivacyPlugin";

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
  act(() => root.render(<ImagePrivacyPlugin />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("ImagePrivacyPlugin i18n", () => {
  it("renders English by default", () => {
    expect(container.querySelector("h1")?.textContent).toBe(
      "Strip private data from your photos",
    );
    expect(container.textContent).toContain("files never leave this device.");
  });

  it("switches to Chinese when the locale changes", () => {
    act(() => setLocale("zh"));
    expect(container.querySelector("h1")?.textContent).toBe(
      "清除照片里的隐私信息",
    );
    expect(
      container.querySelector('[role="button"]')?.getAttribute("aria-label"),
    ).toBe("选择或拖入 JPEG、PNG、WebP 图片");
  });
});
