import { getMessages } from "@repo/i18n";
import { fileNameMessages, type FileNameMessages } from "../messages";
import { pdfBaseName, uniqueName } from "./pdf-batch";

export function buildPageImageName(
  pdfName: string,
  page: number,
  extension: string,
  names: FileNameMessages = getMessages(fileNameMessages),
): string {
  return `${pdfBaseName(pdfName)}-${names.page(page)}.${extension}`;
}

export function buildZipName(
  pdfName: string,
  names: FileNameMessages = getMessages(fileNameMessages),
): string {
  return `${pdfBaseName(pdfName)}-${names.images}.zip`;
}

export function buildStitchedImageName(
  pdfName: string,
  extension: string,
  names: FileNameMessages = getMessages(fileNameMessages),
): string {
  return `${pdfBaseName(pdfName)}-${names.stitched}.${extension}`;
}

type PageBytes = { page: number; bytes: Uint8Array };

/**
 * zip 条目是普通对象，同名键会静默覆盖——那意味着用户少拿到一页却收不到任何提示，
 * 所以这里走 `uniqueName` 兜底而不是信任调用方给的页码不重复。
 */
export function buildZipEntries(
  pdfName: string,
  outputs: readonly PageBytes[],
  extension: string,
  names: FileNameMessages = getMessages(fileNameMessages),
): Record<string, Uint8Array> {
  const used = new Set<string>();
  const entries: Record<string, Uint8Array> = {};
  for (const output of outputs) {
    const name = uniqueName(
      buildPageImageName(pdfName, output.page, extension, names),
      used,
    );
    used.add(name);
    entries[name] = output.bytes;
  }
  return entries;
}
