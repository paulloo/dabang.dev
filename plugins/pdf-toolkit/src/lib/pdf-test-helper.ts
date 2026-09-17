import { PDFDocument, degrees } from "pdf-lib";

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
