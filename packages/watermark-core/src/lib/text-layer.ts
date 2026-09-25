/**
 * @file 文本水印图层参数。
 *
 * 字体度量（实际字形、行高）必须在真实 canvas 上做，无法单测；但**决定可读性的
 * 那些参数是纯函数**——字号取整、描边/阴影粗细、描边配色方向——可以也应当测。
 * 本模块只导出这些纯函数，把不可测的绘制动作压缩到一个薄薄的 `drawTextMark` 里。
 *
 * 不依赖 DOM / React：本模块最终会在 Web Worker 里被调用。
 */

import type { Outline } from "./watermark-settings";

/**
 * 系统字体栈，不内置字体文件。
 *
 * 一套中文字体是 3–8 MB 起且需要子集化，对水印这个用途不划算，也违背本插件
 * `network: false`、不下载任何资源的承诺。代价是同一份参数在不同操作系统上
 * 字形不完全一致，可接受。
 *
 * **Worker 内 OffscreenCanvas 的 CJK 渲染必须真机验证，在 Firefox、Safari 上
 * 是否能正确取到字形目前未知——这是假设，不是已验证的事实。** 见
 * `specs/013-image-watermark/browser-verification.md` 第一组。验证失败则改走
 * 主线程绘制 + ImageBitmap 转移的备案，改动范围限于本文件与 worker.ts 的边界。
 */
export const FONT_STACK =
  '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';

/** 拼出 canvas `ctx.font` 认得的值；字号取整——小数字号在部分浏览器上度量不稳。 */
export function fontString(sizePx: number, weight: number): string {
  return `${weight} ${Math.round(sizePx)}px ${FONT_STACK}`;
}

/** 描边宽度按字号等比；下限 1px，否则小字号上的描边等于没有。 */
export function strokeWidthFor(sizePx: number): number {
  return Math.max(1, sizePx * 0.06);
}

/** 阴影的偏移与模糊半径都按字号等比，保证大小字号下视觉比例一致。 */
export function shadowFor(sizePx: number): {
  offsetX: number;
  offsetY: number;
  blur: number;
} {
  return {
    offsetX: sizePx * 0.03,
    offsetY: sizePx * 0.03,
    blur: sizePx * 0.08,
  };
}

/**
 * 按亮度取反色描边：白字配黑边、黑字配白边，两种底色下都读得出来。
 * 无法解析的颜色（非 `#rrggbb`）退回黑色描边，而不是抛错中断整批处理。
 */
export function outlineColorFor(fillColor: string): string {
  const match = /^#([0-9a-f]{6})$/i.exec(fillColor.trim());
  if (!match) return "#000000";
  const value = Number.parseInt(match[1], 16);
  const luminance =
    0.299 * ((value >> 16) & 255) +
    0.587 * ((value >> 8) & 255) +
    0.114 * (value & 255);
  return luminance > 140 ? "#000000" : "#ffffff";
}

/**
 * 在 canvas 上绘制一行水印文字。
 *
 * `OffscreenCanvas` 的文字度量无法在 happy-dom 下单测，因此本函数的文字渲染
 * 效果不测试——所有能抽成纯函数的决策（字体字符串、描边宽度、阴影参数、描边
 * 配色）都已经在上面测过，这里只是把它们原样应用到 `ctx` 上，保持函数本身
 * 足够薄。但阴影状态的复位是可观察、需要测的行为，见 `text-layer.test.ts`。
 *
 * 每次调用先把阴影状态复位到 canvas 默认值，再按 `outline` 决定是否重新开启：
 * `ctx` 在 tile 模式或 worker 里会被复用于连续多次绘制，若不复位，一次
 * `"shadow"` 绘制留下的 `shadow*` 会原样带进下一次 `"stroke"` 或 `"none"`
 * 绘制——描边被意外弄虚，或者一次跟文字无关的 `drawImage` 也被蒙上阴影。
 */
export function drawTextMark(
  ctx: OffscreenCanvasRenderingContext2D,
  text: string,
  sizePx: number,
  weight: number,
  color: string,
  outline: Outline,
): void {
  ctx.shadowColor = "rgba(0, 0, 0, 0)";
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;

  ctx.font = fontString(sizePx, weight);
  ctx.textBaseline = "top";
  ctx.fillStyle = color;

  if (outline === "stroke") {
    ctx.strokeStyle = outlineColorFor(color);
    ctx.lineWidth = strokeWidthFor(sizePx);
    ctx.strokeText(text, 0, 0);
    ctx.fillText(text, 0, 0);
    return;
  }

  if (outline === "shadow") {
    const shadow = shadowFor(sizePx);
    ctx.shadowColor = outlineColorFor(color);
    ctx.shadowOffsetX = shadow.offsetX;
    ctx.shadowOffsetY = shadow.offsetY;
    ctx.shadowBlur = shadow.blur;
    ctx.fillText(text, 0, 0);
    return;
  }

  ctx.fillText(text, 0, 0);
}
