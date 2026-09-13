import { describe, expect, it } from "vitest";
import type { Pixels } from "@repo/image-core/pixels";
import { decodeFaces, iou, nms, toRgbTensor, type FaceBox } from "./yunet";

const box = (x: number, y: number, size: number, score: number): FaceBox => ({
  rect: { x, y, width: size, height: size },
  score,
});

describe("iou", () => {
  it("完全重合为 1", () => {
    expect(iou(box(0, 0, 0.5, 1).rect, box(0, 0, 0.5, 1).rect)).toBeCloseTo(1, 6);
  });

  it("完全不相交为 0", () => {
    expect(iou(box(0, 0, 0.2, 1).rect, box(0.5, 0.5, 0.2, 1).rect)).toBe(0);
  });

  it("一半重叠介于 0 与 1 之间", () => {
    const value = iou(box(0, 0, 0.4, 1).rect, box(0.2, 0, 0.4, 1).rect);
    expect(value).toBeGreaterThan(0);
    expect(value).toBeLessThan(1);
  });
});

describe("nms", () => {
  it("高度重叠的框只保留分数最高的那个", () => {
    const kept = nms([box(0, 0, 0.4, 0.7), box(0.01, 0.01, 0.4, 0.9)], 0.3);
    expect(kept).toHaveLength(1);
    expect(kept[0].score).toBe(0.9);
  });

  it("互不重叠的框全部保留", () => {
    expect(nms([box(0, 0, 0.2, 0.8), box(0.6, 0.6, 0.2, 0.8)], 0.3)).toHaveLength(2);
  });

  it("输出按分数从高到低", () => {
    const kept = nms([box(0, 0, 0.2, 0.5), box(0.6, 0.6, 0.2, 0.9)], 0.3);
    expect(kept[0].score).toBe(0.9);
  });

  it("空输入返回空数组", () => {
    expect(nms([], 0.3)).toEqual([]);
  });

  it("不改动输入数组", () => {
    const boxes = [box(0, 0, 0.4, 0.7), box(0.01, 0.01, 0.4, 0.9)];
    const boxesBefore = boxes.map((b) => ({ ...b }));
    nms(boxes, 0.3);
    expect(boxes).toEqual(boxesBefore);
  });
});

function makePixels(
  width: number,
  height: number,
  fill: (x: number, y: number) => [number, number, number, number],
): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = fill(x, y);
      const index = (y * width + x) * 4;
      data[index] = r;
      data[index + 1] = g;
      data[index + 2] = b;
      data[index + 3] = a;
    }
  }
  return { data: data as Uint8ClampedArray<ArrayBuffer>, width, height };
}

describe("toRgbTensor", () => {
  it("等比缩放并居中填充：横图贴满宽度，上下留黑边", () => {
    // 4x2 源图，target=8：scale = min(8/4, 8/2) = 2，内容变成 8x4，
    // 高度方向留白 (8-4)/2 = 2 行在上、2 行在下。
    const source = makePixels(4, 2, (x, y) => [x === 0 && y === 0 ? 255 : 10, 0, 0, 255]);
    const result = toRgbTensor(source, 8);

    expect(result.scale).toBe(2);
    expect(result.width).toBe(8);
    expect(result.height).toBe(4);

    const channelSize = 8 * 8;
    // 顶部留白行（y=0，画布第 0 行）应为 0——letterbox 黑边。
    expect(result.data[0]).toBe(0);
    // 源图 (0,0) 映射到画布 (0, 2)（offsetY=2），R 通道应还原成 255/255=1。
    const mappedIndex = 2 * 8 + 0;
    expect(result.data[mappedIndex]).toBeCloseTo(1, 6);
    expect(result.data[channelSize + mappedIndex]).toBe(0);
  });

  it("竖图贴满高度，左右留黑边", () => {
    const source = makePixels(2, 4, () => [50, 50, 50, 255]);
    const result = toRgbTensor(source, 8);

    expect(result.scale).toBe(2);
    expect(result.width).toBe(4);
    expect(result.height).toBe(8);
  });

  it("scale 能把模型坐标换算回源图坐标", () => {
    // 100x50 源图，target=320：scale = min(320/100, 320/50) = 3.2，
    // 内容 320x160，offsetX=0，offsetY=(320-160)/2=80。
    const source = makePixels(100, 50, () => [1, 2, 3, 255]);
    const result = toRgbTensor(source, 320);

    expect(result.scale).toBeCloseTo(3.2, 6);
    expect(result.width).toBe(320);
    expect(result.height).toBe(160);

    // 源图中心点 (50, 25) 应映射到画布 (50*3.2, 25*3.2+80) = (160, 160)。
    const offsetX = (320 - result.width) / 2;
    const offsetY = (320 - result.height) / 2;
    const modelX = 50 * result.scale + offsetX;
    const modelY = 25 * result.scale + offsetY;

    // 逆向换算必须精确还原源图坐标——这是识别框最终落回原图的唯一依据。
    expect((modelX - offsetX) / result.scale).toBeCloseTo(50, 6);
    expect((modelY - offsetY) / result.scale).toBeCloseTo(25, 6);
  });
});

/**
 * 构造一份符合实测形状的假模型输出：inputSize=32（不是真实的 640，缩小只是为了让
 * 测试数据可控），三个 stride 的网格分别是 4x4 / 2x2 / 1x1（32/8, 32/16, 32/32），
 * 与 yunet.ts 顶部记录的真实形状比例完全一致。
 *
 * 只在 stride 8、网格 (row=1, col=2) 放一个真实信号，其余全部置零分数，
 * 用来同时验证：分数阈值过滤、bbox 解码公式、坐标按 inputSize 归一化。
 */
function fakeOutputs(): Record<string, Float32Array> {
  const outputs: Record<string, Float32Array> = {};

  for (const [stride, featSize] of [
    [8, 4],
    [16, 2],
    [32, 1],
  ] as const) {
    const cellCount = featSize * featSize;
    outputs[`cls_${stride}`] = new Float32Array(cellCount);
    outputs[`obj_${stride}`] = new Float32Array(cellCount);
    outputs[`bbox_${stride}`] = new Float32Array(cellCount * 4);
  }

  // stride 8, featSize 4, row=1, col=2 → index = 1*4+2 = 6。
  const index = 6;
  outputs.cls_8[index] = 0.81;
  outputs.obj_8[index] = 0.64;
  // dx=0, dy=0, dw=dh=ln(2) → w=h=exp(ln2)*8=16。
  outputs.bbox_8[index * 4 + 0] = 0;
  outputs.bbox_8[index * 4 + 1] = 0;
  outputs.bbox_8[index * 4 + 2] = Math.log(2);
  outputs.bbox_8[index * 4 + 3] = Math.log(2);

  return outputs;
}

describe("decodeFaces", () => {
  // 手算期望值（不依赖被测代码）：
  // cx = (2+0)*8 = 16, cy = (1+0)*8 = 8, w = h = exp(ln2)*8 = 16
  // x1 = 16-8 = 8, y1 = 8-8 = 0
  // 归一化（inputSize=32）：x=8/32=0.25, y=0/32=0, width=height=16/32=0.5
  // score = sqrt(0.81 * 0.64) = sqrt(0.5184) = 0.72
  const expectedRect = { x: 0.25, y: 0, width: 0.5, height: 0.5 };
  const expectedScore = 0.72;

  it("解码出的框坐标与分数与手算结果一致", () => {
    const boxes = decodeFaces(fakeOutputs(), 32, 0.5);
    expect(boxes).toHaveLength(1);
    expect(boxes[0].rect.x).toBeCloseTo(expectedRect.x, 6);
    expect(boxes[0].rect.y).toBeCloseTo(expectedRect.y, 6);
    expect(boxes[0].rect.width).toBeCloseTo(expectedRect.width, 6);
    expect(boxes[0].rect.height).toBeCloseTo(expectedRect.height, 6);
    expect(boxes[0].score).toBeCloseTo(expectedScore, 6);
  });

  it("低于阈值的候选被剔除", () => {
    // 手算分数是 0.72，阈值设成 0.8 应该把它过滤掉。
    const boxes = decodeFaces(fakeOutputs(), 32, 0.8);
    expect(boxes).toEqual([]);
  });

  it("坐标按传入的 inputSize 归一化，不是写死的某个常量", () => {
    // 换一个不同的 inputSize（64，仍满足 64/8/16/32 整除)，同一份格子索引在
    // stride 8 上对应的网格变成 8x8，(row=1,col=2) 的像素坐标不变
    // （cx/cy/w/h 只由 stride 决定），但归一化分母变了，期望值应跟着变。
    const outputs: Record<string, Float32Array> = {};
    for (const [stride, featSize] of [
      [8, 8],
      [16, 4],
      [32, 2],
    ] as const) {
      const cellCount = featSize * featSize;
      outputs[`cls_${stride}`] = new Float32Array(cellCount);
      outputs[`obj_${stride}`] = new Float32Array(cellCount);
      outputs[`bbox_${stride}`] = new Float32Array(cellCount * 4);
    }
    const featSize = 8;
    const index = 1 * featSize + 2;
    outputs.cls_8[index] = 0.81;
    outputs.obj_8[index] = 0.64;
    outputs.bbox_8[index * 4 + 2] = Math.log(2);
    outputs.bbox_8[index * 4 + 3] = Math.log(2);

    const boxes = decodeFaces(outputs, 64, 0.5);
    expect(boxes).toHaveLength(1);
    // 同样的像素坐标 x1=8,y1=0,w=h=16，但除以 64 而不是 32。
    expect(boxes[0].rect.x).toBeCloseTo(8 / 64, 6);
    expect(boxes[0].rect.width).toBeCloseTo(16 / 64, 6);
  });

  it("模型输出缺失时抛出可读错误，而不是静默返回空结果", () => {
    expect(() => decodeFaces({}, 32, 0.5)).toThrow();
  });
});
