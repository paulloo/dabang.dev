/**
 * @file 插件外壳：队列增删、选中项预览（防抖）、Logo 缓存、预设加载/保存、
 * 批量导出（拆到 `useBatchExport.ts`）都在这里接线。
 *
 * 不做绘制、不做几何计算——那些都在 Task 2-8 的 `lib/*` 与 `worker.ts` 里，
 * 这里只负责把用户输入变成对的 worker 请求，以及把 worker 的结果变成对的
 * 界面状态。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  BatchSummaryPanel,
  CloseIcon,
  DownloadIcon,
  IMAGE_FORMATS,
  ImageDropZone,
  SpinnerIcon,
  WEB_RASTER,
  buildSummary,
  createFileValidator,
  formatBytes,
  useObjectUrls,
  type ImageFormat,
} from "@repo/image-core";
import { useMessages } from "@repo/i18n";
import { usePluginWorker } from "@repo/plugin-sdk";
import { PresetBar, usePresets } from "@repo/plugin-sdk/presets";
import {
  WatermarkControls,
  getDefaultSettings,
} from "@repo/watermark-core/controls";
import { WatermarkPreview } from "./WatermarkPreview";
import type { WatermarkQueueItem } from "./lib/batch";
import { SOURCE_FORMAT, type ExportFormatChoice } from "./lib/export-format";
import {
  WATERMARK_OPTIONS_VERSION,
  WATERMARK_PRESET_NAMESPACE,
  clampSettings,
  hasMigratedLegacy,
  loadPreset,
  markLegacyMigrated,
  savePreset,
  watermarkOptionsSchema,
  type WatermarkSettings,
} from "@repo/watermark-core/render";
import { PREVIEW_MAX_SIDE } from "./protocol";
import type { PreviewPayload, PreviewResult, SetLogoPayload } from "./protocol";
import { useBatchExport } from "./useBatchExport";
import { imageWatermarkMessages, localizeError } from "./messages";
import { migrateLegacyPreset } from "./legacy-preset-migration";
import { WORKER_ERRORS } from "./worker-errors";

const ACCEPT = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";
const PREVIEW_DEBOUNCE_MS = 80;

const validateFile = createFileValidator(WEB_RASTER);

type RejectedFile = { name: string; reason: string };

// 保留原文（多为 worker 回传的英文），显示时再用 `localizeError` 翻译。
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : WORKER_ERRORS.renderFailed;
}

/** 包一层 ImageData，不复制字节——这块内存是从 worker transfer 过来的，只有
 * 这一个持有者。 */
function toImageData(
  bytes: Uint8Array,
  width: number,
  height: number,
): ImageData {
  return new ImageData(
    new Uint8ClampedArray(
      bytes.buffer as ArrayBuffer,
      bytes.byteOffset,
      bytes.length,
    ),
    width,
    height,
  );
}

export function ImageWatermarkPlugin() {
  const m = useMessages(imageWatermarkMessages);
  const [items, setItems] = useState<WatermarkQueueItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [settings, setSettings] = useState<WatermarkSettings>(
    () => loadPreset() ?? getDefaultSettings(),
  );
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [previewBitmap, setPreviewBitmap] = useState<ImageData | null>(null);
  const [previewSource, setPreviewSource] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [outputFormat, setOutputFormat] =
    useState<ExportFormatChoice>(SOURCE_FORMAT);
  const [rejected, setRejected] = useState<readonly RejectedFile[]>([]);

  const objectUrls = useObjectUrls();
  const previewSeqRef = useRef(0);

  const presets = usePresets({
    namespace: WATERMARK_PRESET_NAMESPACE,
    schema: watermarkOptionsSchema,
    optionsVersion: WATERMARK_OPTIONS_VERSION,
  });
  const applyPreset = useCallback(
    (options: WatermarkSettings) => setSettings(clampSettings(options)),
    [],
  );

  // One-time import of the pre-017 single preset (spec FR-024). The ref makes
  // it run once even under StrictMode's double effect invocation.
  const migrationStarted = useRef(false);
  useEffect(() => {
    if (
      migrationStarted.current ||
      !presets.ready ||
      presets.presets.length > 0 ||
      hasMigratedLegacy()
    )
      return;
    migrationStarted.current = true;
    void migrateLegacyPreset({
      loadLegacy: loadPreset,
      saveAs: presets.saveAs,
      persistent: presets.persistent,
      hasMigrated: hasMigratedLegacy,
      markMigrated: markLegacyMigrated,
      name: m.legacyPresetName,
    });
  }, [presets, m.legacyPresetName]);

  const { run } = usePluginWorker(
    () =>
      new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
  );

  // useCallback 而不是普通函数：这是 useBatchExport 的 exportAll useCallback
  // 的依赖之一，普通函数每次渲染都换新身份会让 exportAll 的引用跟着每次
  // 渲染都变，虽然目前只在点击时调用、不影响正确性，但没理由留这个抖动。
  const patchItem = useCallback(
    (id: string, patch: Partial<WatermarkQueueItem>) => {
      setItems((prev) =>
        prev.map((item) => (item.id === id ? { ...item, ...patch } : item)),
      );
    },
    [],
  );

  const {
    isExporting,
    progress,
    error: exportError,
    exportAll,
  } = useBatchExport({
    items,
    settings,
    hasLogo: logoFile !== null,
    outputFormat,
    run,
    patchItem,
    createObjectUrl: objectUrls.create,
    revokeObjectUrl: objectUrls.revoke,
  });

  const selectedItem =
    items.find((item) => item.id === selectedId) ?? items[0] ?? null;
  const selectedItemId = selectedItem?.id ?? null;
  const selectedFile = selectedItem?.file ?? null;

  // 卸载时释放 worker 里缓存的预览代理图与 Logo 位图，不留 ImageBitmap 泄漏。
  useEffect(() => {
    return () => {
      void run("release", {}).catch(() => {
        /* 卸载时释放失败无从补救，也不影响用户——吞掉即可。 */
      });
    };
  }, [run]);

  // 预览：始终针对当前选中项，参数或选中项变化后去抖 80ms 再发一次 preview。
  // 依赖数组用 id/file 而不是整个 selectedItem 对象——items 数组因为其他项
  // 状态变化而换新引用时，selectedItem 引用会跟着变，若把它整个放进依赖会
  // 触发多余的重新预览。
  useEffect(() => {
    // 每次运行都先失效上一轮请求：包括下面的“没有选中项”分支——否则用户在
    // 一次请求还没返回时清空队列，迟到的结果仍会画到已经空了的预览上。
    const seq = (previewSeqRef.current += 1);

    if (!selectedFile) {
      setPreviewBitmap(null);
      setPreviewSource(null);
      setPreviewError(null);
      return;
    }

    const timer = setTimeout(() => {
      const clamped = clampSettings(settings);
      run<PreviewPayload, PreviewResult>("preview", {
        file: selectedFile,
        settings: clamped,
        maxSide: PREVIEW_MAX_SIDE,
      })
        .then((result) => {
          if (seq !== previewSeqRef.current) return;
          setPreviewBitmap(
            toImageData(result.bytes, result.width, result.height),
          );
          setPreviewSource({ width: result.width, height: result.height });
          setPreviewError(null);
        })
        .catch((caught: unknown) => {
          if (seq !== previewSeqRef.current) return;
          setPreviewError(errorMessage(caught));
        });
    }, PREVIEW_DEBOUNCE_MS);

    return () => clearTimeout(timer);
    // logoFile 在依赖里但函数体没直接用它：source.kind 为 "logo" 时，预览要不要
    // 报错完全取决于 worker 里有没有缓存 Logo 位图，而缓存与否只在上传/切换/
    // 清除 Logo 时变化。手动验证时发现过：不把 logoFile 放进依赖，上传 Logo 后
    // 预览会卡在"请先上传水印 Logo 图片"，要等用户碰一下别的滑杆才会消失——
    // 因为那之前没有任何依赖变化能让这个 effect 重新跑一遍。
  }, [selectedItemId, selectedFile, settings, logoFile, run]);

  function addFiles(fileList: FileList | File[] | undefined) {
    const incoming = fileList ? Array.from(fileList) : [];
    if (incoming.length === 0) return;

    const accepted: WatermarkQueueItem[] = [];
    const skipped: RejectedFile[] = [];
    for (const file of incoming) {
      const reason = validateFile(file);
      if (reason) {
        skipped.push({ name: file.name, reason });
        continue;
      }
      accepted.push({
        id: crypto.randomUUID(),
        file,
        sourceUrl: objectUrls.create(file),
        status: "pending",
        result: null,
        error: null,
      });
    }

    setRejected(skipped);
    if (accepted.length === 0) return;

    if (items.length === 0) setSelectedId(accepted[0].id);
    setItems((prev) => [...prev, ...accepted]);
  }

  function removeItem(id: string) {
    const target = items.find((item) => item.id === id);
    if (target) {
      objectUrls.revoke(target.sourceUrl);
      if (target.result) objectUrls.revoke(target.result.url);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
    if (selectedId === id) setSelectedId(null);
  }

  function clearAll() {
    for (const item of items) {
      objectUrls.revoke(item.sourceUrl);
      if (item.result) objectUrls.revoke(item.result.url);
    }
    setItems([]);
    setSelectedId(null);
    setRejected([]);
  }

  async function handleLogoFileChange(file: File | null) {
    setLogoFile(file);
    setLogoError(null);
    try {
      await run<SetLogoPayload, null>("setLogo", { blob: file });
    } catch (caught) {
      setLogoError(errorMessage(caught));
    }
  }

  function handleFreeMove(x: number, y: number) {
    setSettings((prev) => ({ ...prev, placement: { mode: "free", x, y } }));
  }

  const summary = buildSummary(items);
  const addError =
    rejected.length > 0
      ? m.skipped(rejected.map((r) => m.rejectedEntry(r.name, r.reason)))
      : null;
  const rawError = logoError ?? exportError;
  const combinedError = addError ?? (rawError ? localizeError(rawError) : null);

  return (
    <div className="app-shell tool-page image-tool image-watermark-tool">
      <main id="top">
        <section className="hero">
          <div className="hero-copy-group">
            <p className="eyebrow">LOCAL-FIRST IMAGE TOOL</p>
            <h1>{m.title}</h1>
            <p className="hero-copy">{m.intro}</p>
          </div>
        </section>

        <section className="workspace" aria-label={m.workspaceAria}>
          <div className="workspace-main">
            <ImageDropZone
              itemCount={items.length}
              accept={ACCEPT}
              title={m.dropTitle}
              hint={m.dropHint}
              onFiles={addFiles}
            />

            {combinedError && (
              <div className="error-message" role="alert">
                {combinedError}
              </div>
            )}

            {items.length > 0 && (
              <>
                <div className="watermark-batch-bar">
                  <label className="field field-inline format-select">
                    <span>{m.outputFormat}</span>
                    <select
                      value={outputFormat}
                      onChange={(event) =>
                        setOutputFormat(
                          event.target.value as ExportFormatChoice,
                        )
                      }
                    >
                      <option value={SOURCE_FORMAT}>{m.keepFormat}</option>
                      {(Object.keys(IMAGE_FORMATS) as ImageFormat[]).map(
                        (key) => (
                          <option key={key} value={key}>
                            {IMAGE_FORMATS[key].label}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={clearAll}
                    disabled={isExporting}
                  >
                    {m.clearQueue}
                  </button>
                  <button
                    type="button"
                    className="download-all"
                    onClick={() => void exportAll()}
                    disabled={isExporting}
                  >
                    {isExporting ? (
                      <>
                        <SpinnerIcon />
                        {m.exporting(
                          progress?.done ?? 0,
                          progress?.total ?? items.length,
                        )}
                      </>
                    ) : (
                      <>
                        <DownloadIcon />
                        {items.length === 1
                          ? m.exportOne
                          : m.exportZip(items.length)}
                      </>
                    )}
                  </button>
                </div>

                <BatchSummaryPanel
                  summary={summary}
                  itemCount={items.length}
                  noun="image"
                />

                <WatermarkPreview
                  bitmap={previewBitmap}
                  source={previewSource}
                  placement={settings.placement}
                  statusMessage={
                    previewError ? localizeError(previewError) : null
                  }
                  onFreeMove={handleFreeMove}
                />

                <ul className="queue-list">
                  {items.map((item) => (
                    <li
                      key={item.id}
                      className={`queue-item status-${item.status}${
                        item.id === selectedItemId ? " is-selected" : ""
                      }`}
                      onClick={() => setSelectedId(item.id)}
                    >
                      <div className="queue-thumb">
                        <img src={item.result?.url ?? item.sourceUrl} alt="" />
                      </div>
                      <div className="queue-meta">
                        <strong title={item.file.name}>
                          {item.result?.filename ?? item.file.name}
                        </strong>
                        <span
                          className={`queue-sub${item.status === "error" ? " is-error" : ""}`}
                        >
                          {item.status === "error"
                            ? item.error
                              ? localizeError(item.error)
                              : m.renderFailed
                            : item.result
                              ? formatBytes(item.result.size)
                              : formatBytes(item.file.size)}
                        </span>
                      </div>
                      <div className="queue-actions">
                        {item.status === "processing" ? (
                          <span className="status-chip">
                            <SpinnerIcon />
                            {m.rendering}
                          </span>
                        ) : (
                          <span className="status-chip">
                            {m.status[item.status]}
                          </span>
                        )}
                        <button
                          type="button"
                          className="icon-button ghost"
                          aria-label={m.remove(item.file.name)}
                          disabled={isExporting}
                          onClick={(event) => {
                            event.stopPropagation();
                            removeItem(item.id);
                          }}
                        >
                          <CloseIcon />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          <aside
            className="watermark-controls-aside"
            aria-label={m.controlsAria}
          >
            <PresetBar
              api={presets}
              current={settings}
              onApply={applyPreset}
              // Keep the legacy key current so pdf-toolkit's "load last watermark" works.
              onSaved={(options) => savePreset(options)}
              exportFileName="watermark-presets.json"
            />
            <WatermarkControls
              settings={settings}
              onSettingsChange={setSettings}
              logoFileName={logoFile?.name ?? null}
              onLogoFileChange={(file) => void handleLogoFileChange(file)}
            />
          </aside>
        </section>
      </main>
    </div>
  );
}
