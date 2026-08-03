import { useRef, useState } from "react";
import { zipSync } from "fflate";
import { usePluginWorker } from "@repo/plugin-sdk";
import {
  formatPageRange,
  parsePageRange,
  toReorderSequence,
  toSplitSelection,
} from "./lib/page-range";
import {
  buildOutputName,
  pdfBaseName,
  uniqueName,
  validateFile,
} from "./lib/pdf-batch";
import type {
  MergePayload,
  MergeResult,
  ProbePayload,
  ProbeResult,
  ReorderPayload,
  ReorderResult,
  SplitGrouping,
  SplitPayload,
  SplitResult,
} from "./protocol";

type Mode = "merge" | "split" | "reorder";
type PdfItem = {
  id: string;
  file: File;
  pageCount: number | null;
  status: "probing" | "ready" | "error";
  error: string | null;
};

function message(error: unknown): string {
  return error instanceof Error ? error.message : "PDF 处理失败，请重试。";
}

function download(bytes: Uint8Array, name: string, type: string): void {
  const url = URL.createObjectURL(
    new Blob([bytes as Uint8Array<ArrayBuffer>], { type }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function PdfToolkitPlugin() {
  const [mode, setMode] = useState<Mode>("merge");
  const [items, setItems] = useState<PdfItem[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [rangeInput, setRangeInput] = useState("");
  const [grouping, setGrouping] = useState<SplitGrouping>("single");
  const [busy, setBusy] = useState(false);
  const [opError, setOpError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const { run } = usePluginWorker(
    () =>
      new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
  );

  const active =
    items.find((item) => item.id === activeId && item.status === "ready") ??
    items.find((item) => item.status === "ready") ??
    null;
  const parsed = active ? parsePageRange(rangeInput, active.pageCount!) : null;
  const selection = parsed?.ok
    ? mode === "reorder"
      ? toReorderSequence(parsed)
      : { ok: true as const, order: toSplitSelection(parsed).merged }
    : null;
  const selected = selection?.ok ? selection.order : [];
  const rangeError =
    parsed && !parsed.ok
      ? parsed.error
      : selection && !selection.ok
        ? selection.error
        : null;

  function patch(id: string, values: Partial<PdfItem>): void {
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, ...values } : item)),
    );
  }

  async function addFiles(files: FileList | File[] | null): Promise<void> {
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
    setOpError(rejected.length ? `已跳过：${rejected.join("、")}` : null);
    setItems((current) => [...current, ...accepted]);
    for (const item of accepted) {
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
        setRangeInput((value) => value || `1-${result.pageCount}`);
      } catch (error) {
        patch(item.id, { status: "error", error: message(error) });
      }
    }
  }

  function choose(item: PdfItem): void {
    if (item.status !== "ready") return;
    setActiveId(item.id);
    setRangeInput(`1-${item.pageCount}`);
    setOpError(null);
  }

  function move(index: number, offset: number): void {
    setItems((current) => {
      const next = [...current];
      const target = index + offset;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  function togglePage(page: number): void {
    if (!active || rangeError) {
      setRangeInput(String(page));
      return;
    }
    if (mode === "reorder") {
      setRangeInput(
        formatPageRange(
          selected.includes(page)
            ? selected.filter((n) => n !== page)
            : [...selected, page],
        ),
      );
    } else {
      setRangeInput(
        formatPageRange(
          selected.includes(page)
            ? selected.filter((n) => n !== page)
            : [...selected, page].sort((a, b) => a - b),
        ),
      );
    }
  }

  async function exportPdf(): Promise<void> {
    setOpError(null);
    setBusy(true);
    try {
      if (mode === "merge") {
        const ready = items.filter((item) => item.status === "ready");
        if (ready.length < 2)
          throw new Error("至少需要两份可用的 PDF 才能合并");
        const files = await Promise.all(
          ready.map((item) => item.file.arrayBuffer()),
        );
        const result = await run<MergePayload, MergeResult>(
          "merge",
          { files },
          undefined,
          files,
        );
        download(result.bytes, "合并结果.pdf", "application/pdf");
        return;
      }
      if (!active) throw new Error("请先选择一份可用的 PDF");
      if (!parsed?.ok) throw new Error(rangeError ?? "请输入页码范围");
      const fileBytes = await active.file.arrayBuffer();
      if (mode === "reorder") {
        const sequence = toReorderSequence(parsed);
        if (!sequence.ok) throw new Error(sequence.error);
        if (!sequence.order.length) throw new Error("重排后至少要保留一页");
        const result = await run<ReorderPayload, ReorderResult>(
          "reorder",
          { fileBytes, order: sequence.order },
          undefined,
          [fileBytes],
        );
        download(
          result.bytes,
          buildOutputName(active.file.name, "重排"),
          "application/pdf",
        );
        return;
      }
      const split = toSplitSelection(parsed);
      const groups = grouping === "single" ? [split.merged] : split.groups;
      const result = await run<SplitPayload, SplitResult>(
        "split",
        { fileBytes, groups, grouping },
        undefined,
        [fileBytes],
      );
      if (grouping === "single") {
        download(
          result.outputs[0].bytes,
          buildOutputName(active.file.name, "页面"),
          "application/pdf",
        );
      } else {
        const used = new Set<string>();
        const entries: Record<string, Uint8Array> = {};
        for (const output of result.outputs) {
          const name = uniqueName(
            `${pdfBaseName(active.file.name)}-${output.label}.pdf`,
            used,
          );
          used.add(name);
          entries[name] = output.bytes;
        }
        download(
          zipSync(entries, { level: 0 }),
          `${pdfBaseName(active.file.name)}-拆分.zip`,
          "application/zip",
        );
      }
    } catch (error) {
      setOpError(message(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app-shell tool-page pdf-tool">
      <header className="pdf-hero">
        <p>LOCAL-FIRST DOCUMENT TOOL</p>
        <h1>PDF 合并、拆分与重排</h1>
        <span>所有文件只在浏览器本地处理，不上传、不联网。</span>
      </header>
      <main className="pdf-workspace">
        <nav className="pdf-tabs" aria-label="处理模式">
          {(["merge", "split", "reorder"] as const).map((value) => (
            <button
              key={value}
              className={mode === value ? "active" : ""}
              type="button"
              onClick={() => {
                setMode(value);
                setOpError(null);
              }}
            >
              {
                { merge: "合并", split: "拆分 / 提取", reorder: "重排 / 删除" }[
                  value
                ]
              }
            </button>
          ))}
        </nav>

        <button
          className="pdf-dropzone"
          type="button"
          onClick={() => inputRef.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            void addFiles(event.dataTransfer.files);
          }}
        >
          <b>拖入或选择 PDF</b>
          <span>支持多选，单份最大 100MB</span>
        </button>
        <input
          ref={inputRef}
          hidden
          type="file"
          accept="application/pdf,.pdf"
          multiple
          onChange={(event) => {
            void addFiles(event.target.files);
            event.target.value = "";
          }}
        />

        {items.length > 0 && (
          <ul className="pdf-list">
            {items.map((item, index) => (
              <li
                key={item.id}
                className={
                  item.status === "error"
                    ? "error"
                    : active?.id === item.id
                      ? "selected"
                      : ""
                }
              >
                {mode !== "merge" && (
                  <input
                    type="radio"
                    aria-label={`选择 ${item.file.name}`}
                    checked={active?.id === item.id}
                    disabled={item.status !== "ready"}
                    onChange={() => choose(item)}
                  />
                )}
                <div>
                  <b>{item.file.name}</b>
                  <span>
                    {item.status === "probing"
                      ? "读取中…"
                      : item.status === "error"
                        ? item.error
                        : `${item.pageCount} 页 · ${(item.file.size / 1024 / 1024).toFixed(1)} MB`}
                  </span>
                </div>
                {mode === "merge" && (
                  <>
                    <button
                      type="button"
                      aria-label="上移"
                      disabled={index === 0}
                      onClick={() => move(index, -1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label="下移"
                      disabled={index === items.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      ↓
                    </button>
                  </>
                )}
                <button
                  type="button"
                  aria-label={`移除 ${item.file.name}`}
                  onClick={() =>
                    setItems((current) =>
                      current.filter(({ id }) => id !== item.id),
                    )
                  }
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}

        {mode !== "merge" && active && (
          <section className="pdf-selection">
            <label>
              页码范围
              <input
                value={rangeInput}
                onChange={(event) => setRangeInput(event.target.value)}
                placeholder="例如：1,5-12,30-"
              />
            </label>
            {mode === "split" && (
              <fieldset>
                <legend>导出方式</legend>
                <label>
                  <input
                    type="radio"
                    checked={grouping === "single"}
                    onChange={() => setGrouping("single")}
                  />{" "}
                  合并为一份
                </label>
                <label>
                  <input
                    type="radio"
                    checked={grouping === "per-range"}
                    onChange={() => setGrouping("per-range")}
                  />{" "}
                  每个范围一份
                </label>
              </fieldset>
            )}
            {rangeError && (
              <p className="pdf-error" role="alert">
                {rangeError}
              </p>
            )}
            <div className="page-grid" aria-label="页码选择">
              {Array.from(
                { length: active.pageCount! },
                (_, index) => index + 1,
              ).map((page) => {
                const position = selected.indexOf(page);
                return (
                  <button
                    type="button"
                    key={page}
                    className={position >= 0 ? "active" : ""}
                    onClick={() => togglePage(page)}
                  >
                    {page}
                    {mode === "reorder" && position >= 0 && (
                      <small>{position + 1}</small>
                    )}
                  </button>
                );
              })}
            </div>
            <p className="pdf-note">
              复制页面时，书签、大纲等文档级结构可能不会保留。
            </p>
          </section>
        )}

        <div className="pdf-actionbar">
          <button
            type="button"
            disabled={busy}
            onClick={() => void exportPdf()}
          >
            {busy
              ? "处理中…"
              : mode === "merge"
                ? "导出合并结果"
                : mode === "split"
                  ? "导出所选页面"
                  : "导出重排结果"}
          </button>
          {opError && (
            <p className="pdf-error" role="alert">
              {opError}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
