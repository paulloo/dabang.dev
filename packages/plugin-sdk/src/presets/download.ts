// packages/plugin-sdk/src/presets/download.ts
export function downloadText(text: string, fileName: string, type = "application/json"): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  // Revoke on the next task so the click has started the download.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
