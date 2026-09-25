// @vitest-environment happy-dom
import { setLocale } from "@repo/i18n";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  PageThumbnails,
  ThumbnailState,
} from "../hooks/use-page-thumbnails";
import { PageGrid } from "./PageGrid";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => setLocale("en"));

afterEach(() => {
  if (root) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

function mount(thumbnails: PageThumbnails, onToggle = vi.fn()): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root?.render(
      <PageGrid
        pageCount={3}
        selected={[2]}
        showOrder
        onToggle={onToggle}
        thumbnails={thumbnails}
      />,
    ),
  );
  return container;
}

function thumbs(
  entries: [number, ThumbnailState][],
  observe = vi.fn(),
): PageThumbnails {
  return { thumbnails: new Map(entries), unavailable: false, observe };
}

describe("PageGrid", () => {
  it("shows an image, an error label and a skeleton per state", () => {
    const host = mount(
      thumbs([
        [
          1,
          {
            status: "ready",
            url: "blob:one",
            width: 100,
            height: 141,
            pageWidth: 595,
            pageHeight: 842,
          },
        ],
        [2, { status: "error" }],
      ]),
    );
    const cells = host.querySelectorAll(".page-grid button");
    expect(cells[0].querySelector("img")?.getAttribute("src")).toBe("blob:one");
    expect(cells[1].textContent).toContain("Preview failed");
    expect(cells[2].querySelector(".page-thumb-skeleton")).not.toBeNull();
  });

  it("labels pages, marks selection and order", () => {
    const host = mount(thumbs([]));
    const cells = host.querySelectorAll<HTMLButtonElement>(".page-grid button");
    expect(cells[1].getAttribute("aria-label")).toBe("Page 2");
    expect(cells[1].getAttribute("aria-pressed")).toBe("true");
    expect(cells[1].querySelector("small")?.textContent).toBe("1");
    expect(cells[0].getAttribute("aria-pressed")).toBe("false");
  });

  it("registers each cell with the observer and forwards clicks", () => {
    const observe = vi.fn();
    const onToggle = vi.fn();
    const host = mount(thumbs([], observe), onToggle);
    expect(observe).toHaveBeenCalledTimes(3);
    act(() =>
      host.querySelectorAll<HTMLButtonElement>(".page-grid button")[2].click(),
    );
    expect(onToggle).toHaveBeenCalledWith(3);
  });
});
