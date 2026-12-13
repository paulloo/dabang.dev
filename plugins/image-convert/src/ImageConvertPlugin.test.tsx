// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setLocale } from "@repo/i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImageConvertPlugin } from "./ImageConvertPlugin";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  setLocale("en");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root.render(<ImageConvertPlugin />);
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("ImageConvertPlugin i18n", () => {
  it("renders English by default", () => {
    expect(container.textContent).toContain("Convert image formats,");
    expect(container.textContent).toContain("Target format");
    expect(container.textContent).toContain("Three steps. No server.");
  });

  it("switches to Chinese when the locale changes", () => {
    act(() => setLocale("zh"));
    expect(container.textContent).toContain("图片格式转换，");
    expect(container.textContent).toContain("目标格式");
    expect(
      container.querySelector("section.workspace")?.getAttribute("aria-label"),
    ).toBe("图片格式转换工作区");
  });
});

describe("ImageConvertPlugin format controls", () => {
  function clickFormat(label: string) {
    const buttons = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".format-option"),
    );
    const target = buttons.find((btn) => btn.textContent?.startsWith(label));
    expect(target).toBeDefined();
    act(() => {
      target!.click();
    });
  }

  it("shows quality slider for WebP and JPEG, hides it for PNG/BMP/ICO", () => {
    // Default is WebP -> quality slider shown, background fill hidden
    expect(container.querySelector("#convert-quality")).not.toBeNull();
    expect(container.querySelector("#convert-bg-color")).toBeNull();

    clickFormat("JPEG");
    expect(container.querySelector("#convert-quality")).not.toBeNull();
    expect(container.querySelector("#convert-bg-color")).not.toBeNull();

    clickFormat("PNG");
    expect(container.querySelector("#convert-quality")).toBeNull();
    expect(container.querySelector("#convert-bg-color")).toBeNull();

    clickFormat("BMP");
    expect(container.querySelector("#convert-quality")).toBeNull();
    expect(container.querySelector("#convert-bg-color")).not.toBeNull();

    clickFormat("ICO");
    expect(container.querySelector("#convert-quality")).toBeNull();
    expect(container.querySelector("#convert-ico-size")).not.toBeNull();
  });
});

describe("ImageConvertPlugin file queue", () => {
  class DecodedImage {
    naturalWidth = 640;
    naturalHeight = 480;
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

  it("adds valid images to the queue and shows format flow pill", async () => {
    const input =
      container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File([new Uint8Array(32)], "sample.png", {
      type: "image/png",
    });
    Object.defineProperty(input, "files", {
      value: [file],
      configurable: true,
    });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(container.querySelector(".queue-list")).not.toBeNull();
    expect(container.textContent).toContain("sample.png");
    expect(container.textContent).toContain("PNG → WEBP");
  });
});
