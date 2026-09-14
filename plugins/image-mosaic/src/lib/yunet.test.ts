import { describe, expect, it } from "vitest";
import type { Pixels } from "@repo/image-core/pixels";
import { decodeFaces, decodeFacesToSource, iou, nms, toRgbTensor, type FaceBox } from "./yunet";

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
    // (0,0) 用三个互不相同的 R/G/B 值，让下面的通道顺序断言不可能靠巧合
    // 通过——如果 G 和 B 相等，交换它们俩的测试就是摆设。
    const source = makePixels(4, 2, (x, y) => [x === 0 && y === 0 ? 200 : 10, 100, 50, 255]);
    const result = toRgbTensor(source, 8);

    expect(result.scale).toBe(2);
    expect(result.width).toBe(8);
    expect(result.height).toBe(4);

    const channelSize = 8 * 8;
    // 顶部留白行（y=0，画布第 0 行）应为 0——letterbox 黑边。
    expect(result.data[0]).toBe(0);
    // 源图 (0,0) 映射到画布 (0, 2)（offsetY=2）。
    //
    // 通道顺序是 B, G, R（不是 R, G, B），且不除以 255——两条都由 real-run
    // 实测钉死，见文件头「像素值范围」与「通道顺序」两节：
    //   - 除以 255 会让 obj 分数系统性塌到 0（真人脸拿不到及格分）；
    //   - RGB 顺序在已知只有 4 张脸的彩色合影上，0.6 阈值下 4 个分数
    //     0.9186~0.9359，0.15 阈值下多冒出一个假阳性（第 5 个框，分数
    //     0.4264）；BGR 顺序同一张图分数普遍更高（0.9324~0.9442），且
    //     0.15 阈值下仍然干干净净只有 4 个框，没有假阳性。
    // 两个独立测量（Lena 单脸、四人合影的分数分布 + 低阈值假阳性）都指向
    // BGR，因此这里钉死 BGR，不是 RGB。
    const mappedIndex = 2 * 8 + 0;
    expect(result.data[mappedIndex]).toBe(50); // 通道 0 = B
    expect(result.data[channelSize + mappedIndex]).toBe(100); // 通道 1 = G
    expect(result.data[channelSize * 2 + mappedIndex]).toBe(200); // 通道 2 = R
  });

  it("竖图贴满高度，左右留黑边", () => {
    const source = makePixels(2, 4, () => [50, 50, 50, 255]);
    const result = toRgbTensor(source, 8);

    expect(result.scale).toBe(2);
    expect(result.width).toBe(4);
    expect(result.height).toBe(8);
  });

  it("scale 与内容尺寸是手算出的具体数值，不是任意值都能通过", () => {
    // 100x50 源图，target=320：scale = min(320/100, 320/50) = 3.2，
    // 内容 320x160，offsetX=0，offsetY=(320-160)/2=80。
    // 注意：这里只断言 toRgbTensor 直接返回的三个数字本身，不做「算出来再用
    // 同一个 scale 除回去」这种对任何 scale 值都成立的重言式往返——那种写法
    // 曾经在复审里被指出：即便 scale 被改错，往返算式依然能算出正确的 50，
    // 因为除数和乘数用的是同一个（错误的）值,真正需要盯住的是 scale 本身
    // 的具体数值有没有错。真正的「往返能还原源图坐标」由 decodeFacesToSource
    // 的手算测试覆盖，那里的期望值是独立算出来的常量，不依赖被测函数的输出。
    const source = makePixels(100, 50, () => [1, 2, 3, 255]);
    const result = toRgbTensor(source, 320);

    expect(result.scale).toBeCloseTo(3.2, 6);
    expect(result.width).toBe(320);
    expect(result.height).toBe(160);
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

  it("分数按 OpenCV 的约定钳制到 [0,1]——不只是下限，上限也要钳", () => {
    // cls/obj 都给 1.5（> 1，比如某些导出图里出现的未经 sigmoid 的原始值）。
    // 不钳上限的话，sqrt(1.5*1.5)=1.5——一个「置信度」超过 1 的荒谬分数。
    // 钳到 [0,1] 后应该是 sqrt(1*1)=1。
    const outputs = fakeOutputs();
    outputs.cls_8[6] = 1.5;
    outputs.obj_8[6] = 1.5;

    const boxes = decodeFaces(outputs, 32, 0.5);
    expect(boxes).toHaveLength(1);
    expect(boxes[0].score).toBe(1);
  });
});

describe("decodeFacesToSource", () => {
  // 128x72 源图（16:9，非正方形，与真实模型 640 输入一样有非平凡的竖直留白），
  // target=64：scale = min(64/128, 64/72) = min(0.5, 0.888...) = 0.5，
  // 内容 64x36（宽贴满、高留白），offsetX=0，offsetY=(64-36)/2=14。
  const letterbox = { scale: 0.5, width: 64, height: 36, target: 64 };

  // stride 8，featSize=8（64/8），信号放在 row=3,col=2 → index=3*8+2=26，
  // 刻意选中间格子而不是边缘，让方形张量坐标落在内容区域内部（不落进留白），
  // 更贴近真实检测框会出现的位置。
  function fakeOutputsAt64(): Record<string, Float32Array> {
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
    const index = 3 * 8 + 2;
    outputs.cls_8[index] = 0.81;
    outputs.obj_8[index] = 0.64;
    outputs.bbox_8[index * 4 + 2] = Math.log(2);
    outputs.bbox_8[index * 4 + 3] = Math.log(2);
    return outputs;
  }

  // 手算期望值，完全独立于被测代码：
  //
  // decodeFaces 内部（未经本函数换算前）会算出：
  //   cx=(2+0)*8=16, cy=(3+0)*8=24, w=h=exp(ln2)*8=16
  //   x1=16-8=8, y1=24-8=16
  //   模型归一化（÷target=64）：x=0.125, y=0.25, width=0.25, height=0.25
  //
  // 撤销 letterbox（offsetX=0, offsetY=14, scale=0.5, sourceWidth=64/0.5=128,
  // sourceHeight=36/0.5=72）：
  //   squareX=0.125*64=8   → (8-0)/0.5/128   = 16/128   = 0.125       （水平无留白，不变）
  //   squareY=0.25*64=16   → (16-14)/0.5/72  = 4/72     ≈ 0.0555556   （竖直有留白，明显变了）
  //   squareW=0.25*64=16   → 16/0.5/128      = 32/128   = 0.25         （宽度无留白，不变）
  //   squareH=0.25*64=16   → 16/0.5/72       = 32/72    ≈ 0.4444444   （高度被留白拉伸，明显变了）
  const expectedSourceRect = {
    x: 0.125,
    y: 4 / 72,
    width: 0.25,
    height: 32 / 72,
  };
  const expectedScore = 0.72;

  it("输出坐标是源图归一化坐标，不是方形张量坐标——垂直方向因留白而与模型坐标明显不同", () => {
    const boxes = decodeFacesToSource(fakeOutputsAt64(), letterbox, 0.5);
    expect(boxes).toHaveLength(1);
    expect(boxes[0].rect.x).toBeCloseTo(expectedSourceRect.x, 6);
    expect(boxes[0].rect.y).toBeCloseTo(expectedSourceRect.y, 6);
    expect(boxes[0].rect.width).toBeCloseTo(expectedSourceRect.width, 6);
    expect(boxes[0].rect.height).toBeCloseTo(expectedSourceRect.height, 6);
    expect(boxes[0].score).toBeCloseTo(expectedScore, 6);

    // 对照组：同一份假输出直接喂给 decodeFaces（不做源图换算）应该得到不同的
    // y/height——证明上面的期望值确实依赖了换算，不是凑巧和模型坐标相等。
    const modelSpaceBoxes = decodeFaces(fakeOutputsAt64(), letterbox.target, 0.5);
    expect(modelSpaceBoxes[0].rect.y).toBeCloseTo(0.25, 6);
    expect(modelSpaceBoxes[0].rect.y).not.toBeCloseTo(expectedSourceRect.y, 2);
  });
});
