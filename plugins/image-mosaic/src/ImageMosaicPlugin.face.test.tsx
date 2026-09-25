// @vitest-environment happy-dom
//
// 人脸识别接入的界面测试，与 ImageMosaicPlugin.test.tsx 分开成独立文件——后者
// 顶部注释已经说明「本文件不共享测试工具，保持各测试文件独立自洽」，这里延续
// 同一约定，而不是往那份已经不小的文件里继续堆砌。
//
// 这份文件覆盖的是任务简报明确要求的六个反证实验里跟界面相关的五个：
// 懒加载 worker（1）、首次确认（2）、识别结果变成普通可编辑区域（3）、
// 批量撤销（4）、空结果文案（5）。第 6 个（model-registry 含 YuNet）在
// apps/studio/lib/model-registry.test.ts 里。
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { setLocale } from "@repo/i18n";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { ImageMosaicPlugin } from "./ImageMosaicPlugin";
import { imageMosaicMessages } from "./messages";

const FACE_DETECTION_CONFIRM_MESSAGE = imageMosaicMessages.en.faceConfirm;
const NO_FACES_MESSAGE = imageMosaicMessages.en.noFaces;
import type { FaceBox } from "./lib/yunet";

type FakeMessage = {
  data: {
    requestId: string;
    status: "done" | "error";
    result?: unknown;
    message?: string;
  };
};

/** 每次 `new Worker(url, ...)` 被调用时记下的 url 字符串，供断言懒加载用。 */
let createdWorkerUrls: string[] = [];

/** 下一次 `detect` 请求要回声的人脸框——测试逐个用例设置。 */
let nextDetectFaces: FaceBox[] = [];

/**
 * 让 `detect` 请求的回复卡住，直到测试显式调用 `releaseHeldDetect()`——
 * 用来精确构造「识别进行中，用户先换了张图，识别结果才姗姗来迟」的时序，
 * 而不必依赖真实计时器猜时间差。只影响 `detect`，`load`/`preview`/
 * `export`/`release` 照常立即回声，换图（第二次 load）才能在这段等待期间
 * 正常完成。
 */
let holdDetect = false;
let heldDetectDeliveries: Array<() => void> = [];
function holdNextDetect(): void {
  holdDetect = true;
}
function releaseHeldDetect(): void {
  holdDetect = false;
  const deliveries = heldDetectDeliveries;
  heldDetectDeliveries = [];
  for (const deliver of deliveries) deliver();
}

/**
 * 同一个桩类同时扮演像素 worker 与人脸 worker：请求体里的 `type` 字段决定
 * 回声哪种结果。`load`/`preview`/`export`/`release` 回声固定的 4x4 空白位图
 * （同 ImageMosaicPlugin.test.tsx 的 FakeWorker），`detect` 回声
 * `nextDetectFaces`。都不做任何真实解码/推理，只把 usePluginWorker 的往返
 * 跑通，供断言纯 React 状态转移用。
 */
class FakeWorker {
  private listeners = new Map<string, Set<(event: FakeMessage) => void>>();

  constructor(url: string | URL) {
    createdWorkerUrls.push(String(url));
  }

  addEventListener(type: string, fn: (event: FakeMessage) => void): void {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)?.add(fn);
  }

  removeEventListener(type: string, fn: (event: FakeMessage) => void): void {
    this.listeners.get(type)?.delete(fn);
  }

  postMessage(request: { requestId: string; type: string }): void {
    const deliver = () => {
      queueMicrotask(() => {
        const message: FakeMessage = { data: buildFakeResponse(request) };
        for (const fn of this.listeners.get("message") ?? []) fn(message);
      });
    };
    if (request.type === "detect" && holdDetect) {
      heldDetectDeliveries.push(deliver);
      return;
    }
    deliver();
  }

  terminate(): void {}
}

function buildFakeResponse(request: {
  requestId: string;
  type: string;
}): FakeMessage["data"] {
  const bytes = new Uint8Array(4 * 4 * 4);
  const { requestId, type } = request;
  if (type === "load") {
    return {
      requestId,
      status: "done",
      result: {
        bytes,
        width: 4,
        height: 4,
        sourceWidth: 4,
        sourceHeight: 4,
        ratio: 1,
        clamped: false,
      },
    };
  }
  if (type === "preview") {
    return {
      requestId,
      status: "done",
      result: { bytes, width: 4, height: 4 },
    };
  }
  if (type === "export") {
    return {
      requestId,
      status: "done",
      result: { bytes, width: 4, height: 4, clamped: false },
    };
  }
  if (type === "detect") {
    return { requestId, status: "done", result: { faces: nextDetectFaces } };
  }
  return { requestId, status: "done", result: null }; // release
}

class FakeImageData {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  constructor(data: Uint8ClampedArray, width: number, height?: number) {
    this.data = data;
    this.width = width;
    this.height = height ?? data.length / (4 * width);
  }
}

beforeAll(() => {
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  (globalThis as { ImageData?: unknown }).ImageData = FakeImageData;
  // happy-dom does not implement dialogs — `window.confirm` is undefined,
  // so `vi.spyOn(window, "confirm")` has nothing to wrap without this stub.
  if (typeof window.confirm !== "function") {
    (window as { confirm?: (message?: string) => boolean }).confirm = () =>
      true;
  }
});

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: Root | null = null;

beforeEach(() => {
  setLocale("en");
  createdWorkerUrls = [];
  nextDetectFaces = [];
  holdDetect = false;
  heldDetectDeliveries = [];
});

afterEach(() => {
  if (root && container) act(() => root?.unmount());
  container?.remove();
  container = null;
  root = null;
  vi.restoreAllMocks();
});

function mount(): HTMLElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(<ImageMosaicPlugin />);
  });
  return container;
}

function selectFile(panel: HTMLElement, file: File): void {
  const input = panel.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("未找到文件选择输入框");
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  act(() => void input.dispatchEvent(new Event("change", { bubbles: true })));
}

async function mountLoaded(): Promise<HTMLElement> {
  const panel = mount();
  const file = new File([new Uint8Array(10)], "test.png", {
    type: "image/png",
  });
  selectFile(panel, file);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return panel;
}

function findButton(panel: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(panel.querySelectorAll("button")).find(
    (btn) => btn.textContent === label,
  );
  if (!(button instanceof HTMLButtonElement))
    throw new Error(`未找到「${label}」按钮`);
  return button;
}

async function clickDetect(panel: HTMLElement): Promise<void> {
  await act(async () => {
    findButton(panel, "Detect faces").click();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function box(x: number): FaceBox {
  return { rect: { x, y: 0.1, width: 0.2, height: 0.2 }, score: 0.9 };
}

describe("ImageMosaicPlugin: 人脸识别懒加载（optional-model-download 的实现基础）", () => {
  it("加载图片、框选、导出——全程不点识别——绝不构造 face.worker", async () => {
    const panel = await mountLoaded();

    // 手动框选一个区域，跟人脸识别完全无关，用来确认「有正常操作」不会
    // 意外触发人脸 worker。
    const canvas = panel.querySelector(".mosaic-canvas");
    if (!(canvas instanceof HTMLElement)) throw new Error("画布未挂载");
    Object.defineProperty(canvas, "getBoundingClientRect", {
      value: () => ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 400,
        bottom: 400,
        width: 400,
        height: 400,
        toJSON: () => ({}),
      }),
      configurable: true,
    });
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    function pointer(
      target: Element,
      type: string,
      x: number,
      y: number,
    ): void {
      const event = new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
      });
      Object.defineProperties(event, {
        clientX: { value: x },
        clientY: { value: y },
      });
      act(() => void target.dispatchEvent(event));
    }
    pointer(canvas, "pointerdown", 50, 50);
    pointer(canvas, "pointermove", 150, 150);
    pointer(canvas, "pointerup", 150, 150);

    // 画完区域后让去抖预览也跑一轮（触发一次真实的 preview 往返），
    // 不点导出——导出按钮本身跟人脸识别无关，多一次真实网络无关的
    // worker 往返已经足以代表「正常使用」。
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });

    expect(createdWorkerUrls.some((url) => url.includes("face.worker"))).toBe(
      false,
    );
    // 像素 worker 该建的还是建了——这条断言排除了「根本没有 Worker 被创建」
    // 这种让上一条断言变得毫无意义的退化情况。带前导斜杠是必须的：不带的话
    // "worker.ts" 本身也是 "face.worker.ts" 的子串，这条断言会在两种 worker
    // 都被创建时也误报「像素 worker 单独被创建」（复审第二轮指出的歧义）。
    expect(createdWorkerUrls.some((url) => url.includes("/worker.ts"))).toBe(
      true,
    );
  });

  it("点击「自动识别人脸」才第一次构造 face.worker", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const panel = await mountLoaded();

    expect(createdWorkerUrls.some((url) => url.includes("face.worker"))).toBe(
      false,
    );

    await clickDetect(panel);

    expect(createdWorkerUrls.some((url) => url.includes("face.worker"))).toBe(
      true,
    );
  });
});

describe("ImageMosaicPlugin: 首次点击确认", () => {
  it("首次点击弹出确认，文案说明一次性下载体积与离线承诺", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const panel = await mountLoaded();

    await clickDetect(panel);

    expect(confirmSpy).toHaveBeenCalledWith(FACE_DETECTION_CONFIRM_MESSAGE);
  });

  it("用户取消确认时不创建 worker、不发起识别", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(false);
    nextDetectFaces = [box(0.1)];
    const panel = await mountLoaded();

    await clickDetect(panel);

    expect(createdWorkerUrls.some((url) => url.includes("face.worker"))).toBe(
      false,
    );
    expect(panel.querySelectorAll(".mosaic-region-row")).toHaveLength(0);
  });

  it("同一会话内第二次点击不再重复弹确认", async () => {
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    const panel = await mountLoaded();

    await clickDetect(panel);
    await clickDetect(panel);

    expect(confirmSpy).toHaveBeenCalledTimes(1);
  });
});

describe("ImageMosaicPlugin: 识别结果是普通可编辑区域，整批算一步撤销", () => {
  beforeEach(() => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
  });

  it("识别出的每张脸都出现在区域列表里，可选中、可切换效果、可删除", async () => {
    nextDetectFaces = [box(0.1), box(0.5)];
    const panel = await mountLoaded();

    await clickDetect(panel);

    const rows = panel.querySelectorAll(".mosaic-region-row");
    expect(rows).toHaveLength(2);

    // 可选中：点击一行后带上 is-selected。
    act(() => (rows[0] as HTMLElement).click());
    expect(panel.querySelectorAll(".mosaic-region-row")[0].className).toContain(
      "is-selected",
    );

    // 可切换效果：这是普通 Region 才有的字段——只读覆盖层不会暴露一个可用的
    // <select>。
    const effectSelect = rows[0].querySelector<HTMLSelectElement>("select");
    expect(effectSelect).not.toBeNull();
    act(() => {
      if (!effectSelect) return;
      const nativeSetter = Object.getOwnPropertyDescriptor(
        HTMLSelectElement.prototype,
        "value",
      )?.set;
      nativeSetter?.call(effectSelect, "blur");
      effectSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    expect(
      panel.querySelectorAll(".mosaic-region-row")[0].querySelector("select")
        ?.value,
    ).toBe("blur");

    // 可删除：普通的删除按钮，删掉之后只剩一行。
    const deleteButton = panel
      .querySelectorAll(".mosaic-region-row")[1]
      .querySelector<HTMLButtonElement>("button.icon-button");
    if (!deleteButton) throw new Error("未找到删除按钮");
    act(() => deleteButton.click());
    expect(panel.querySelectorAll(".mosaic-region-row")).toHaveLength(1);
  });

  it("识别出的一整批人脸只算一步历史——一次撤销全部移除，恢复到识别前的状态", async () => {
    nextDetectFaces = [box(0.1), box(0.4), box(0.7)];
    const panel = await mountLoaded();

    expect(panel.querySelectorAll(".mosaic-region-row")).toHaveLength(0);

    await clickDetect(panel);
    expect(panel.querySelectorAll(".mosaic-region-row")).toHaveLength(3);

    act(() => findButton(panel, "Undo").click());

    // 一次撤销就回到识别前——不是三次。
    expect(panel.querySelectorAll(".mosaic-region-row")).toHaveLength(0);
    // 这一次撤销之后不该还能再撤销出「少了一张脸」的中间态。
    expect(findButton(panel, "Undo").disabled).toBe(true);
  });

  it("识别前已有手画区域时，撤销整批识别结果后手画区域原样保留", async () => {
    nextDetectFaces = [box(0.1), box(0.4)];
    const panel = await mountLoaded();

    // 先手画一个矩形（它自己是一步历史）。
    const canvas = panel.querySelector(".mosaic-canvas");
    if (!(canvas instanceof HTMLElement)) throw new Error("画布未挂载");
    Object.defineProperty(canvas, "getBoundingClientRect", {
      value: () => ({
        x: 0,
        y: 0,
        left: 0,
        top: 0,
        right: 400,
        bottom: 400,
        width: 400,
        height: 400,
        toJSON: () => ({}),
      }),
      configurable: true,
    });
    Element.prototype.setPointerCapture = vi.fn();
    Element.prototype.releasePointerCapture = vi.fn();
    function pointer(
      target: Element,
      type: string,
      x: number,
      y: number,
    ): void {
      const event = new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 1,
      });
      Object.defineProperties(event, {
        clientX: { value: x },
        clientY: { value: y },
      });
      act(() => void target.dispatchEvent(event));
    }
    pointer(canvas, "pointerdown", 10, 10);
    pointer(canvas, "pointermove", 40, 40);
    pointer(canvas, "pointerup", 40, 40);
    expect(panel.querySelectorAll(".mosaic-region-row")).toHaveLength(1);

    await clickDetect(panel);
    expect(panel.querySelectorAll(".mosaic-region-row")).toHaveLength(3);

    act(() => findButton(panel, "Undo").click());

    expect(panel.querySelectorAll(".mosaic-region-row")).toHaveLength(1);
  });
});

describe("ImageMosaicPlugin: 识别结果的换图时序守卫（复审第二轮 Important 1）", () => {
  it("识别 A 图进行中换成 B 图，A 图姗姗来迟的识别结果不会套到 B 图的区域列表上", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    nextDetectFaces = [box(0.1), box(0.5)]; // A 图「识别」出的两张脸

    const panel = await mountLoaded(); // 加载 A 图（test.png）
    holdNextDetect();
    await clickDetect(panel); // 发起 A 图的识别请求，卡住不回复

    // 换一张：卸载 RegionCanvas，重新挂出 ImageDropZone 的文件输入。
    act(() => findButton(panel, "Change image").click());
    expect(panel.textContent).toContain("Drop an image here");

    // 选一张新的图 B，走完它自己的 load 往返。
    const fileB = new File([new Uint8Array(10)], "b.png", {
      type: "image/png",
    });
    selectFile(panel, fileB);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(panel.querySelector(".mosaic-canvas")).not.toBeNull(); // B 图已经加载完成

    // 这时 A 图的识别结果才姗姗来迟。
    await act(async () => {
      releaseHeldDetect();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    // A 图的两张「脸」绝不能出现在 B 图的区域列表里——B 图从未被识别过。
    expect(panel.querySelectorAll(".mosaic-region-row")).toHaveLength(0);
    // 撤销按钮应该仍是禁用的：B 图什么历史都还没有，作废的识别结果不该
    // 悄悄留下一步可撤销的记录。
    expect(findButton(panel, "Undo").disabled).toBe(true);
  });
});

describe("ImageMosaicPlugin: 空结果文案", () => {
  it("没识别到人脸时提示可以手动框选，绝不声称照片里没有人脸", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    nextDetectFaces = [];
    const panel = await mountLoaded();

    await clickDetect(panel);

    expect(panel.textContent).toContain(NO_FACES_MESSAGE);
    expect(panel.textContent).not.toMatch(/no faces in/i);
    expect(panel.querySelectorAll(".mosaic-region-row")).toHaveLength(0);
  });

  it("空结果是信息提示（role=status），不是错误（role=alert）——模型没找到脸不该被当成程序故障", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    nextDetectFaces = [];
    const panel = await mountLoaded();

    await clickDetect(panel);

    const notice = panel.querySelector('[role="status"]');
    expect(notice?.textContent).toBe(NO_FACES_MESSAGE);
    // 不能同时/改用 role="alert" 渲染同一条文案——那是留给下载/推理真的
    // 失败时用的。
    const alerts = Array.from(panel.querySelectorAll('[role="alert"]'));
    expect(alerts.some((el) => el.textContent === NO_FACES_MESSAGE)).toBe(
      false,
    );
  });
});
