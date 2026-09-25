// @vitest-environment happy-dom
//
// 显式逐文件覆盖：仓库根的 vitest.workspace.ts 不能可靠地把每个 project 自己的
// environment 传下来，这里再钉一次（与本插件其余组件测试同样的理由）。
import { useCallback, useState } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setLocale } from "@repo/i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useObjectUrls } from "@repo/image-core";
import { SOURCE_FORMAT } from "./lib/export-format";
import type { WatermarkQueueItem } from "./lib/batch";
import { DEFAULT_SETTINGS } from "@repo/watermark-core/render";
import type { RenderResult } from "./protocol";
import { useBatchExport, type UseBatchExportResult } from "./useBatchExport";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

// happy-dom 没有真正的 object URL 存储；用同一套桩子记录「发出过哪些 / 撤销过
// 哪些」，与 packages/video-core/src/queue/use-video-queue.test.tsx 的
// "releases the previous URL when an item is retried" 同一手法——这样断言的是
// 真实 useObjectUrls 登记表收到的调用，不是随手搭的假注册表被不被调用。
let created: string[] = [];
let revoked: string[] = [];
let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  setLocale("en");
  created = [];
  revoked = [];
  let counter = 0;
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

function fakeQueueItem(name: string): WatermarkQueueItem {
  return {
    id: name,
    file: new File([new Uint8Array(16)], name, { type: "image/png" }),
    sourceUrl: `blob:source-${name}`,
    status: "pending",
    result: null,
    error: null,
  };
}

/**
 * 假 worker：只认 "render"，返回一份固定的渲染结果。这里要假的是 worker 本身
 * （测试环境没有真 worker 可用），不是 object URL 生命周期——那部分用下面
 * 真实的 useObjectUrls。少声明的参数（没有 payload/onProgress/transfer）在
 * TypeScript 里对函数类型是安全的收窄，不影响赋值给 RunFn。
 */
function fakeRun(renderBytes: Uint8Array) {
  return async function run<TResult>(type: string): Promise<TResult> {
    if (type === "render") {
      const result: RenderResult = {
        bytes: renderBytes,
        width: 10,
        height: 10,
        clamped: false,
      };
      return result as unknown as TResult;
    }
    throw new Error(`意料之外的请求类型：${type}`);
  };
}

type Captured = {
  items: WatermarkQueueItem[];
  batch: UseBatchExportResult;
};

type HarnessProps = {
  initial: WatermarkQueueItem[];
  run: ReturnType<typeof fakeRun>;
  onRender: (captured: Captured) => void;
};

// 定义在模块顶层而不是 mountBatchExport() 内部——嵌套在函数里的组件每次调用
// 都是新的组件身份，React 会把它当成一棵全新的树（与 WatermarkControls.test.tsx
// 的 Harness 同样的理由）。用 props 而不是闭包拿 run/initial，把「向外报告最新
// 渲染结果」的职责通过 onRender 显式传进来。
function Harness({ initial, run, onRender }: HarnessProps) {
  const [items, setItems] = useState<WatermarkQueueItem[]>(initial);
  const objectUrls = useObjectUrls();
  const patchItem = useCallback(
    (id: string, patch: Partial<WatermarkQueueItem>) => {
      setItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      );
    },
    [],
  );
  const batch = useBatchExport({
    items,
    settings: DEFAULT_SETTINGS,
    hasLogo: false,
    outputFormat: SOURCE_FORMAT,
    run,
    patchItem,
    createObjectUrl: objectUrls.create,
    revokeObjectUrl: objectUrls.revoke,
  });
  onRender({ items, batch });
  return null;
}

function mountBatchExport(initial: WatermarkQueueItem[]): {
  current: Captured;
} {
  const captured = { current: null as Captured | null };
  const run = fakeRun(new Uint8Array([1, 2, 3]));

  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(
      <Harness
        initial={initial}
        run={run}
        onRender={(next) => (captured.current = next)}
      />,
    );
  });

  if (!captured.current) throw new Error("Harness 未能捕获导出状态");
  return captured as { current: Captured };
}

describe("useBatchExport — 重复导出的 object URL 生命周期", () => {
  it("再次导出同一项时撤销上一轮的结果 URL", async () => {
    const handle = mountBatchExport([fakeQueueItem("a.png")]);

    await act(async () => {
      await handle.current.batch.exportAll();
    });
    const firstUrl = handle.current.items[0].result?.url;
    expect(firstUrl).toBeTruthy();
    expect(created).toContain(firstUrl);
    expect(revoked).not.toContain(firstUrl); // 第一轮结束时还不该被撤销

    await act(async () => {
      // exportAll 是从上一次渲染捕获的闭包，但 items 状态已经被第一轮的
      // patchItem 更新过——用最新的 handle.current 拿最新一次渲染产出的
      // exportAll，行为等同用户真的点了第二次「批量导出」。
      await handle.current.batch.exportAll();
    });
    const secondUrl = handle.current.items[0].result?.url;

    expect(revoked).toContain(firstUrl);
    expect(secondUrl).toBeTruthy();
    expect(secondUrl).not.toBe(firstUrl);
  });
});
