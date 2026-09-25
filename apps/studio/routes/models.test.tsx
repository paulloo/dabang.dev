// @vitest-environment happy-dom
//
// Explicit per-file override: the repo-root vitest.workspace.ts doesn't reliably
// propagate each project's own environment setting, so pin it here too.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@repo/i18n";
import type { CachedModel, ModelAsset } from "@repo/model-core";
import { modelRegistry } from "../lib/model-registry";

// React's act() checks this flag before allowing synchronous flushing in a
// non-browser test environment; happy-dom doesn't set it automatically.
(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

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
  setLocale("en");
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

// Flushes the microtask queue enough times to let a `.then()/.catch()/
// .finally()` chain of any length settle before the next assertion.
async function flush(times = 4): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await Promise.resolve();
  }
}

const isnet = modelRegistry[0];
const cachedIsnet: CachedModel = { asset: isnet, bytes: 123_456 };

// A second, synthetic asset — not a real registry entry — used only to prove
// that two rows produce two distinct accessible names. `modelRegistry` has a
// single entry today (Task 27 adds a second later), so a test that wants to
// assert "distinct" needs two rows regardless of what's actually registered.
const yunet: ModelAsset = {
  id: "yunet-face-detect",
  label: "YuNet Face Detect",
  sizeBytes: 500_000,
  sha256: "0".repeat(64),
  mirrors: ["https://example.com/a", "https://example.com/b"],
};
const cachedYunet: CachedModel = { asset: yunet, bytes: 654_321 };

describe("ModelsPage: loading", () => {
  it("挂载时立即显示读取中的提示", () => {
    listCachedModelsMock.mockReturnValue(new Promise(() => {})); // never resolves
    mount();
    expect(text()).toContain("Reading the local cache");
  });
});

describe("ModelsPage: locale", () => {
  it("切换到中文后展示中文文案", () => {
    listCachedModelsMock.mockReturnValue(new Promise(() => {}));
    mount();
    act(() => setLocale("zh"));
    expect(text()).toContain("正在读取本机缓存");
    expect(text()).toContain("已下载的模型");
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

    expect(text()).toContain("downloaded models can't be listed");
    expect(text()).not.toContain("Reading the local cache");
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

    expect(text()).toContain("No models have been downloaded");
    expect(text()).not.toContain("in total");
    expect(container?.querySelector("button")).toBeNull();
  });

  it("有缓存时显示总大小、条目与清除按钮", async () => {
    listCachedModelsMock.mockResolvedValue([cachedIsnet]);
    mount();

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(text()).toContain("in total");
    expect(text()).toContain(isnet.label);
    expect(text()).not.toContain("No models have been downloaded");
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
    expect(text()).toContain("No models have been downloaded");
  });
});

describe("ModelsPage: clear failure", () => {
  it("clearModel 拒绝时展示错误提示，并重新读取以确认列表没有撒谎", async () => {
    listCachedModelsMock.mockResolvedValue([cachedIsnet]);
    clearModelMock.mockRejectedValue(new Error("quota exceeded"));
    mount();

    await act(async () => {
      await flush();
    });

    const button = container?.querySelector("button");
    expect(button).not.toBeNull();

    await act(async () => {
      button?.dispatchEvent(new Event("click", { bubbles: true }));
      await flush();
    });

    // A rejected clearModel must still trigger a refresh — otherwise the UI
    // could keep showing a model as gone when it never actually left the
    // cache. It must also surface something the user can read, not just
    // swallow the rejection.
    expect(listCachedModelsMock).toHaveBeenCalledTimes(2);
    expect(text()).toContain(isnet.label);
    expect(text()).toMatch(/Couldn't clear.*try again/);
  });
});

describe("ModelsPage: accessible names per row", () => {
  it("两条记录的清除按钮拥有不同的可访问名称", async () => {
    listCachedModelsMock.mockResolvedValue([cachedIsnet, cachedYunet]);
    mount();

    await act(async () => {
      await flush();
    });

    const buttons = Array.from(container?.querySelectorAll("button") ?? []);
    expect(buttons).toHaveLength(2);

    const labels = buttons.map((button) => button.getAttribute("aria-label"));
    expect(new Set(labels).size).toBe(2);
    expect(labels).toContain(`Clear ${isnet.label}`);
    expect(labels).toContain(`Clear ${yunet.label}`);
  });
});
