/**
 * @file 水印绘制核心。
 *
 * 全部函数都要求真实 `OffscreenCanvas`，happy-dom 下不可单测——本文件的行为
 * 只能在真实浏览器里验证（见 `specs/013-image-watermark/browser-verification.md`）。
 * 能抽成纯算术的部分（单元格尺寸、描边/阴影边距）已经拆到 `mark-cell.ts` 并
 * 测过；这里只负责把那些数字应用到 canvas 上。
 *
 * 不依赖 DOM / React：本模块最终会在 Web Worker 里被调用。
 */

import type { Size } from "@repo/image-core/geometry";
import { anchorPosition, freePosition, resolveSizePx } from "./layout";
import { logoCellSize, outlinePadding, textCellHeight } from "./mark-cell";
import { tileGrid } from "./tile";
import { drawTextMark, fontString } from "./text-layer";
import type {
  Placement,
  Source,
  WatermarkSettings,
} from "./watermark-settings";
import { RENDER_ERRORS } from "./render-errors";

/**
 * 缓存的 Logo 位图。
 *
 * 与 image-mosaic 不同，这里是「一份参数 × N 张图」：同一个 Logo 会被批量里的
 * 每一张图复用，值得只解码一次。缓存活在这个模块而不是 worker.ts 里，因为
 * `renderMarkCell`（进而 `drawWatermark`）需要直接读到它，又不想为了传一个
 * 可选参数改动 drawWatermark 的签名。
 */
let cachedLogo: ImageBitmap | null = null;

/** 设置或清除缓存的 Logo 位图；传 `null` 释放上一张，避免 ImageBitmap 泄漏。 */
export function setLogoBitmap(bitmap: ImageBitmap | null): void {
  cachedLogo?.close();
  cachedLogo = bitmap;
}

/** 当前是否已缓存 Logo，供 worker 在渲染前判断是否需要报错提示。 */
export function hasLogoBitmap(): boolean {
  return cachedLogo !== null;
}

function context2d(canvas: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error(RENDER_ERRORS.noCanvas);
  return ctx;
}

function renderLogoCell(
  source: Extract<Source, { kind: "logo" }>,
  canvasSize: Size,
): OffscreenCanvas {
  if (!cachedLogo) throw new Error(RENDER_ERRORS.noLogo);
  const size = logoCellSize(
    source.widthPct,
    canvasSize,
    cachedLogo.width / cachedLogo.height,
  );
  const cell = new OffscreenCanvas(size.width, size.height);
  context2d(cell).drawImage(cachedLogo, 0, 0, size.width, size.height);
  return cell;
}

function renderTextCell(
  source: Extract<Source, { kind: "text" }>,
  canvasSize: Size,
): OffscreenCanvas {
  const sizePx = resolveSizePx(source.sizePct, canvasSize);

  // 排版度量离不开一个已设好字体的真实 2D 上下文，先在一个占位画布上测量，
  // 再据此决定真正要绘制的单元格该多大。
  const probe = context2d(new OffscreenCanvas(1, 1));
  probe.font = fontString(sizePx, source.weight);
  probe.textBaseline = "top";
  const metrics = probe.measureText(source.text);

  const padding = outlinePadding(sizePx, source.outline);
  const textWidth = Math.max(1, Math.ceil(metrics.width));
  // 优先用真实字形度量，字号估算只做下限——理由见 textCellHeight 的文档注释。
  const textHeight = textCellHeight(
    sizePx,
    metrics.actualBoundingBoxAscent,
    metrics.actualBoundingBoxDescent,
  );

  const cell = new OffscreenCanvas(
    textWidth + padding * 2,
    textHeight + padding * 2,
  );
  const ctx = context2d(cell);
  // 平移出边距，让 drawTextMark 固定画在 (0,0) 的假设仍然成立，同时给描边/
  // 阴影的溢出部分留出空间。
  ctx.translate(padding, padding);
  drawTextMark(
    ctx,
    source.text,
    sizePx,
    source.weight,
    source.color,
    source.outline,
  );
  return cell;
}

/** 对文字用 `measureText` 求外接盒后绘制，对 Logo 用缓存的位图按比例缩放。 */
function renderMarkCell(
  settings: WatermarkSettings,
  canvasSize: Size,
): OffscreenCanvas {
  return settings.source.kind === "logo"
    ? renderLogoCell(settings.source, canvasSize)
    : renderTextCell(settings.source, canvasSize);
}

function drawTiled(
  ctx: OffscreenCanvasRenderingContext2D,
  cell: OffscreenCanvas,
  placement: Extract<Placement, { mode: "tile" }>,
  size: Size,
): void {
  const angle = (placement.angle * Math.PI) / 180;
  const grid = tileGrid(size, cell, placement.gapX, placement.gapY, angle);

  // 4000×3000 的图密集平铺会产生上千次文本排版。先把一个平铺单元连同其间距
  // 渲染成一张小图，再交给 createPattern 一次性填充，把上千次排版降成一次。
  const tile = new OffscreenCanvas(
    Math.ceil(grid.stepX),
    Math.ceil(grid.stepY),
  );
  const tileCtx = context2d(tile);
  tileCtx.drawImage(cell, 0, 0);
  if (placement.stagger) {
    // 错位排布：把单元再画一次到下半格的水平中点，视觉上不成规整的行列。
    tileCtx.drawImage(cell, grid.stepX / 2 - cell.width / 2, grid.stepY / 2);
  }

  const pattern = ctx.createPattern(tile, "repeat");
  if (!pattern) throw new Error(RENDER_ERRORS.tileFailed);

  ctx.save();
  ctx.translate(size.width / 2, size.height / 2);
  ctx.rotate(angle);
  ctx.fillStyle = pattern;
  // 按旋转坐标系里的外接范围填充，否则旋转后四角会露出来。
  ctx.fillRect(
    grid.originX,
    grid.originY,
    grid.cols * grid.stepX,
    grid.rows * grid.stepY,
  );
  ctx.restore();
}

/** 在 `canvas` 上就地叠加水印；`canvas` 上应已绘制好底图。 */
export function drawWatermark(
  canvas: OffscreenCanvas,
  settings: WatermarkSettings,
): void {
  const ctx = context2d(canvas);
  const size: Size = { width: canvas.width, height: canvas.height };
  ctx.globalAlpha = settings.opacity;

  const cell = renderMarkCell(settings, size);

  if (settings.placement.mode === "tile") {
    drawTiled(ctx, cell, settings.placement, size);
    return;
  }

  const position =
    settings.placement.mode === "anchor"
      ? anchorPosition(
          settings.placement.anchor,
          settings.placement.offsetX,
          settings.placement.offsetY,
          size,
          cell,
        )
      : freePosition(settings.placement.x, settings.placement.y, size, cell);

  ctx.save();
  ctx.translate(position.x + cell.width / 2, position.y + cell.height / 2);
  ctx.rotate((settings.rotation * Math.PI) / 180);
  ctx.drawImage(cell, -cell.width / 2, -cell.height / 2);
  ctx.restore();
}

/** 把解码得到的 `ImageData` 绘制到一张新的离屏画布上，作为叠加水印的底图。 */
export function canvasFromImageData(data: ImageData): OffscreenCanvas {
  const canvas = new OffscreenCanvas(data.width, data.height);
  context2d(canvas).putImageData(data, 0, 0);
  return canvas;
}
