export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "PDF 处理失败，请重试。";
}

export function download(bytes: Uint8Array, name: string, type: string): void {
  const url = URL.createObjectURL(
    new Blob([bytes as Uint8Array<ArrayBuffer>], { type }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
