/**
 * @file 平铺网格与旋转覆盖。
 *
 * 平铺水印在旋转坐标系里排布：如果只按画布原始宽高铺，旋转之后画布的四个角会
 * 露出来。四角留空在预览缩略图里几乎看不出来——缩略图分辨率低，边角的一小块
 * 空白被抗锯齿糊掉了；只有在导出的原图上才会暴露。因此这个模块靠测试保证，
 * 而不是靠肉眼看预览。
 *
 * 保持不依赖 DOM / React：本模块最终会在 Web Worker 里被调用。
 */

import type { Size } from "@repo/image-core/geometry";
import { shortSide } from "./layout";

export type TileGrid = {
  /** 旋转坐标系里的起点（相对画布中心） */
  originX: number;
  originY: number;
  stepX: number;
  stepY: number;
  cols: number;
  rows: number;
};

/**
 * 画布在旋转坐标系里的外接范围。
 *
 * 平铺在旋转后的坐标系里排布，如果只按画布原始宽高铺，旋转之后四个角会露出来。
 * 这一步是「四角不留空」的全部依据：w·|cos| + h·|sin| 是画布旋转后在该方向上
 * 投影的宽度。
 */
export function rotatedExtent(canvas: Size, angleRad: number): Size {
  const cos = Math.abs(Math.cos(angleRad));
  const sin = Math.abs(Math.sin(angleRad));
  return {
    width: canvas.width * cos + canvas.height * sin,
    height: canvas.width * sin + canvas.height * cos,
  };
}

/**
 * 计算平铺水印的网格参数。
 *
 * gap 百分比按画布短边解析（与 `resolveSizePx` 的约定一致），这样同一套
 * 间距参数在不同尺寸的图片上视觉比例一致。
 */
export function tileGrid(
  canvas: Size,
  cell: Size,
  gapXPct: number,
  gapYPct: number,
  angleRad: number,
): TileGrid {
  const gapUnit = shortSide(canvas) / 100;
  // 步长恒为正：为 0 会让绘制循环不终止。
  const stepX = Math.max(1, cell.width + Math.max(0, gapXPct) * gapUnit);
  const stepY = Math.max(1, cell.height + Math.max(0, gapYPct) * gapUnit);

  const extent = rotatedExtent(canvas, angleRad);
  // 多铺一圈：单元自身有尺寸，正好卡在边界上的那一个仍需绘制。
  const cols = Math.ceil(extent.width / stepX) + 2;
  const rows = Math.ceil(extent.height / stepY) + 2;

  return {
    // 以画布中心为原点向外对称铺开，旋转中心与铺开中心因此重合。
    originX: -(cols * stepX) / 2,
    originY: -(rows * stepY) / 2,
    stepX,
    stepY,
    cols,
    rows,
  };
}

/** 测试用断言：网格在旋转坐标系里是否覆盖画布的四个角。 */
export function gridCovers(
  grid: TileGrid,
  canvas: Size,
  angleRad: number,
): boolean {
  const cos = Math.cos(-angleRad);
  const sin = Math.sin(-angleRad);
  const corners = [
    [-canvas.width / 2, -canvas.height / 2],
    [canvas.width / 2, -canvas.height / 2],
    [-canvas.width / 2, canvas.height / 2],
    [canvas.width / 2, canvas.height / 2],
  ];

  return corners.every(([x, y]) => {
    const rx = x * cos - y * sin;
    const ry = x * sin + y * cos;
    return (
      rx >= grid.originX &&
      rx <= grid.originX + grid.cols * grid.stepX &&
      ry >= grid.originY &&
      ry <= grid.originY + grid.rows * grid.stepY
    );
  });
}
