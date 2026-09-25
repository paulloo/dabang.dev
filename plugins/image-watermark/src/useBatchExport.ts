/**
 * @file 批量导出编排：串行遍历队列、逐张发 `render`、更新每一项状态，全部
 * 完成后打包下载。
 *
 * 拆成独立 hook 而不是留在 `ImageWatermarkPlugin.tsx` 里，是因为这本身是一个
 * 完整、可独立理解的关注点——「给定队列和参数，产出一个 ZIP 或单个文件」——
 * 与队列增删、预览防抖是三件不同的事，混在一个文件里会让哪段状态属于哪件事
 * 变得不明显。
 *
 * 故意不并行：worker 只有一个，`usePluginWorker` 也没有取消机制，并行发多个
 * `render` 只会让大图互相抢内存、错误互相打断，串行加逐项状态更新已经是这里
 * 能做到的最简单、最不容易错的形状。
 */
import { useCallback, useState } from "react";
import { useMessages } from "@repo/i18n";
import {
  DEFAULT_QUALITY,
  IMAGE_FORMATS,
  downloadBlob,
  downloadZip,
} from "@repo/image-core";
import type { usePluginWorker } from "@repo/plugin-sdk";
import {
  buildWatermarkOutputName,
  resolveExportFormat,
  type ExportFormatChoice,
} from "./lib/export-format";
import type { WatermarkQueueItem, WatermarkResult } from "./lib/batch";
import {
  RENDER_ERRORS,
  clampSettings,
  type WatermarkSettings,
} from "@repo/watermark-core/render";
import { imageWatermarkMessages } from "./messages";
import type { RenderPayload, RenderResult } from "./protocol";

type RunFn = ReturnType<typeof usePluginWorker>["run"];

export type BatchExportProgress = { done: number; total: number };

export type UseBatchExportOptions = {
  items: readonly WatermarkQueueItem[];
  settings: WatermarkSettings;
  /** 是否已经选好了 Logo 文件——source.kind 为 "logo" 时用来提前拦截，不用等
   * worker 对每一张图都报同一个错。 */
  hasLogo: boolean;
  outputFormat: ExportFormatChoice;
  run: RunFn;
  patchItem: (id: string, patch: Partial<WatermarkQueueItem>) => void;
  createObjectUrl: (blob: Blob) => string;
  /** 撤销一个不再需要的 object URL——重新导出时用来放掉上一轮的结果。 */
  revokeObjectUrl: (url: string | null | undefined) => void;
};

export type UseBatchExportResult = {
  isExporting: boolean;
  progress: BatchExportProgress | null;
  error: string | null;
  exportAll: () => Promise<void>;
};

type Messages = (typeof imageWatermarkMessages)["en"];

// 原样保留 worker 回传的英文原文，显示时再由 `localizeError` 按当前语言翻译。
function errorMessage(error: unknown, m: Messages): string {
  return error instanceof Error ? error.message : m.exportFailed;
}

type Succeeded = { filename: string; bytes: Uint8Array; mime: string };

type RenderOutcome =
  | { status: "done"; result: WatermarkResult; succeeded: Succeeded }
  | { status: "error"; error: string };

/**
 * 单张图的渲染 + 命名 + 打包成 Blob，成功/失败都不抛出——调用方按返回值分支。
 *
 * `item` 是这一轮开始前的队列快照，因此 `item.result` 是上一轮（如果有）留下的
 * 结果。重新导出（调整参数后再点一次「批量导出」）是这个工具的常规操作,不是
 * 边缘情况——每次都新建一个 object URL 却不撤销上一个,一轮撤销不掉就会在
 * 会话里一直攒着。做法与 image-optimize 的 retry 路径一致：新 Blob 造出来、
 * 确认这一项会成功之后,才撤销旧的——万一 render 半途抛错,旧的下载链接还能用。
 */
async function renderQueueItem(
  item: WatermarkQueueItem,
  clamped: WatermarkSettings,
  outputFormat: ExportFormatChoice,
  usedNames: Set<string>,
  run: RunFn,
  createObjectUrl: (blob: Blob) => string,
  revokeObjectUrl: (url: string | null | undefined) => void,
  m: Messages,
): Promise<RenderOutcome> {
  try {
    const format = resolveExportFormat(outputFormat, item.file.type);
    const rendered = await run<RenderPayload, RenderResult>("render", {
      file: item.file,
      settings: clamped,
      format,
      quality: DEFAULT_QUALITY,
    });
    const filename = buildWatermarkOutputName(
      item.file.name,
      format,
      usedNames,
    );
    usedNames.add(filename);
    const mime = IMAGE_FORMATS[format].mime;
    const blob = new Blob([rendered.bytes as BlobPart], { type: mime });
    const url = createObjectUrl(blob);
    if (item.result) revokeObjectUrl(item.result.url); // 重新导出：放掉上一轮的结果
    const result: WatermarkResult = {
      bytes: rendered.bytes,
      size: blob.size,
      url,
      filename,
      format,
      clamped: rendered.clamped,
    };
    return {
      status: "done",
      result,
      succeeded: { filename, bytes: rendered.bytes, mime },
    };
  } catch (caught) {
    return { status: "error", error: errorMessage(caught, m) };
  }
}

/**
 * 全部完成后的落盘决策：单张图直接下载,不必为一个文件走一遍 ZIP；多张图
 * 打包。至少要有一个成功项——全部失败时没有什么可下载的,报错即可。
 */
function downloadResults(
  succeeded: readonly Succeeded[],
  totalCount: number,
  reportError: (message: string) => void,
  m: Messages,
): void {
  if (succeeded.length === 0) {
    reportError(m.allFailed);
    return;
  }
  if (totalCount === 1) {
    const only = succeeded[0];
    downloadBlob(
      new Blob([only.bytes as BlobPart], { type: only.mime }),
      only.filename,
    );
    return;
  }
  downloadZip(
    succeeded.map((entry) => ({
      filename: entry.filename,
      bytes: entry.bytes,
    })),
    m.zipName(succeeded.length),
  );
}

export function useBatchExport({
  items,
  settings,
  hasLogo,
  outputFormat,
  run,
  patchItem,
  createObjectUrl,
  revokeObjectUrl,
}: UseBatchExportOptions): UseBatchExportResult {
  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<BatchExportProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const m = useMessages(imageWatermarkMessages);

  const exportAll = useCallback(async () => {
    if (items.length === 0) return;
    if (settings.source.kind === "logo" && !hasLogo) {
      setError(RENDER_ERRORS.noLogo);
      return;
    }

    setIsExporting(true);
    setError(null);
    setProgress({ done: 0, total: items.length });

    const clamped = clampSettings(settings);
    const usedNames = new Set<string>();
    const succeeded: Succeeded[] = [];

    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      patchItem(item.id, { status: "processing", error: null });
      const outcome = await renderQueueItem(
        item,
        clamped,
        outputFormat,
        usedNames,
        run,
        createObjectUrl,
        revokeObjectUrl,
        m,
      );
      if (outcome.status === "done") {
        succeeded.push(outcome.succeeded);
        patchItem(item.id, {
          status: "done",
          result: outcome.result,
          error: null,
        });
      } else {
        patchItem(item.id, { status: "error", error: outcome.error });
      }
      setProgress({ done: index + 1, total: items.length });
    }

    setIsExporting(false);
    setProgress(null);
    downloadResults(succeeded, items.length, setError, m);
  }, [
    items,
    settings,
    hasLogo,
    outputFormat,
    run,
    patchItem,
    createObjectUrl,
    revokeObjectUrl,
    m,
  ]);

  return { isExporting, progress, error, exportAll };
}
