// @vitest-environment happy-dom
import { setLocale } from "@repo/i18n";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { VideoCompressPlugin } from "./VideoCompressPlugin";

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
  act(() => root?.render(<VideoCompressPlugin />));
  return container;
}

beforeEach(() => setLocale("en"));

afterEach(() => {
  if (root && container) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

describe("VideoCompressPlugin i18n", () => {
  it("renders English copy by default", () => {
    const el = mount();
    expect(el.querySelector("h1")?.textContent).toBe(
      "Smaller videos,privacy that stays put.",
    );
    expect(el.querySelector(".process-button")?.textContent).toBe(
      "Start compressing",
    );
    const options = Array.from(el.querySelectorAll("#quality option")).map(
      (option) => option.textContent,
    );
    expect(options).toEqual(["Smaller file", "Balanced", "Higher quality"]);
  });

  it("switches to Chinese when the locale changes", () => {
    const el = mount();
    act(() => setLocale("zh"));
    expect(el.querySelector("h1")?.textContent).toBe(
      "视频变小，隐私不离开电脑。",
    );
    expect(el.querySelector(".process-button")?.textContent).toBe("开始压缩");
    expect(el.querySelector(".drop-prompt strong")?.textContent).toBe(
      "拖入视频，可一次多个",
    );
  });
});
