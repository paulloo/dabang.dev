import { defineMessages, getMessages } from "@repo/i18n";
import { localizeRenderError } from "@repo/watermark-core/controls";
import { decodePdfError, type PdfError, type PdfErrorCode } from "./errors";

type ErrorCatalog = {
  [K in PdfErrorCode]: (detail: Extract<PdfError, { code: K }>) => string;
};

export const errorMessages = defineMessages<ErrorCatalog>({
  en: {
    failed: () => "PDF processing failed. Please try again.",
    renderFailed: () => "Couldn't render the PDF. Please try again.",
    encrypted: () =>
      "This PDF is password-protected. Remove the password and try again.",
    invalid: () => "Couldn't read this PDF. The file may be damaged.",
    empty: () => "This PDF has no pages.",
    pageOutOfRange: ({ page, pageCount }) =>
      `Page ${page} is out of range (the document has ${pageCount} ${pageCount === 1 ? "page" : "pages"}).`,
    keepOnePage: () => "Keep at least one page.",
    reorderKeepOnePage: () => "Keep at least one page after reordering.",
    selectOnePage: () => "Select at least one page.",
    noCanvas: () =>
      "This browser doesn't support OffscreenCanvas, so watermarks can't be added.",
    logoUnreadable: () =>
      "Couldn't read the logo image. Try a different PNG or JPEG.",
    mergeNeedsTwo: () => "Add at least two readable PDFs to merge.",
    noActivePdf: () => "Choose a readable PDF first.",
    rangeRequired: () => "Enter a page range.",
    rangeUnrecognized: ({ raw }) => `Unrecognized page: ${raw}`,
    rangeStartsAtOne: () => "Page numbers start at 1.",
    rangeReversed: ({ start, end }) =>
      `In range ${start}-${end}, the start page is after the end page.`,
    rangeDuplicate: ({ page }) => `Page ${page} appears more than once.`,
    dpiRequired: () => "Enter a DPI.",
    dpiInteger: () => "DPI must be a whole number.",
    dpiRange: ({ min, max }) => `DPI must be between ${min} and ${max}.`,
    pageSizeUnreadable: () =>
      "Couldn't read the page size. The PDF may be damaged.",
    thumbnailEncode: () => "Couldn't encode the thumbnail.",
    imageEncodeFailed: () =>
      "Couldn't encode the image. Try a different output format.",
    imageFormatUnsupported: () =>
      "This browser can't export that format. Use PNG or JPEG instead.",
    templateMissingN: () => "The template must include {n}.",
    templateTooLong: ({ max }) =>
      `The template can't be longer than ${max} characters.`,
    startAtRange: ({ min, max }) =>
      `The starting number must be a whole number from ${min} to ${max}.`,
    fontSizeRange: ({ min, max }) =>
      `Font size must be between ${min} and ${max} pt.`,
    marginRange: ({ min, max }) =>
      `Margin must be between ${min} and ${max} pt.`,
    colorFormat: () => "Color must be in #rrggbb format.",
    watermarkTextRequired: () => "Enter watermark text.",
    watermarkLogoRequired: () => "Upload a logo image for the watermark first.",
    notPdf: () => "Only PDF files are supported",
    fileTooLarge: ({ maxMb }) => `File is larger than the ${maxMb}MB limit`,
  },
  zh: {
    failed: () => "PDF 处理失败，请重试。",
    renderFailed: () => "PDF 渲染失败，请重试。",
    encrypted: () => "该 PDF 已加密，请先解除密码保护后再试。",
    invalid: () => "无法解析该 PDF，文件可能已损坏。",
    empty: () => "该 PDF 不含任何页面。",
    pageOutOfRange: ({ page, pageCount }) =>
      `第 ${page} 页超出范围（共 ${pageCount} 页）`,
    keepOnePage: () => "至少要保留一页",
    reorderKeepOnePage: () => "重排后至少要保留一页",
    selectOnePage: () => "请至少选择一页",
    noCanvas: () => "当前浏览器不支持离屏画布，无法添加水印。",
    logoUnreadable: () => "无法读取 Logo 图片，请换一张 PNG 或 JPEG。",
    mergeNeedsTwo: () => "至少需要两份可用的 PDF 才能合并",
    noActivePdf: () => "请先选择一份可用的 PDF",
    rangeRequired: () => "请输入页码范围",
    rangeUnrecognized: ({ raw }) => `无法识别的页码：${raw}`,
    rangeStartsAtOne: () => "页码必须从 1 开始",
    rangeReversed: ({ start, end }) =>
      `范围 ${start}-${end} 的起始页大于结束页`,
    rangeDuplicate: ({ page }) => `页码 ${page} 重复出现`,
    dpiRequired: () => "请输入 DPI",
    dpiInteger: () => "DPI 必须是整数",
    dpiRange: ({ min, max }) => `DPI 需在 ${min} 到 ${max} 之间`,
    pageSizeUnreadable: () => "无法读取页面尺寸，该 PDF 可能已损坏。",
    thumbnailEncode: () => "缩略图编码失败",
    imageEncodeFailed: () => "图片编码失败，请换一种输出格式重试。",
    imageFormatUnsupported: () =>
      "当前浏览器不支持该输出格式，请改用 PNG 或 JPEG。",
    templateMissingN: () => "模板必须包含 {n}",
    templateTooLong: ({ max }) => `模板不能超过 ${max} 个字符`,
    startAtRange: ({ min, max }) => `起始编号必须是 ${min}–${max} 的整数`,
    fontSizeRange: ({ min, max }) => `字号必须在 ${min}–${max} pt 之间`,
    marginRange: ({ min, max }) => `边距必须在 ${min}–${max} pt 之间`,
    colorFormat: () => "颜色必须是 #rrggbb 格式",
    watermarkTextRequired: () => "请输入水印文字",
    watermarkLogoRequired: () => "请先上传水印 Logo 图片。",
    notPdf: () => "仅支持 PDF 文件",
    fileTooLarge: ({ maxMb }) => `文件超过 ${maxMb}MB 上限`,
  },
});

export type ErrorMessages = (typeof errorMessages)["en"];

function isKnownCode(
  code: string,
  messages: ErrorMessages,
): code is PdfErrorCode {
  return Object.hasOwn(messages, code);
}

export function formatPdfError(
  detail: PdfError,
  messages: ErrorMessages = getMessages(errorMessages),
): string {
  // The mapped catalog type guarantees the entry for `detail.code` accepts `detail`.
  const format = messages[detail.code] as (value: PdfError) => string;
  return format(detail);
}

/** Turns anything thrown (locally or across the worker boundary) into UI text. */
export function describeError(
  error: unknown,
  messages: ErrorMessages = getMessages(errorMessages),
): string {
  const decoded = decodePdfError(error);
  if (decoded && isKnownCode(decoded.code, messages)) {
    return formatPdfError(decoded as PdfError, messages);
  }
  // Watermark render errors cross the worker in English; translate known ones.
  if (!decoded && error instanceof Error && error.message) {
    return localizeRenderError(error.message);
  }
  return messages.failed({ code: "failed" });
}
