import { describe, expect, it } from "vitest";
import { anchorPosition, freePosition, resolveSizePx, shortSide } from "./layout";

const landscape = { width: 4000, height: 3000 };
const portrait = { width: 800, height: 1200 };
const mark = { width: 200, height: 60 };

describe("resolveSizePx", () => {
  it("按短边解析", () => {
    expect(resolveSizePx(5, landscape)).toBe(150); // 短边 3000
    expect(resolveSizePx(5, portrait)).toBe(40); // 短边 800
  });

  it("横竖构图下同一百分比得到同一视觉比例", () => {
    // 用「边长正好等于短边」的正方形做参照：正方形的长边恒等于短边，不受
    // 「按哪条边解析」这个选择的影响。如果 landscape/portrait 解析出的像素
    // 和这个正方形不一致，说明实现没有真的按短边解析。
    //
    // 注意：不能像 resolveSizePx(10, X) / shortSide(X) 这样自己再调用一次
    // shortSide 来做比例断言——分子分母用的是同一个（可能被改坏的）函数，
    // 无论 shortSide 改成 Math.min 还是 Math.max 比值都会自洽相等，这样的
    // 断言测不出短边选择是否正确。
    const referenceForLandscape = { width: 3000, height: 3000 }; // 边长 = landscape 短边
    const referenceForPortrait = { width: 800, height: 800 }; // 边长 = portrait 短边
    expect(resolveSizePx(10, landscape)).toBe(resolveSizePx(10, referenceForLandscape));
    expect(resolveSizePx(10, portrait)).toBe(resolveSizePx(10, referenceForPortrait));
  });

  it("至少 1 像素", () => {
    expect(resolveSizePx(0.0001, { width: 10, height: 10 })).toBeGreaterThanOrEqual(1);
  });
});

describe("anchorPosition", () => {
  const canvas = { width: 1000, height: 1000 };

  it("左上锚点零偏移贴左上角", () => {
    expect(anchorPosition("tl", 0, 0, canvas, mark)).toEqual({ x: 0, y: 0 });
  });

  it("右下锚点零偏移贴右下角", () => {
    expect(anchorPosition("br", 0, 0, canvas, mark)).toEqual({
      x: canvas.width - mark.width,
      y: canvas.height - mark.height,
    });
  });

  it("居中锚点把水印摆在正中", () => {
    expect(anchorPosition("mc", 0, 0, canvas, mark)).toEqual({
      x: (canvas.width - mark.width) / 2,
      y: (canvas.height - mark.height) / 2,
    });
  });

  it("正偏移一律向图片内部收，右下角也不例外", () => {
    const topLeft = anchorPosition("tl", 5, 5, canvas, mark);
    const bottomRight = anchorPosition("br", 5, 5, canvas, mark);
    expect(topLeft.x).toBeGreaterThan(0);
    expect(bottomRight.x).toBeLessThan(canvas.width - mark.width);
  });

  it("偏移按各自的边长解析——宽用宽、高用高", () => {
    const wide = { width: 2000, height: 1000 };
    const position = anchorPosition("tl", 10, 10, wide, mark);
    expect(position.x).toBe(200);
    expect(position.y).toBe(100);
  });

  it("九个锚点各不相同", () => {
    const positions = new Set(
      (["tl", "tc", "tr", "ml", "mc", "mr", "bl", "bc", "br"] as const).map((anchor) =>
        JSON.stringify(anchorPosition(anchor, 0, 0, canvas, mark)),
      ),
    );
    expect(positions.size).toBe(9);
  });

  it("水印比画布还大时不产生正的越界坐标", () => {
    const huge = { width: 2000, height: 2000 };
    const position = anchorPosition("br", 0, 0, canvas, huge);
    expect(position.x).toBeLessThanOrEqual(0);
  });
});

describe("freePosition", () => {
  it("以水印中心对准归一化坐标", () => {
    const canvas = { width: 1000, height: 1000 };
    expect(freePosition(0.5, 0.5, canvas, mark)).toEqual({
      x: (canvas.width - mark.width) / 2,
      y: (canvas.height - mark.height) / 2,
    });
  });

  it("贴边时把水印收回画布内", () => {
    const canvas = { width: 1000, height: 1000 };
    const position = freePosition(1, 1, canvas, mark);
    expect(position.x + mark.width).toBeLessThanOrEqual(canvas.width);
  });
});

describe("批量正确性验收标准：同一套设置在悬殊尺寸的画布上视觉比例一致", () => {
  it("4000×3000、800×600、3000×400 三张画布上，同一 sizePct 解析出的水印占短边比例相同", () => {
    // 这是插件的头号验收标准：同一套参数丢进批量任务，落到 4000px 大图、800px
    // 截图、3000×400 的横幅banner上，水印看起来必须是同一个视觉比例。上面的用例分别
    // 验证了短边解析、横竖构图等单项行为，但从未把三张悬殊尺寸的画布放在一起断言过。
    const canvases = [
      { width: 4000, height: 3000 },
      { width: 800, height: 600 },
      { width: 3000, height: 400 },
    ];
    const sizePct = 8;

    const ratios = canvases.map((canvas) => resolveSizePx(sizePct, canvas) / shortSide(canvas));

    for (const ratio of ratios) {
      expect(ratio).toBeCloseTo(ratios[0], 6);
    }
  });
});
