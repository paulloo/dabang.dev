// @vitest-environment happy-dom
//
// Explicit per-file override: the repo-root vitest.workspace.ts doesn't reliably
// propagate each project's own environment setting, so pin it here too.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CropCanvas, type CropCanvasProps } from "./CropCanvas";
import { DEFAULT_CROP_VIEW } from "./lib/crop-view";

// React's act() checks this flag before allowing synchronous flushing in a
// non-browser test environment; happy-dom doesn't set it automatically.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

let created: string[] = [];
let revoked: string[] = [];
let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  created = [];
  revoked = [];
  let counter = 0;
  // happy-dom has no real object URL store; stub it so the test can assert
  // that every URL handed out is eventually released.
  URL.createObjectURL = vi.fn(() => {
    counter += 1;
    const url = `blob:test-${counter}`;
    created.push(url);
    return url;
  });
  URL.revokeObjectURL = vi.fn((url: string) => {
    revoked.push(url);
  });
});

afterEach(() => {
  if (root && container) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

function fakeFile(name: string, size = 1000): File {
  return new File([new Uint8Array(size)], name, { type: "video/mp4" });
}

const baseProps: Omit<CropCanvasProps, "file"> = {
  source: null,
  frame: { width: 1080, height: 1920 },
  view: DEFAULT_CROP_VIEW,
  disabled: false,
  disabledReason: null,
  statusMessage: null,
  onViewChange: () => {},
};

function Harness({ file }: { file: File | null }) {
  return <CropCanvas {...baseProps} file={file} />;
}

function mount(file: File | null): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<Harness file={file} />);
  });
}

function rerender(file: File | null): void {
  act(() => {
    root?.render(<Harness file={file} />);
  });
}

describe("CropCanvas: objectURL lifecycle", () => {
  it("revokes the previous URL when `file` changes", () => {
    mount(fakeFile("a.mp4"));
    expect(created).toHaveLength(1);
    expect(revoked).toHaveLength(0);

    rerender(fakeFile("b.mp4"));

    expect(created).toHaveLength(2);
    expect(revoked).toEqual([created[0]]);
  });

  it("revokes the outstanding URL on unmount", () => {
    mount(fakeFile("a.mp4"));
    expect(created).toHaveLength(1);

    act(() => root?.unmount());
    root = null;

    expect(revoked).toEqual([created[0]]);
  });

  it("does not create a URL when `file` is null", () => {
    mount(null);
    expect(created).toHaveLength(0);
    expect(revoked).toHaveLength(0);
  });
});
