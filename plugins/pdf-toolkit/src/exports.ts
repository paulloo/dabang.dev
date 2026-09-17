import { zipSync } from "fflate";
import type { usePluginWorker } from "@repo/plugin-sdk";
import { download } from "./download";
import {
  buildPageImageName,
  buildZipEntries,
  buildZipName,
} from "./lib/image-output";
import {
  toReorderSequence,
  toSplitSelection,
  type PageRangeParse,
} from "./lib/page-range";
import { toOrganizeOps, type EditState } from "./lib/page-edits";
import { buildOutputName, pdfBaseName, uniqueName } from "./lib/pdf-batch";
import { IMAGE_FORMATS, type ImageFormat } from "./lib/render-options";
import type {
  MergePayload,
  MergeResult,
  OrganizePayload,
  OrganizeResult,
  ReorderPayload,
  ReorderResult,
  SplitGrouping,
  SplitPayload,
  SplitResult,
} from "./protocol";

export type RunWorker = ReturnType<typeof usePluginWorker>["run"];
export type ParsedRange = Extract<PageRangeParse, { ok: true }>;

export async function exportMerge(
  run: RunWorker,
  files: readonly File[],
): Promise<void> {
  if (files.length < 2) throw new Error("至少需要两份可用的 PDF 才能合并");
  const buffers = await Promise.all(files.map((file) => file.arrayBuffer()));
  const result = await run<MergePayload, MergeResult>(
    "merge",
    { files: buffers },
    undefined,
    buffers,
  );
  download(result.bytes, "合并结果.pdf", "application/pdf");
}

export async function exportReorder(
  run: RunWorker,
  file: File,
  range: ParsedRange,
): Promise<void> {
  const sequence = toReorderSequence(range);
  if (!sequence.ok) throw new Error(sequence.error);
  if (!sequence.order.length) throw new Error("重排后至少要保留一页");
  const fileBytes = await file.arrayBuffer();
  const result = await run<ReorderPayload, ReorderResult>(
    "reorder",
    { fileBytes, order: sequence.order },
    undefined,
    [fileBytes],
  );
  download(result.bytes, buildOutputName(file.name, "重排"), "application/pdf");
}

export async function exportSplit(
  run: RunWorker,
  file: File,
  range: ParsedRange,
  grouping: SplitGrouping,
): Promise<void> {
  const split = toSplitSelection(range);
  const groups = grouping === "single" ? [split.merged] : split.groups;
  const fileBytes = await file.arrayBuffer();
  const result = await run<SplitPayload, SplitResult>(
    "split",
    { fileBytes, groups, grouping },
    undefined,
    [fileBytes],
  );
  if (grouping === "single") {
    download(
      result.outputs[0].bytes,
      buildOutputName(file.name, "页面"),
      "application/pdf",
    );
    return;
  }
  const used = new Set<string>();
  const entries: Record<string, Uint8Array> = {};
  for (const output of result.outputs) {
    const name = uniqueName(
      `${pdfBaseName(file.name)}-${output.label}.pdf`,
      used,
    );
    used.add(name);
    entries[name] = output.bytes;
  }
  download(
    zipSync(entries, { level: 0 }),
    `${pdfBaseName(file.name)}-拆分.zip`,
    "application/zip",
  );
}

export type ImageExportOptions = {
  file: File;
  range: ParsedRange;
  dpi: number;
  format: ImageFormat;
  quality: number;
  transparent: boolean;
  onProgress: (done: number, total: number) => void;
};

/** 返回需要展示给用户的提示（有页被降分辨率时），否则 null。 */
export async function exportImages(
  options: ImageExportOptions,
): Promise<string | null> {
  const { file, range, dpi, format, quality, transparent, onProgress } =
    options;
  const pages = toSplitSelection(range).merged;
  if (!pages.length) throw new Error("请至少选择一页");

  // pdfjs 约 1MB，只有真正导图片的用户才需要付这份加载成本。
  const { renderPdfPages } = await import("./lib/render-pages");
  const outputs = await renderPdfPages({
    fileBytes: await file.arrayBuffer(),
    pages,
    dpi,
    format,
    quality,
    transparent,
    onProgress,
  });

  const clamped = outputs.filter((output) => output.clamped).length;
  const notice = clamped
    ? `有 ${clamped} 页超出单页像素上限，已按比例降到 ${dpi} DPI 以下导出。`
    : null;

  const { extension, mime } = IMAGE_FORMATS[format];
  if (outputs.length === 1) {
    download(
      outputs[0].bytes,
      buildPageImageName(file.name, outputs[0].page, extension),
      mime,
    );
    return notice;
  }
  download(
    // 图片本身已压缩，再做 deflate 只是白烧 CPU。
    zipSync(buildZipEntries(file.name, outputs, extension), { level: 0 }),
    buildZipName(file.name),
    "application/zip",
  );
  return notice;
}

export async function exportOrganize(
  run: RunWorker,
  file: File,
  state: EditState,
): Promise<void> {
  if (state.pages.length === 0) throw new Error("至少要保留一页");
  const fileBytes = await file.arrayBuffer();
  const result = await run<OrganizePayload, OrganizeResult>(
    "organize",
    { fileBytes, ops: toOrganizeOps(state.pages) },
    undefined,
    [fileBytes],
  );
  download(
    result.bytes,
    buildOutputName(file.name, "已编辑"),
    "application/pdf",
  );
}
