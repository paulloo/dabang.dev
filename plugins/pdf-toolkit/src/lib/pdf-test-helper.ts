import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  decodePDFRawStream,
  degrees,
  type PDFPage,
} from "pdf-lib";

export async function makePdf(widths: number[]): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  for (const width of widths) document.addPage([width, 100]);
  return document.save();
}

export async function widths(bytes: Uint8Array): Promise<number[]> {
  const document = await PDFDocument.load(bytes);
  return document.getPages().map((page) => page.getWidth());
}

/** rotations 的键为 1-indexed 页码。 */
export async function withRotation(
  bytes: Uint8Array,
  rotations: Record<number, number>,
): Promise<Uint8Array> {
  const document = await PDFDocument.load(bytes);
  for (const [page, angle] of Object.entries(rotations)) {
    document.getPage(Number(page) - 1).setRotation(degrees(angle));
  }
  return document.save();
}

export async function pageInfo(
  bytes: Uint8Array,
): Promise<{ width: number; height: number; rotation: number }[]> {
  const document = await PDFDocument.load(bytes);
  return document.getPages().map((page) => ({
    width: page.getWidth(),
    height: page.getHeight(),
    rotation: page.getRotation().angle,
  }));
}

/** 1×1 透明 PNG，作为注入栅格化函数的固定输出。 */
export const TINY_PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  ),
  (char) => char.charCodeAt(0),
);

export async function makeSizedPdf(
  sizes: readonly [number, number][],
): Promise<Uint8Array> {
  const document = await PDFDocument.create();
  for (const size of sizes) document.addPage([...size]);
  return document.save();
}

function xObjectRefs(page: PDFPage): string[] {
  const resources = page.node.Resources();
  const xObjects = resources?.lookupMaybe(PDFName.of("XObject"), PDFDict);
  return xObjects ? xObjects.values().map((ref) => ref.toString()) : [];
}

/** 每页引用的图像 XObject；跨页相同的引用说明图像被复用。 */
export async function pageXObjects(bytes: Uint8Array): Promise<string[][]> {
  const document = await PDFDocument.load(bytes);
  return document.getPages().map(xObjectRefs);
}

function contentText(document: PDFDocument, page: PDFPage): string {
  const contents = page.node.Contents();
  const streams =
    contents instanceof PDFArray
      ? contents.asArray().map((ref) => document.context.lookup(ref))
      : [contents];
  return streams
    .map((stream) =>
      stream instanceof PDFRawStream
        ? new TextDecoder("latin1").decode(decodePDFRawStream(stream).decode())
        : "",
    )
    .join("\n");
}

/** 每页内容流中用 `Tj` 绘制的文本（pdf-lib 以十六进制写入标准字体文本）。 */
export async function pageTexts(bytes: Uint8Array): Promise<string[][]> {
  const document = await PDFDocument.load(bytes);
  return document
    .getPages()
    .map((page) =>
      [...contentText(document, page).matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)].map(
        ([, hex]) =>
          String.fromCharCode(
            ...(hex.match(/../g) ?? []).map((pair) => parseInt(pair, 16)),
          ),
      ),
    );
}
