import { useState } from "react";
import { errorMessage } from "../download";
import type { RunWorker } from "../exports";
import { validateFile } from "../lib/pdf-batch";
import type { ProbePayload, ProbeResult } from "../protocol";

export type PdfItem = {
  id: string;
  file: File;
  pageCount: number | null;
  status: "probing" | "ready" | "error";
  error: string | null;
};

export type ReadyPdfItem = PdfItem & { status: "ready"; pageCount: number };

function isReady(item: PdfItem): item is ReadyPdfItem {
  return item.status === "ready" && item.pageCount !== null;
}

export function usePdfFiles(
  run: RunWorker,
  onReady: (pageCount: number) => void,
) {
  const [items, setItems] = useState<PdfItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);

  const active: ReadyPdfItem | null =
    items.find(
      (item): item is ReadyPdfItem => item.id === activeId && isReady(item),
    ) ??
    items.find(isReady) ??
    null;

  function patch(id: string, values: Partial<PdfItem>): void {
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, ...values } : item)),
    );
  }

  async function probe(item: PdfItem): Promise<void> {
    try {
      const fileBytes = await item.file.arrayBuffer();
      const result = await run<ProbePayload, ProbeResult>(
        "probe",
        { fileBytes },
        undefined,
        [fileBytes],
      );
      patch(item.id, { status: "ready", pageCount: result.pageCount });
      setActiveId((id) => id ?? item.id);
      onReady(result.pageCount);
    } catch (error) {
      patch(item.id, { status: "error", error: errorMessage(error) });
    }
  }

  /** 同步返回被跳过文件的提示（无则 null），探测在后台串行进行。 */
  function addFiles(files: FileList | readonly File[] | null): string | null {
    const incoming = files ? Array.from(files) : [];
    const rejected: string[] = [];
    const accepted: PdfItem[] = [];
    for (const file of incoming) {
      const error = validateFile(file);
      if (error) rejected.push(`${file.name}（${error}）`);
      else
        accepted.push({
          id: crypto.randomUUID(),
          file,
          pageCount: null,
          status: "probing",
          error: null,
        });
    }
    setItems((current) => [...current, ...accepted]);
    void (async () => {
      for (const item of accepted) await probe(item);
    })();
    return rejected.length ? `已跳过：${rejected.join("、")}` : null;
  }

  /** 选中一份就绪文件；返回是否真的发生了选择。 */
  function choose(item: PdfItem): item is ReadyPdfItem {
    if (!isReady(item)) return false;
    setActiveId(item.id);
    return true;
  }

  function move(index: number, offset: number): void {
    setItems((current) => {
      const target = index + offset;
      if (target < 0 || target >= current.length) return current;
      const next = [...current];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function remove(id: string): void {
    setItems((current) => current.filter((item) => item.id !== id));
  }

  return { items, active, addFiles, choose, move, remove };
}
