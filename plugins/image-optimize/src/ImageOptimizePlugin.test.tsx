// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setLocale } from "@repo/i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

describe("ImageOptimizePlugin default width", () => {
  function widthInput(): HTMLInputElement {
    return container.querySelector<HTMLInputElement>("#target-width")!;
  }

  // happy-dom never decodes blob images, so stub a decoder reporting 800px.
  class DecodedImage {
    naturalWidth = 800;
    naturalHeight = 600;
    onload: (() => void) | null = null;
    set src(_value: string) {
      queueMicrotask(() => this.onload?.());
    }
  }

  beforeEach(() => {
    vi.stubGlobal("Image", DecodedImage);
    vi.stubGlobal(
      "URL",
      class extends URL {
        static override createObjectURL = () => "blob:test";
        static override revokeObjectURL = () => {};
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function addPng() {
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File([new Uint8Array(16)], "photo.png", { type: "image/png" });
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
  }

  it("does not overwrite a width the user typed when files are added", async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(widthInput(), "640");
      widthInput().dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(widthInput().value).toBe("640");

    await addPng();

    expect(container.querySelector(".queue-list")).not.toBeNull();
    expect(widthInput().value).toBe("640");
  });
});
