// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setLocale } from "@repo/i18n";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { BatchSummary } from "../queue/types";
import { BatchSummaryPanel } from "./BatchSummaryPanel";
import { ImageDropZone } from "./ImageDropZone";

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
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const summary: BatchSummary = {
  pendingCount: 0,
  doneCount: 1,
  errorCount: 2,
  totalBefore: 2048,
  totalAfter: 1024,
  savings: 50,
};

describe("ImageDropZone", () => {
  it("renders English defaults", () => {
    act(() =>
      root.render(
        <ImageDropZone
          itemCount={0}
          accept="image/*"
          hint="hint"
          onFiles={() => {}}
        />,
      ),
    );
    expect(container.textContent).toContain("Choose images");
  });

  it("switches to Chinese live when the locale changes", () => {
    act(() =>
      root.render(
        <ImageDropZone
          itemCount={2}
          accept="image/*"
          hint="hint"
          onFiles={() => {}}
        />,
      ),
    );
    expect(container.textContent).toContain("2 images selected");
    act(() => setLocale("zh"));
    expect(container.textContent).toContain("继续添加图片");
    expect(container.textContent).toContain("已选 2 张");
  });

  it("keeps caller-supplied copy", () => {
    act(() =>
      root.render(
        <ImageDropZone
          itemCount={0}
          accept="image/*"
          hint="hint"
          title="Custom"
          onFiles={() => {}}
        />,
      ),
    );
    expect(container.textContent).toContain("Custom");
  });
});

describe("BatchSummaryPanel", () => {
  it("renders English labels and failure note", () => {
    act(() =>
      root.render(<BatchSummaryPanel summary={summary} itemCount={3} />),
    );
    expect(container.textContent).toContain("Saved");
    expect(container.textContent).toContain("2 images failed");
  });

  it("maps the legacy 个 unit to files and renders Chinese", () => {
    setLocale("zh");
    act(() =>
      root.render(
        <BatchSummaryPanel summary={summary} itemCount={3} unit="个" />,
      ),
    );
    expect(container.textContent).toContain("节省");
    expect(container.textContent).toContain("2 个处理失败");
  });
});
