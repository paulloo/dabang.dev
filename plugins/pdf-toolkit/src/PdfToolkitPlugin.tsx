import { useRef, useState } from "react";
import { zipSync } from "fflate";
import { usePluginWorker } from "@repo/plugin-sdk";
import {
  formatPageRange,
  parsePageRange,
  toReorderSequence,
  toSplitSelection,
  type PageRangeParse,
} from "./lib/page-range";
import {
  buildPageImageName,
  buildZipEntries,
  buildZipName,
} from "./lib/image-output";
import {
  buildOutputName,
  pdfBaseName,
  uniqueName,
  validateFile,
} from "./lib/pdf-batch";
import {
  DEFAULT_DPI,
  DEFAULT_QUALITY,
  DPI_PRESETS,
  IMAGE_FORMATS,
  validateDpi,
  type ImageFormat,
} from "./lib/render-options";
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

type Mode = "merge" | "split" | "reorder" | "image";
type Progress = { done: number; total: number };
type ParsedRange = Extract<PageRangeParse, { ok: true }>;

const MODE_LABELS: Record<Mode, string> = {
  merge: "合并",
  split: "拆分 / 提取",
  reorder: "重排 / 删除",
  image: "转图片",
};

const EXPORT_LABELS: Record<Mode, string> = {
  merge: "导出合并结果",
  split: "导出所选页面",
  reorder: "导出重排结果",
  image: "导出图片",
};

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
  const [format, setFormat] = useState<ImageFormat>("png");
  const [dpiInput, setDpiInput] = useState(String(DEFAULT_DPI));
  const [quality, setQuality] = useState(DEFAULT_QUALITY);
  const [transparent, setTransparent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [opError, setOpError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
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
  const formatSpec = IMAGE_FORMATS[format];
  const dpiParse = validateDpi(dpiInput);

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

  /**
   * 单文件模式共用的前置校验。连 range 一起返回，调用方才能拿到已收窄的类型，
   * 不必对 `parsed` 做非空断言。
   */
  function requireTarget(): { target: PdfItem; range: ParsedRange } {
    if (!active) throw new Error("请先选择一份可用的 PDF");
    if (!parsed?.ok) throw new Error(rangeError ?? "请输入页码范围");
    return { target: active, range: parsed };
  }

  async function exportMerge(): Promise<void> {
    const ready = items.filter((item) => item.status === "ready");
    if (ready.length < 2) throw new Error("至少需要两份可用的 PDF 才能合并");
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
  }

  async function exportReorder(): Promise<void> {
    const { target, range } = requireTarget();
    const sequence = toReorderSequence(range);
    if (!sequence.ok) throw new Error(sequence.error);
    if (!sequence.order.length) throw new Error("重排后至少要保留一页");
    const fileBytes = await target.file.arrayBuffer();
    const result = await run<ReorderPayload, ReorderResult>(
      "reorder",
      { fileBytes, order: sequence.order },
      undefined,
      [fileBytes],
    );
    download(
      result.bytes,
      buildOutputName(target.file.name, "重排"),
      "application/pdf",
    );
  }

  async function exportSplit(): Promise<void> {
    const { target, range } = requireTarget();
    const split = toSplitSelection(range);
    const groups = grouping === "single" ? [split.merged] : split.groups;
    const fileBytes = await target.file.arrayBuffer();
    const result = await run<SplitPayload, SplitResult>(
      "split",
      { fileBytes, groups, grouping },
      undefined,
      [fileBytes],
    );
    if (grouping === "single") {
      download(
        result.outputs[0].bytes,
        buildOutputName(target.file.name, "页面"),
        "application/pdf",
      );
      return;
    }
    const used = new Set<string>();
    const entries: Record<string, Uint8Array> = {};
    for (const output of result.outputs) {
      const name = uniqueName(
        `${pdfBaseName(target.file.name)}-${output.label}.pdf`,
        used,
      );
      used.add(name);
      entries[name] = output.bytes;
    }
    download(
      zipSync(entries, { level: 0 }),
      `${pdfBaseName(target.file.name)}-拆分.zip`,
      "application/zip",
    );
  }

  async function exportImages(): Promise<void> {
    const { target, range } = requireTarget();
    if (!dpiParse.ok) throw new Error(dpiParse.error);
    const pages = toSplitSelection(range).merged;
    if (!pages.length) throw new Error("请至少选择一页");

    // pdfjs 约 1MB，只有真正导图片的用户才需要付这份加载成本。
    const { renderPdfPages } = await import("./lib/render-pages");
    const outputs = await renderPdfPages({
      fileBytes: await target.file.arrayBuffer(),
      pages,
      dpi: dpiParse.dpi,
      format,
      quality,
      transparent,
      onProgress: (done, total) => setProgress({ done, total }),
    });

    const clamped = outputs.filter((output) => output.clamped);
    if (clamped.length) {
      setNotice(
        `有 ${clamped.length} 页超出单页像素上限，已按比例降到 ${dpiParse.dpi} DPI 以下导出。`,
      );
    }

    const { extension, mime } = formatSpec;
    if (outputs.length === 1) {
      download(
        outputs[0].bytes,
        buildPageImageName(target.file.name, outputs[0].page, extension),
        mime,
      );
      return;
    }
    download(
      // 图片本身已压缩，再做 deflate 只是白烧 CPU。
      zipSync(buildZipEntries(target.file.name, outputs, extension), {
        level: 0,
      }),
      buildZipName(target.file.name),
      "application/zip",
    );
  }

  async function runExport(): Promise<void> {
    setOpError(null);
    setNotice(null);
    setProgress(null);
    setBusy(true);
    try {
      if (mode === "merge") await exportMerge();
      else if (mode === "reorder") await exportReorder();
      else if (mode === "image") await exportImages();
      else await exportSplit();
    } catch (error) {
      setOpError(message(error));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <div className="app-shell tool-page pdf-tool">
      <header className="pdf-hero">
        <p>LOCAL-FIRST DOCUMENT TOOL</p>
        <h1>PDF 合并、拆分、重排与转图片</h1>
        <span>所有文件只在浏览器本地处理，不上传、不联网。</span>
      </header>
      <main className="pdf-workspace">
        <nav className="pdf-tabs" aria-label="处理模式">
          {(["merge", "split", "reorder", "image"] as const).map((value) => (
            <button
              key={value}
              className={mode === value ? "active" : ""}
              type="button"
              onClick={() => {
                setMode(value);
                setOpError(null);
                setNotice(null);
              }}
            >
              {MODE_LABELS[value]}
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
              {mode === "image"
                ? "导出为图片会丢失文字层，结果无法再检索或复制文本。"
                : "复制页面时，书签、大纲等文档级结构可能不会保留。"}
            </p>
          </section>
        )}

        {mode === "image" && active && (
          <section className="pdf-image-options">
            <fieldset>
              <legend>输出格式</legend>
              {(Object.keys(IMAGE_FORMATS) as ImageFormat[]).map((value) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="image-format"
                    checked={format === value}
                    onChange={() => setFormat(value)}
                  />{" "}
                  {IMAGE_FORMATS[value].label}
                </label>
              ))}
            </fieldset>

            <fieldset>
              <legend>分辨率</legend>
              <div className="pdf-dpi-presets">
                {DPI_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={dpiInput === String(preset) ? "active" : ""}
                    onClick={() => setDpiInput(String(preset))}
                  >
                    {preset} DPI
                  </button>
                ))}
              </div>
              <label>
                自定义 DPI
                <input
                  value={dpiInput}
                  inputMode="numeric"
                  onChange={(event) => setDpiInput(event.target.value)}
                />
              </label>
              {!dpiParse.ok && (
                <p className="pdf-error" role="alert">
                  {dpiParse.error}
                </p>
              )}
            </fieldset>

            {formatSpec.supportsQuality && (
              <label className="pdf-quality">
                画质 {Math.round(quality * 100)}%
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={quality}
                  onChange={(event) => setQuality(Number(event.target.value))}
                />
              </label>
            )}

            {formatSpec.supportsAlpha ? (
              <label className="pdf-transparent">
                <input
                  type="checkbox"
                  checked={transparent}
                  onChange={(event) => setTransparent(event.target.checked)}
                />{" "}
                保留透明背景
              </label>
            ) : (
              <p className="pdf-note">JPEG 不支持透明通道，一律输出白底。</p>
            )}
          </section>
        )}

        <div className="pdf-actionbar">
          <button
            type="button"
            disabled={busy || (mode === "image" && !dpiParse.ok)}
            onClick={() => void runExport()}
          >
            {busy
              ? progress
                ? `正在渲染 ${progress.done} / ${progress.total} 页`
                : "处理中…"
              : EXPORT_LABELS[mode]}
          </button>
          {opError && (
            <p className="pdf-error" role="alert">
              {opError}
            </p>
          )}
          {notice && (
            <p className="pdf-note" role="status">
              {notice}
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
