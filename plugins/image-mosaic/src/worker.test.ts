/**
 * @file 导出路径的强度换算。
 *
 * 只钉一件事：`handleExport` 拿到的解码尺寸可能小于原图——`decodeToImageData` 即使不传
 * `maxSide` 也会先过一遍像素预算——这时强度必须跟着缩，否则导出的马赛克比预览更粗，
 * 破坏 regions-proxy.ts 全篇依赖的「预览所见即导出所得」约定。
 *
 * 解码与编码都打桩：真正跑一次 30 megapixel 的 RGBA 合成只会让这条断言慢，不会让它更准。
 *
 * @vitest-environment happy-dom
 */
import { clampToPixelBudget } from "@repo/image-core/io";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Pixels } from "@repo/image-core/pixels";
import type { Region } from "./lib/regions";
import { createRegion } from "./lib/regions";
import type { ExportPayload, LoadPayload } from "./protocol";
import { PREVIEW_MAX_SIDE } from "./protocol";

/** 40 megapixel，稳稳超出 MAX_IMAGE_PIXELS = 30_000_000。 */
const SOURCE = { width: 8000, height: 5000 };

// 手算像素预算：bySide = 10000/8000 = 1.25，byArea = sqrt(30e6/40e6) = 0.86602540…，
// 取小者 0.86602540…；floor(8000 × 0.86602540…) = 6928，floor(5000 × …) = 4330。
const CLAMPED = { width: 6928, height: 4330 };

/** 8000×5000 按 PREVIEW_MAX_SIDE 下采样后的代理图尺寸，与本用例无关，只为让 load 成功。 */
const PROXY = { width: 1600, height: 1000 };

function fakePixels(width: number, height: number): Pixels {
  return {
    data: new Uint8ClampedArray(4) as Uint8ClampedArray<ArrayBuffer>,
    width,
    height,
  };
}

const decodeToImageData = vi.fn(
  async (_blob: Blob, options?: { maxSide?: number }) => {
    const fitted = options?.maxSide === undefined ? CLAMPED : PROXY;
    return {
      data: fakePixels(fitted.width, fitted.height),
      clamped: true,
      sourceWidth: SOURCE.width,
      sourceHeight: SOURCE.height,
    };
  },
);

vi.mock("@repo/image-core/io", async (importActual) => {
  const actual = await importActual<typeof import("@repo/image-core/io")>();
  return {
    ...actual,
    decodeToImageData: (blob: Blob, options?: { maxSide?: number }) =>
      decodeToImageData(blob, options),
    encodeImageDataToBytes: async () => new Uint8Array([0, 0, 0, 0]),
  };
});

/** 记录 handleExport 实际交给合成层的区域——这就是被断言的对象。 */
const appliedRegions: Region[][] = [];

vi.mock("./lib/composite", () => ({
  applyRegions: (source: Pixels, regions: readonly Region[]) => {
    appliedRegions.push([...regions]);
    return source;
  },
}));

// worker.ts 在 import 时就装上 self.onmessage，并在 handleExport 里 new ImageData——
// happy-dom 两者都不给，这里补一个只存尺寸的壳。
class FakeImageData {
  constructor(
    readonly data: Uint8ClampedArray,
    readonly width: number,
    readonly height: number,
  ) {}
}
(globalThis as { ImageData?: unknown }).ImageData = FakeImageData;

const posted: unknown[] = [];
self.postMessage = ((message: unknown) => void posted.push(message)) as typeof self.postMessage;

await import("./worker");

/** 直接驱动 worker 装好的 onmessage，并等它把回复 post 出来。 */
async function request(type: string, payload: unknown): Promise<Record<string, unknown>> {
  const before = posted.length;
  const handler = self.onmessage;
  if (!handler) throw new Error("worker 未安装 onmessage");
  await handler.call(self, { data: { requestId: type, type, payload } } as MessageEvent);
  const response = posted[before] as Record<string, unknown> | undefined;
  if (!response) throw new Error(`${type} 没有回复`);
  if (response.status === "error") throw new Error(String(response.message));
  return response;
}

beforeEach(() => {
  appliedRegions.length = 0;
  posted.length = 0;
});

describe("image-mosaic worker: 导出强度换算", () => {
  it("夹具尺寸与真实像素预算一致（否则下面的比例是空谈）", () => {
    expect(clampToPixelBudget(SOURCE.width, SOURCE.height)).toEqual({
      ...CLAMPED,
      clamped: true,
    });
  });

  it("解码本身被像素预算缩小时，导出强度按实际解码比例缩小", async () => {
    const blob = new Blob([new Uint8Array([1])]);
    await request("load", { file: blob, maxSide: PREVIEW_MAX_SIDE } satisfies LoadPayload);

    const region: Region = {
      ...createRegion({ kind: "rect", rect: { x: 0, y: 0, width: 1, height: 1 } }, "mosaic", "r1"),
      strength: 16,
    };
    await request("export", {
      regions: [region],
      format: "png",
      quality: 0.9,
    } satisfies ExportPayload);

    // 手算：exportRatio = 6928 / 8000 = 0.866；马赛克格子边长取整 → round(16 × 0.866)
    // = round(13.856) = 14。未换算的旧实现会原样传 16，比预览粗 15.5%。
    expect(appliedRegions).toHaveLength(1);
    expect(appliedRegions[0][0].strength).toBe(14);
  });

  it("解码未被缩小时区域原样透传（ratio === 1 是引用相等的快路径）", async () => {
    decodeToImageData.mockImplementationOnce(async () => ({
      data: fakePixels(PROXY.width, PROXY.height),
      clamped: false,
      sourceWidth: PROXY.width,
      sourceHeight: PROXY.height,
    }));
    const blob = new Blob([new Uint8Array([1])]);
    await request("load", { file: blob, maxSide: PREVIEW_MAX_SIDE } satisfies LoadPayload);

    decodeToImageData.mockImplementationOnce(async () => ({
      data: fakePixels(SOURCE.width, SOURCE.height),
      clamped: false,
      sourceWidth: SOURCE.width,
      sourceHeight: SOURCE.height,
    }));
    const region: Region = {
      ...createRegion({ kind: "rect", rect: { x: 0, y: 0, width: 1, height: 1 } }, "mosaic", "r1"),
      strength: 16,
    };
    await request("export", {
      regions: [region],
      format: "png",
      quality: 0.9,
    } satisfies ExportPayload);

    expect(appliedRegions[0][0].strength).toBe(16);
  });
});
