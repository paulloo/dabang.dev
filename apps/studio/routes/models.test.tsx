// @vitest-environment happy-dom
//
// Explicit per-file override: the repo-root vitest.workspace.ts doesn't reliably
// propagate each project's own environment setting, so pin it here too.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CachedModel } from "@repo/model-core";
import { modelRegistry } from "../lib/model-registry";

// React's act() checks this flag before allowing synchronous flushing in a
// non-browser test environment; happy-dom doesn't set it automatically.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT =
  true;

const { listCachedModelsMock, clearModelMock } = vi.hoisted(() => ({
  listCachedModelsMock: vi.fn(),
  clearModelMock: vi.fn(),
}));

// Keep every other export (parseModelAsset, etc.) real — plugin config modules
// call parseModelAsset eagerly at import time, so a bare `{ ...mocked }` with
// no passthrough would break the modelRegistry import above.
vi.mock("@repo/model-core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@repo/model-core")>();
  return {
    ...actual,
    listCachedModels: listCachedModelsMock,
    clearModel: clearModelMock,
  };
});

const { ModelsPage } = await import("./models");

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  listCachedModelsMock.mockReset();
  clearModelMock.mockReset();
});

afterEach(() => {
  if (root && container) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
});

function mount(): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<ModelsPage />);
  });
}

function text(): string {
  return container?.textContent ?? "";
}

const isnet = modelRegistry[0];
const cachedIsnet: CachedModel = { asset: isnet, bytes: 123_456 };

describe("ModelsPage: loading", () => {
  it("挂载时立即显示读取中的提示", () => {
    listCachedModelsMock.mockReturnValue(new Promise(() => {})); // never resolves
    mount();
    expect(text()).toContain("正在读取本机缓存");
  });
});

describe("ModelsPage: unavailable path", () => {
  it("listCachedModels 拒绝时展示不可用提示而不是抛错", async () => {
    listCachedModelsMock.mockRejectedValue(new Error("Cache API disabled"));
    mount();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(text()).toContain("无法列出已下载的模型");
    expect(text()).not.toContain("正在读取本机缓存");
  });
});

describe("ModelsPage: empty vs populated", () => {
  it("空列表时只显示占位文案，不显示总大小或清除按钮", async () => {
    listCachedModelsMock.mockResolvedValue([]);
    mount();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(text()).toContain("本机还没有下载过任何模型");
    expect(text()).not.toContain("共占用");
    expect(container?.querySelector("button")).toBeNull();
  });

  it("有缓存时显示总大小、条目与清除按钮", async () => {
    listCachedModelsMock.mockResolvedValue([cachedIsnet]);
    mount();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(text()).toContain("共占用");
    expect(text()).toContain(isnet.label);
    expect(text()).not.toContain("本机还没有下载过任何模型");
    expect(container?.querySelector("button")).not.toBeNull();
  });
});

describe("ModelsPage: clearing a model", () => {
  it("点击清除调用 clearModel 并刷新列表", async () => {
    listCachedModelsMock
      .mockResolvedValueOnce([cachedIsnet])
      .mockResolvedValueOnce([]);
    clearModelMock.mockResolvedValue(undefined);
    mount();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(text()).toContain(isnet.label);
    const button = container?.querySelector("button");
    expect(button).not.toBeNull();

    await act(async () => {
      button?.dispatchEvent(new Event("click", { bubbles: true }));
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(clearModelMock).toHaveBeenCalledWith(isnet);
    expect(listCachedModelsMock).toHaveBeenCalledTimes(2);
    expect(text()).toContain("本机还没有下载过任何模型");
  });
});
