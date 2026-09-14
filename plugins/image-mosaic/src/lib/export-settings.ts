/**
 * @file 导出相关的纯决策：目前只有输出文件名的拼接。
 *
 * 格式/质量本身不需要额外包一层——`IMAGE_FORMATS[format].supportsQuality` 已经是
 * 现成的纯函数式查表，`resolveQuality` 也已经在 `encodeImageDataToBytes` 内部
 * 处理了质量夹紧，这里再包一层只是重复劳动。文件名拼接则是这个插件独有的决策
 * （后缀、扩展名），值得单独抽出来直接测试，不必挂一个真实文件对象。
 */
import { IMAGE_FORMATS, buildOutputName, type ImageFormat } from "@repo/image-core";

const OUTPUT_SUFFIX = "-mosaic";

/** 原名去掉扩展名、加固定后缀、换成目标格式的扩展名。单图工具，无需去重。 */
export function buildMosaicOutputName(filename: string, format: ImageFormat): string {
  return buildOutputName(filename, {
    suffix: OUTPUT_SUFFIX,
    extension: IMAGE_FORMATS[format].extension,
  });
}
