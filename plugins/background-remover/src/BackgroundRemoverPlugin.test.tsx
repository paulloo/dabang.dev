// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setLocale } from "@repo/i18n";
import { BackgroundRemoverPlugin } from "./BackgroundRemoverPlugin";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  setLocale("en");
  // No WebGPU adapter: detectBackend settles on the WASM/CPU fallback note.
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
    root?.render(<BackgroundRemoverPlugin />);
  });
  return container;
}

describe("BackgroundRemoverPlugin", () => {
  it("renders English by default", async () => {
    const view = await mount();
    expect(view.querySelector("h1")?.textContent).toBe(
      "Remove backgrounds locally. No uploads.",
    );
    expect(view.textContent).toContain("Drop or choose images");
    expect(view.textContent).toContain("falls back to the CPU");
  });

  it("renders Chinese after switching locale", async () => {
    const view = await mount();
    act(() => setLocale("zh"));
    expect(view.querySelector("h1")?.textContent).toBe("本地抠图，图片不上传");
    expect(view.textContent).toContain("拖入或选择图片");
    expect(view.textContent).toContain("已回退到 CPU 模式");
  });
});
