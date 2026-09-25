// @vitest-environment happy-dom
//
// Explicit per-file override: the repo-root vitest.workspace.ts doesn't reliably
// propagate each project's own environment setting, so pin it here too.
import { setLocale } from "@repo/i18n";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { VideoQueueList } from "./VideoQueueList";
import type { QueueItem } from "../queue/types";

// React's act() checks this flag before allowing synchronous flushing in a
// non-browser test environment; happy-dom doesn't set it automatically.
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  if (root && container) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

function fakeItem(id: string): QueueItem {
  return {
    id,
    file: new File([new Uint8Array(10)], `${id}.mp4`, { type: "video/mp4" }),
    status: "pending",
    progress: 0,
    source: null,
    result: null,
    error: null,
  };
}

function mount(ui: ReactElement): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(ui);
  });
  return container;
}

const noop = () => {};

beforeEach(() => setLocale("en"));

describe("VideoQueueList: video-compress regression guard (no selectedId/onSelect)", () => {
  // This is the branch's biggest regression risk for a plugin it never meant
  // to touch — video-compress passes neither prop and must render exactly as
  // it did before the a11y restructure: a plain <li> with no role, no
  // tabIndex, and no selection button wrapping the filename.
  it("renders the row with no role, no tabIndex, and no selection wrapper", () => {
    const el = mount(
      <VideoQueueList
        items={[fakeItem("a")]}
        isProcessing={false}
        downloadTitle="Download result"
        renderSubline={() => "1.0 MB"}
        onRetry={noop}
        onRemove={noop}
      />,
    );

    const row = el.querySelector("li");
    expect(row).not.toBeNull();
    expect(row?.hasAttribute("role")).toBe(false);
    expect(row?.hasAttribute("tabindex")).toBe(false);
    expect(row?.querySelector("button.queue-name")).toBeNull();
    expect(row?.querySelector("strong")?.textContent).toBe("a.mp4");
  });
});

describe("VideoQueueList: selectable row (video-resize passes onSelect)", () => {
  it("wraps the filename in a focusable, pressed-state button instead of putting role=button on the row", () => {
    const el = mount(
      <VideoQueueList
        items={[fakeItem("a")]}
        isProcessing={false}
        downloadTitle="Download result"
        renderSubline={() => "1.0 MB"}
        onRetry={noop}
        onRemove={noop}
        selectedId="a"
        onSelect={noop}
      />,
    );

    const row = el.querySelector("li");
    expect(row?.hasAttribute("role")).toBe(false);
    expect(row?.hasAttribute("tabindex")).toBe(false);

    const nameButton = row?.querySelector("button.queue-name");
    expect(nameButton).not.toBeNull();
    expect(nameButton?.getAttribute("aria-pressed")).toBe("true");
    expect(nameButton?.textContent).toBe("a.mp4");

    // The download/retry/remove controls must stay real, separately
    // operable elements — not swallowed into one giant toggle.
    expect(row?.querySelector("button.icon-button.ghost")).not.toBeNull();
  });
});

describe("VideoQueueList: localized controls", () => {
  it("labels the remove button in English by default", () => {
    const el = mount(
      <VideoQueueList
        items={[fakeItem("a")]}
        isProcessing={false}
        downloadTitle="Download result"
        renderSubline={() => "1.0 MB"}
        onRetry={noop}
        onRemove={noop}
      />,
    );
    expect(
      el.querySelector("button.icon-button.ghost")?.getAttribute("aria-label"),
    ).toBe("Remove");
  });

  it("labels the remove button in Chinese when the locale is zh", () => {
    act(() => setLocale("zh"));
    const el = mount(
      <VideoQueueList
        items={[fakeItem("a")]}
        isProcessing={false}
        downloadTitle="下载结果"
        renderSubline={() => "1.0 MB"}
        onRetry={noop}
        onRemove={noop}
      />,
    );
    expect(
      el.querySelector("button.icon-button.ghost")?.getAttribute("aria-label"),
    ).toBe("移除");
  });
});
