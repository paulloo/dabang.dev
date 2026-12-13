// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setLocale } from "@repo/i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImageResizePlugin } from "./ImageResizePlugin";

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
    root.render(<ImageResizePlugin />);
  });
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("ImageResizePlugin i18n", () => {
  it("renders English by default", () => {
    expect(container.textContent).toContain("Resize images,");
    expect(container.textContent).toContain("Resize settings");
    expect(container.textContent).toContain("Three steps. No server.");
  });

  it("switches to Chinese when the locale changes", () => {
    act(() => setLocale("zh"));
    expect(container.textContent).toContain("图片尺寸修改，");
    expect(container.textContent).toContain("尺寸设置");
    expect(
      container.querySelector("section.workspace")?.getAttribute("aria-label"),
    ).toBe("图片尺寸修改工作区");
  });
});

describe("ImageResizePlugin mode controls", () => {
  function clickTab(label: string) {
    const tabs = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".segmented-tab"),
    );
    const target = tabs.find((btn) => btn.textContent?.trim() === label);
    expect(target).toBeDefined();
    act(() => {
      target!.click();
    });
  }

  it("switches between exact, single-side, and percentage controls", () => {
    expect(container.querySelector("#resize-width")).not.toBeNull();
    expect(container.querySelector("#resize-height")).not.toBeNull();

    clickTab("Single side");
    expect(container.querySelector("#resize-side-length")).not.toBeNull();
    expect(container.querySelector("#resize-width")).toBeNull();

    clickTab("Percentage");
    expect(container.querySelector("#resize-percent")).not.toBeNull();
    expect(container.querySelector("#resize-side-length")).toBeNull();
  });

  it("swaps width and height when swap button is clicked", () => {
    const presetButtons = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".preset-chip"),
    );
    const hdPreset = presetButtons.find((btn) =>
      btn.textContent?.includes("1920 × 1080"),
    );
    expect(hdPreset).toBeDefined();
    act(() => {
      hdPreset!.click();
    });

    const widthInput =
      container.querySelector<HTMLInputElement>("#resize-width")!;
    const heightInput =
      container.querySelector<HTMLInputElement>("#resize-height")!;
    expect(widthInput.value).toBe("1920");
    expect(heightInput.value).toBe("1080");

    const swapBtn = container.querySelector<HTMLButtonElement>(".swap-button")!;
    act(() => {
      swapBtn.click();
    });

    expect(widthInput.value).toBe("1080");
    expect(heightInput.value).toBe("1920");
  });
});

describe("ImageResizePlugin file queue and live preview", () => {
  class DecodedImage {
    naturalWidth = 1600;
    naturalHeight = 800;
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

  it("populates initial dimensions from first image and previews target dims in queue", async () => {
    const input =
      container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File([new Uint8Array(32)], "banner.png", {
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
    expect(
      container.querySelector<HTMLInputElement>("#resize-width")!.value,
    ).toBe("1600");
    expect(
      container.querySelector<HTMLInputElement>("#resize-height")!.value,
    ).toBe("800");

    // Switch to Percentage mode (default 50%) and check live preview pill
    const pctTab = Array.from(
      container.querySelectorAll<HTMLButtonElement>(".segmented-tab"),
    ).find((btn) => btn.textContent?.trim() === "Percentage")!;
    act(() => {
      pctTab.click();
    });

    expect(container.textContent).toContain("1600×800 → 800×400");
  });

  it("renders interactive drag preview, updates dimensions via handle drag, and resets to source size", async () => {
    const input =
      container.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File([new Uint8Array(32)], "banner.png", {
      type: "image/png",
    });
    Object.defineProperty(input, "files", {
      value: [file],
      configurable: true,
    });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const preview = container.querySelector(".resize-preview-card");
    expect(preview).not.toBeNull();
    const eastHandle = preview!.querySelector<HTMLButtonElement>(
      'button[data-handle="e"]',
    )!;
    expect(eastHandle).not.toBeNull();

    // Drag east handle inward by 40px to shrink the image
    act(() => {
      eastHandle.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          pointerId: 1,
          clientX: 400,
          clientY: 200,
        }),
      );
      eastHandle.dispatchEvent(
        new PointerEvent("pointermove", {
          bubbles: true,
          pointerId: 1,
          clientX: 360,
          clientY: 200,
        }),
      );
      eastHandle.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          pointerId: 1,
          clientX: 360,
          clientY: 200,
        }),
      );
    });

    const widthInput =
      container.querySelector<HTMLInputElement>("#resize-width")!;
    const heightInput =
      container.querySelector<HTMLInputElement>("#resize-height")!;
    expect(Number(widthInput.value)).toBeLessThan(1600);
    expect(Number(heightInput.value)).toBeLessThan(800);

    // Click reset button to restore original 1600x800
    const resetBtn =
      preview!.querySelector<HTMLButtonElement>(".preview-reset")!;
    expect(resetBtn.disabled).toBe(false);
    act(() => {
      resetBtn.click();
    });

    expect(widthInput.value).toBe("1600");
    expect(heightInput.value).toBe("800");
  });
});
