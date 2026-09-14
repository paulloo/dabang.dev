/**
 * @file 批量导出的两个纯决策：选格式、起文件名。
 *
 * 两者都不该埋进组件里——「保持原格式」下每张图各自决定输出格式，是纯函数就该
 * 只用输入/输出验证，不必挂一个真实 canvas 或 worker 才能测。文件名同理：拼接
 * 后缀、换扩展名、去重，全是字符串运算。
 */
import {
  IMAGE_FORMATS,
  buildOutputName,
  uniqueName,
  type ImageFormat,
} from "@repo/image-core";

/** 输出格式下拉框里，「保持原格式」对应的选项值。 */
export const SOURCE_FORMAT = "source" as const;
export type ExportFormatChoice = typeof SOURCE_FORMAT | ImageFormat;

const MIME_TO_FORMAT: Readonly<Record<string, ImageFormat>> = {
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/webp": "webp",
};

/**
 * 「保持原格式」的核心决策。源 MIME 落在支持列表里就原样用；落不进去（比如
 * 未来放开更多输入格式）就退回 PNG——无损且支持透明，是唯一不会悄悄丢画质、
 * 也不会把透明底变黑的兜底选项。
 */
export function resolveSourceFormat(mime: string): ImageFormat {
  return MIME_TO_FORMAT[mime] ?? "png";
}

/** 把下拉框里的选项解析成这一张图实际要用的格式。 */
export function resolveExportFormat(
  choice: ExportFormatChoice,
  mime: string,
): ImageFormat {
  return choice === SOURCE_FORMAT ? resolveSourceFormat(mime) : choice;
}

const OUTPUT_SUFFIX = "-watermark";

/**
 * 单张图的导出文件名：原名去掉扩展名、加固定后缀、换成目标格式的扩展名，
 * 再对同批次内的重名去重。`sanitize` 打开——这个名字最终会落进 ZIP 条目，
 * 不能带用户原文件名里可能出现的空格、感叹号等在 ZIP 里不安全的字符。
 */
export function buildWatermarkOutputName(
  filename: string,
  format: ImageFormat,
  used: ReadonlySet<string>,
): string {
  const named = buildOutputName(filename, {
    suffix: OUTPUT_SUFFIX,
    extension: IMAGE_FORMATS[format].extension,
    sanitize: true,
  });
  return uniqueName(named, used);
}
