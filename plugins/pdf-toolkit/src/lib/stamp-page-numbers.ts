import {
  StandardFonts,
  degrees,
  rgb,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import { pdfError } from "./errors";
import { normalizeQuarter } from "./page-edits";
import { assertPageSelection } from "./page-guard";
import {
  formatPageNumber,
  numberPages,
  parseHexColor,
  validatePageNumberOptions,
  type PageNumberOptions,
} from "./page-number-options";
import { pageNumberOrigin } from "./page-number-layout";
import { loadPdf } from "./pdf-load";
import { toPagePlacement, visibleSize, type Size } from "./visible-space";

/**
 * @file 页码（spec 015 决策 2、3）。
 *
 * Helvetica 能编码的文本直接画矢量（可选中、几乎不增加体积）；否则（如「第 {n} 页」）
 * 交给注入的栅格化函数逐页生成 PNG。编码能力以 pdf-lib 字体自身为准，不维护字符表。
 */

export type RasterizedText = {
  png: Uint8Array;
  /** 文本框尺寸，pt */
  width: number;
  height: number;
};

export type RasterizeText = (
  text: string,
  fontSize: number,
  color: string,
) => Promise<RasterizedText>;

function canEncode(font: PDFFont, text: string): boolean {
  try {
    font.encodeText(text);
    return true;
  } catch {
    return false;
  }
}

function placeBox(page: PDFPage, options: PageNumberOptions, box: Size) {
  const crop = page.getCropBox();
  const rotation = normalizeQuarter(page.getRotation().angle);
  const { u, v } = pageNumberOrigin(
    options.position,
    visibleSize(crop, rotation),
    box,
    options.margin,
  );
  return toPagePlacement(crop, rotation, u, v);
}

export async function stampPageNumbers(
  bytes: Uint8Array,
  pages: readonly number[],
  options: PageNumberOptions,
  rasterizeText: RasterizeText,
): Promise<Uint8Array> {
  const invalid = validatePageNumberOptions(options);
  if (invalid) throw pdfError(invalid);

  const document = await loadPdf(bytes);
  assertPageSelection(pages, document.getPageCount());

  const font = await document.embedFont(StandardFonts.Helvetica);
  const { r, g, b } = parseHexColor(options.color);
  const { entries, total } = numberPages(pages, options.startAt);

  for (const { page: pageNumber, number } of entries) {
    const page = document.getPage(pageNumber - 1);
    const text = formatPageNumber(options.template, number, total);

    if (canEncode(font, text)) {
      const box = {
        width: font.widthOfTextAtSize(text, options.fontSize),
        height: font.heightAtSize(options.fontSize, { descender: false }),
      };
      const placement = placeBox(page, options, box);
      page.drawText(text, {
        x: placement.x,
        y: placement.y,
        size: options.fontSize,
        font,
        color: rgb(r, g, b),
        rotate: degrees(placement.rotate),
      });
      continue;
    }

    const raster = await rasterizeText(text, options.fontSize, options.color);
    const image = await document.embedPng(raster.png);
    const placement = placeBox(page, options, raster);
    page.drawImage(image, {
      x: placement.x,
      y: placement.y,
      width: raster.width,
      height: raster.height,
      rotate: degrees(placement.rotate),
    });
  }
  return document.save();
}
