import {
  rectMask,
  strokeMask,
  toPixelRect,
  type CoverageMask,
  type Size,
} from "@repo/image-core/geometry";
import type { Shape } from "./regions";

/**
 * 把任意形状归约成「包围盒 + 覆盖度」。
 *
 * 有了这一层，矩形与笔刷就不必走两条像素路径：合成函数只需要在包围盒内算效果、
 * 按覆盖度混合，三种效果各自只写一遍。
 *
 * 注意：`shape.radius` 传进来时已经是**目标画布**的像素单位——预览路径上由
 * `regionsForProxy` 缩放过了。这里不再做任何缩放。
 */
export function shapeToMask(shape: Shape, size: Size): CoverageMask {
  if (shape.kind === "rect") {
    return rectMask(toPixelRect(shape.rect, size));
  }
  return strokeMask(shape.points, shape.radius, size);
}
