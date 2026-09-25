import { getMessages } from "@repo/i18n";
import {
  fileNameMessages,
  type FileNameMessages,
  type OutputKind,
} from "../messages";
import type { PdfError } from "./errors";

const MAX_FILE_MB = 100;
const MAX_FILE_BYTES = MAX_FILE_MB * 1024 * 1024;

export function validateFile(file: File): PdfError | null {
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
    return { code: "notPdf" };
  }
  return file.size > MAX_FILE_BYTES
    ? { code: "fileTooLarge", maxMb: MAX_FILE_MB }
    : null;
}

export function pdfBaseName(name: string): string {
  return name.replace(/\.pdf$/i, "");
}

// Names are resolved at call time so downloads follow the current locale.
export function buildOutputName(
  name: string,
  kind: OutputKind,
  names: FileNameMessages = getMessages(fileNameMessages),
): string {
  return `${pdfBaseName(name)}-${names.outputs[kind]}.pdf`;
}

export function uniqueName(name: string, used: ReadonlySet<string>): string {
  if (!used.has(name)) return name;
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  let index = 2;
  while (used.has(`${base}-${index}${extension}`)) index += 1;
  return `${base}-${index}${extension}`;
}
