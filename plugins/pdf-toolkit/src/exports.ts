import { zipSync } from "fflate";
import { getMessages } from "@repo/i18n";
import type { usePluginWorker } from "@repo/plugin-sdk";
import { download } from "./download";
import { pdfError } from "./lib/errors";
import { fileNameMessages } from "./messages";
import {
  buildPageImageName,
  buildStitchedImageName,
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
import {
  DEFAULT_STITCH_GAP,
  type ImageOutputMode,
  type StitchDirection,
} from "./lib/stitch-layout";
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
  if (files.length < 2) throw pdfError({ code: "mergeNeedsTwo" });
  const buffers = await Promise.all(files.map((file) => file.arrayBuffer()));
  const result = await run<MergePayload, MergeResult>(
    "merge",
    { files: buffers },
    undefined,
    buffers,
  );
  download(
    result.bytes,
    `${getMessages(fileNameMessages).merged}.pdf`,
    "application/pdf",
  );
}

export async function exportReorder(
  run: RunWorker,
  file: File,
  range: ParsedRange,
): Promise<void> {
  const sequence = toReorderSequence(range);
  if (!sequence.ok) throw pdfError(sequence.error);
  if (!sequence.order.length) throw pdfError({ code: "reorderKeepOnePage" });
  const fileBytes = await file.arrayBuffer();
  const result = await run<ReorderPayload, ReorderResult>(
    "reorder",
    { fileBytes, order: sequence.order },
    undefined,
    [fileBytes],
  );
  download(
    result.bytes,
    buildOutputName(file.name, "reordered"),
    "application/pdf",
  );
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
      buildOutputName(file.name, "pages"),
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
    `${pdfBaseName(file.name)}-${getMessages(fileNameMessages).split}.zip`,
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
  outputMode?: ImageOutputMode;
  stitchDirection?: StitchDirection;
  stitchGap?: number;
  stitchColumns?: number;
  stitchRows?: number | null;
  onProgress: (done: number, total: number) => void;
};

/** 有页或拼接画布被降分辨率时，返回需要提示用户的信息，否则 null。 */
export type ClampNotice =
  | { kind: "per-page"; clamped: number; dpi: number }
  | { kind: "stitch"; dpi: number };

export async function exportImages(
  options: ImageExportOptions,
): Promise<ClampNotice | null> {
  const {
    file,
    range,
    dpi,
    format,
    quality,
    transparent,
    outputMode = "per-page",
    stitchDirection = "vertical",
    stitchGap = DEFAULT_STITCH_GAP,
    stitchColumns,
    stitchRows,
    onProgress,
  } = options;
  const pages = toSplitSelection(range).merged;
  if (!pages.length) throw pdfError({ code: "selectOnePage" });

  const { extension, mime } = IMAGE_FORMATS[format];

  // pdfjs 约 1MB，只有真正导图片的用户才需要付这份加载成本。
  if (outputMode === "stitch") {
    const { renderStitchedPdfPages } = await import("./lib/render-pages");
    const stitched = await renderStitchedPdfPages({
      fileBytes: await file.arrayBuffer(),
      pages,
      dpi,
      format,
      quality,
      transparent,
      direction: stitchDirection,
      gapPx: stitchGap,
      columns: stitchColumns,
      rows: stitchRows,
      onProgress,
    });
    download(
      stitched.bytes,
      buildStitchedImageName(file.name, extension),
      mime,
    );
    return stitched.clamped ? { kind: "stitch", dpi } : null;
  }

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
  const notice: ClampNotice | null = clamped
    ? { kind: "per-page", clamped, dpi }
    : null;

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
  if (state.pages.length === 0) throw pdfError({ code: "keepOnePage" });
  const fileBytes = await file.arrayBuffer();
  const result = await run<OrganizePayload, OrganizeResult>(
    "organize",
    { fileBytes, ops: toOrganizeOps(state.pages) },
    undefined,
    [fileBytes],
  );
  download(
    result.bytes,
    buildOutputName(file.name, "edited"),
    "application/pdf",
  );
}
