import { clipToCanvas, type NormPoint, type PixelRect, type Size } from "./rect";

/**
 * 逐像素覆盖度，`data.length === bbox.width * bbox.height`。
 *
 * 把形状统一归约成「包围盒 + 覆盖度」之后，矩形与笔刷就不必走两条像素路径：
 * 合成函数只需要在包围盒内算效果、按覆盖度混合。
 */
export type CoverageMask = { bbox: PixelRect; data: Uint8Array };

export function rectMask(bbox: PixelRect): CoverageMask {
  const data = new Uint8Array(bbox.width * bbox.height);
  data.fill(255);
  return { bbox, data };
}

/**
 * 点到线段的**距离**（不是距离平方）。单点笔画退化成点到点。
 *
 * 下游 `strokeMask` 把它线性地用在 `radius + 0.5 - distance` 里，换成平方会让覆盖
 * 判据变成 `d² < radius + 0.5`：radius = 10 时笔画带宽从 10.5px 缩到 3.24px，
 * 不报错、看着还像一条笔画，但遮盖面积只剩三成——隐私工具里最危险的那种静默退化。
 */
function distanceToSegment(
  px: number, py: number,
  ax: number, ay: number,
  bx: number, by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  if (lengthSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * 把描点序列光栅化成圆头笔画。
 *
 * 逐段只遍历该段自己的子包围盒，而不是整个笔画的包围盒——长笔画的整体包围盒可能是全图，
 * 逐段限制把复杂度从 O(全图 × 段数) 降到 O(笔画面积)。
 */
export function strokeMask(
  points: readonly NormPoint[],
  radiusPx: number,
  size: Size,
): CoverageMask {
  if (points.length === 0) {
    return { bbox: { x: 0, y: 0, width: 0, height: 0 }, data: new Uint8Array(0) };
  }

  const radius = Math.max(0.5, radiusPx);
  const pixels = points.map((point) => ({
    x: point.x * size.width,
    y: point.y * size.height,
  }));

  const xs = pixels.map((point) => point.x);
  const ys = pixels.map((point) => point.y);
  const bbox = clipToCanvas(
    {
      x: Math.floor(Math.min(...xs) - radius),
      y: Math.floor(Math.min(...ys) - radius),
      width: Math.ceil(Math.max(...xs) - Math.min(...xs) + radius * 2) + 1,
      height: Math.ceil(Math.max(...ys) - Math.min(...ys) + radius * 2) + 1,
    },
    size,
  );

  const data = new Uint8Array(bbox.width * bbox.height);
  const segments = pixels.length === 1 ? [[pixels[0], pixels[0]] as const] :
    pixels.slice(0, -1).map((point, index) => [point, pixels[index + 1]] as const);

  for (const [a, b] of segments) {
    const minX = Math.max(bbox.x, Math.floor(Math.min(a.x, b.x) - radius));
    const maxX = Math.min(bbox.x + bbox.width - 1, Math.ceil(Math.max(a.x, b.x) + radius));
    const minY = Math.max(bbox.y, Math.floor(Math.min(a.y, b.y) - radius));
    const maxY = Math.min(bbox.y + bbox.height - 1, Math.ceil(Math.max(a.y, b.y) + radius));

    for (let y = minY; y <= maxY; y += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const distance = distanceToSegment(x + 0.5, y + 0.5, a.x, a.y, b.x, b.y);
        // 半像素过渡带做抗锯齿：硬边在斜笔画上会明显锯齿。
        const coverage = Math.round(
          255 * Math.min(1, Math.max(0, radius + 0.5 - distance)),
        );
        if (coverage === 0) continue;
        const index = (y - bbox.y) * bbox.width + (x - bbox.x);
        // 取最大值而非累加：重叠的段不应当叠出超过满覆盖的值。
        if (coverage > data[index]) data[index] = coverage;
      }
    }
  }

  return { bbox, data };
}
