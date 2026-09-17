const MAX_FILE_BYTES = 100 * 1024 * 1024;

export function validateFile(file: File): string | null {
  if (file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
    return "仅支持 PDF 文件";
  }
  return file.size > MAX_FILE_BYTES ? "文件超过 100MB 上限" : null;
}

export function pdfBaseName(name: string): string {
  return name.replace(/\.pdf$/i, "");
}

export function buildOutputName(
  name: string,
  suffix: "页面" | "重排" | "已编辑" | "水印" | "页码",
): string {
  return `${pdfBaseName(name)}-${suffix}.pdf`;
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
