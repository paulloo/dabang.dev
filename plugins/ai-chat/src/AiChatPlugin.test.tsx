// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "@repo/i18n";
import { AiChatPlugin } from "./AiChatPlugin";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  setLocale("en");
  // happy-dom has no WebGPU, so the plugin settles on "unsupported".
  Object.defineProperty(navigator, "gpu", {
    configurable: true,
    value: undefined,
  });
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

async function mount(): Promise<HTMLDivElement> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(<AiChatPlugin />);
  });
  return container;
}

describe("AiChatPlugin", () => {
  it("renders English UI chrome by default", async () => {
    const view = await mount();
    expect(view.textContent).toContain("Your browser");
    expect(view.textContent).toContain("No WebGPU detected");
    expect(view.textContent).toContain("This browser doesn't provide WebGPU");
    expect(view.querySelector("textarea")?.getAttribute("aria-label")).toBe(
      "Chat input",
    );
  });

  it("switches to Chinese when the locale changes", async () => {
    const view = await mount();
    act(() => setLocale("zh"));
    expect(view.textContent).toContain("你的浏览器，");
    expect(view.textContent).toContain("当前浏览器未提供 WebGPU");
    expect(view.textContent).toContain("用简单的话解释 WebGPU 是什么");
    expect(view.querySelector("textarea")?.getAttribute("aria-label")).toBe(
      "对话输入",
    );
  });
});
