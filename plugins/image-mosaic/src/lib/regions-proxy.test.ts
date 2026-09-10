import { describe, expect, it } from "vitest";
import { createRegion, type Region } from "./regions";
import { regionsForProxy, scaleStrengthToProxy } from "./regions-proxy";

const rectShape = { kind: "rect" as const, rect: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 } };

describe("scaleStrengthToProxy", () => {
  it("ratio 为 1 时原样返回，不经过取整等会改变数值的运算", () => {
    // 用非整数强度：如果短路被删掉，mosaic 分支会对 16.7 取整成 17，
    // 从而暴露短路缺失——用整数 16 测不出这个问题，因为 round(16*1) 巧合等于 16。
    expect(scaleStrengthToProxy(16.7, 1, "mosaic")).toBe(16.7);
  });

  it("马赛克格子按 ratio 缩小并取整", () => {
    expect(scaleStrengthToProxy(16, 0.5, "mosaic")).toBe(8);
  });

  it("马赛克格子下限为 1px——否则重度缩放的预览会显示成完全没打码", () => {
    expect(scaleStrengthToProxy(3, 0.1, "mosaic")).toBe(1);
  });

  it("模糊 sigma 按 ratio 缩小，下限 0.3", () => {
    expect(scaleStrengthToProxy(20, 0.5, "blur")).toBeCloseTo(10, 6);
    expect(scaleStrengthToProxy(1, 0.05, "blur")).toBe(0.3);
  });

  it("纯色块与强度无关，原样返回", () => {
    expect(scaleStrengthToProxy(0, 0.25, "solid")).toBe(0);
  });
});

describe("regionsForProxy", () => {
  it("ratio 为 1 时返回原数组引用，省掉一次无谓的重建", () => {
    const regions = [createRegion(rectShape, "mosaic", "a")];
    expect(regionsForProxy(regions, 1)).toBe(regions);
  });

  it("归一化坐标不缩放——它本来就与分辨率无关", () => {
    const regions = [createRegion(rectShape, "mosaic", "a")];
    const scaled = regionsForProxy(regions, 0.5);
    expect(scaled[0].shape).toEqual(rectShape);
  });

  it("笔画半径也必须缩放，否则预览的笔画比导出粗一倍", () => {
    const stroke: Region = createRegion(
      { kind: "stroke", points: [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.8 }], radius: 20 },
      "mosaic",
      "s",
    );
    const scaled = regionsForProxy([stroke], 0.5);
    const shape = scaled[0].shape;
    expect(shape.kind).toBe("stroke");
    if (shape.kind === "stroke") expect(shape.radius).toBeCloseTo(10, 6);
  });

  it("不改动原数组", () => {
    const regions = [createRegion(rectShape, "mosaic", "a")];
    regionsForProxy(regions, 0.25);
    expect(regions[0].strength).toBe(16);
  });
});

describe("端到端一致性：代理图上的相对格子大小必须与全分辨率一致", () => {
  // 手算，不经过被测函数：一张 4000px 宽的原图，代理图按 0.4 缩放到 1600px 宽
  // （与 image-adjust 的 PREVIEW_MAX_SIDE=1600 场景吻合）。
  //
  // mosaic：全分辨率格子 40px，占图宽的 40/4000 = 0.01。
  //   缩放后应为 40 * 0.4 = 16px（整数，无需取整误差），占代理图宽 16/1600 = 0.01。
  //   两个比例都手算为 0.01 —— 相等，说明"同一张脸、同等大小的马赛克格子"这条验收标准成立。
  it("mosaic：格子边长占图宽的比例，代理图与全分辨率相同", () => {
    const fullWidth = 4000;
    const proxyWidth = 1600;
    const ratio = 0.4;
    const fullStrength = 40;

    const scaledStrength = scaleStrengthToProxy(fullStrength, ratio, "mosaic");

    expect(scaledStrength).toBe(16); // 手算值，不是重新调用被测函数得到的
    expect(fullStrength / fullWidth).toBeCloseTo(0.01, 10);
    expect(scaledStrength / proxyWidth).toBeCloseTo(0.01, 10);
  });

  // blur：全分辨率 sigma 25px，占图宽 25/4000 = 0.00625。
  //   缩放后应为 25 * 0.4 = 10px，占代理图宽 10/1600 = 0.00625。
  it("blur：sigma 占图宽的比例，代理图与全分辨率相同", () => {
    const fullWidth = 4000;
    const proxyWidth = 1600;
    const ratio = 0.4;
    const fullStrength = 25;

    const scaledStrength = scaleStrengthToProxy(fullStrength, ratio, "blur");

    expect(scaledStrength).toBe(10); // 手算值
    expect(fullStrength / fullWidth).toBeCloseTo(0.00625, 10);
    expect(scaledStrength / proxyWidth).toBeCloseTo(0.00625, 10);
  });
});
