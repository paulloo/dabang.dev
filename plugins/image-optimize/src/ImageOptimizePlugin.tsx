import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatList, useMessages } from "@repo/i18n";
import {
  BoltIcon,
  ChevronIcon,
  CloseIcon,
  DownloadIcon,
  ImageDropZone,
  ImageIcon,
  LockIcon,
  RetryIcon,
  ShieldIcon,
  SparkIcon,
  SpinnerIcon,
  downloadZip,
} from "@repo/image-core";
import { usePluginWorker } from "@repo/plugin-sdk";
import { PresetBar, usePresets } from "@repo/plugin-sdk/presets";
import {
  DEFAULT_ENCODE_SETTINGS,
  METHOD_RANGE,
  QUALITY_RANGE,
  TARGET_WIDTH_RANGE,
  validateEncodeSettings,
  validateTargetWidth,
  type WebpEncodeSettings,
} from "./lib/encode-settings";
import {
  buildOutputName,
  buildSummary,
  formatBytes,
  validateFile,
  type ImageDetails,
  type ProcessedResult,
  type QueueItem,
} from "./lib/image-batch";
import {
  describeSettingsIssue,
  describeWorkerError,
} from "./lib/worker-errors";
import { imageOptimizeMessages, type ImageOptimizeMessages } from "./messages";
import {
  DEFAULT_TARGET_WIDTH,
  IMAGE_OPTIMIZE_PRESET_NAMESPACE,
  OPTIONS_VERSION,
  initialTargetWidth,
  optionsSchema,
  type ImageOptimizeOptions,
} from "./options";
import type { ResizeRequestPayload, ResizeResult } from "./protocol";

export function ImageOptimizePlugin() {
  const m = useMessages(imageOptimizeMessages);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [targetWidth, setTargetWidth] = useState(DEFAULT_TARGET_WIDTH);
  // Set once the user types a width or applies a preset, so the automatic
  // default below never overwrites a deliberate choice.
  const widthTouched = useRef(false);
  const [encode, setEncode] = useState<WebpEncodeSettings>(
    DEFAULT_ENCODE_SETTINGS,
  );
  const presets = usePresets({
    namespace: IMAGE_OPTIMIZE_PRESET_NAMESPACE,
    schema: optionsSchema,
    optionsVersion: OPTIONS_VERSION,
  });
  const presetOptions = useMemo<ImageOptimizeOptions>(
    () => ({ targetWidth, ...encode }),
    [targetWidth, encode],
  );
  const applyPreset = useCallback((options: ImageOptimizeOptions) => {
    widthTouched.current = true;
    setTargetWidth(options.targetWidth);
    setEncode({
      quality: options.quality,
      method: options.method,
      useSharpYuv: options.useSharpYuv,
    });
  }, []);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const { run } = usePluginWorker(
    () =>
      new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
  );

  // Keep the latest items for the unmount-only revoke below without re-running
  // the cleanup on every list change (removal/clear revoke their own URLs).
  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        URL.revokeObjectURL(item.sourceUrl);
        if (item.result) URL.revokeObjectURL(item.result.url);
      }
    };
  }, []);

  async function addFiles(fileList: FileList | File[] | undefined) {
    const incoming = fileList ? Array.from(fileList) : [];
    if (incoming.length === 0) return;

    const accepted: QueueItem[] = [];
    const rejected: string[] = [];

    for (const file of incoming) {
      const reason = validateFile(file);
      if (reason) {
        rejected.push(m.rejectedItem(file.name, reason));
        continue;
      }
      const sourceUrl = URL.createObjectURL(file);
      // Some supported inputs (notably TIFF) can't be decoded by the browser's
      // native <img>, so we can't read their dimensions here. That only affects
      // the source thumbnail — the Wasm core still decodes them — so a failed
      // read is non-fatal: accept the file, skip the preview thumbnail.
      const sourceDimensions = await readImageDimensions(sourceUrl).catch(
        () => null,
      );
      accepted.push({
        id: crypto.randomUUID(),
        file,
        sourceUrl,
        sourceDimensions,
        status: "pending",
        result: null,
        error: null,
      });
    }

    if (accepted.length > 0) {
      setItems((prev) => {
        // Pick a sensible default width the first time the queue fills up:
        // the widest known source, capped at DEFAULT_TARGET_WIDTH to avoid
        // upscaling — unless the user already chose a width (typed or preset).
        if (prev.length === 0) {
          const widest = accepted.reduce<number>(
            (max, item) => Math.max(max, item.sourceDimensions?.width ?? 0),
            0,
          );
          setTargetWidth((current) =>
            initialTargetWidth(widest, widthTouched.current, current),
          );
        }
        return [...prev, ...accepted];
      });
    }

    setError(
      rejected.length > 0
        ? m.skipped(rejected.length, formatList(rejected))
        : null,
    );
  }

  function removeItem(id: string) {
    setItems((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target) {
        URL.revokeObjectURL(target.sourceUrl);
        if (target.result) URL.revokeObjectURL(target.result.url);
      }
      return prev.filter((item) => item.id !== id);
    });
  }

  function clearAll() {
    setItems((prev) => {
      for (const item of prev) {
        URL.revokeObjectURL(item.sourceUrl);
        if (item.result) URL.revokeObjectURL(item.result.url);
      }
      return [];
    });
    setError(null);
  }

  function settingsError(): string | null {
    const issue =
      validateTargetWidth(targetWidth) ?? validateEncodeSettings(encode);
    return issue ? describeSettingsIssue(issue, m) : null;
  }

  async function processItem(id: string, file: File) {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, status: "processing", error: null } : item,
      ),
    );
    const startedAt = performance.now();
    try {
      const fileBytes = await file.arrayBuffer();
      const { bytes, width, height } = await run<
        ResizeRequestPayload,
        ResizeResult
      >("resize", {
        fileBytes,
        targetWidth,
        encode,
      });
      // ResizeResult#bytes is typed as plain Uint8Array (ArrayBufferLike-backed);
      // it's always allocated fresh in worker.ts, so it's safe to narrow to
      // Uint8Array<ArrayBuffer> for the DOM Blob constructor's BlobPart type.
      const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], {
        type: "image/webp",
      });
      const result: ProcessedResult = {
        url: URL.createObjectURL(blob),
        bytes,
        size: blob.size,
        filename: buildOutputName(file.name, targetWidth),
        // Reported by the Wasm core, so the label doesn't depend on the browser
        // decoding our own output.
        dimensions: { width, height },
        durationMs: performance.now() - startedAt,
      };
      setItems((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          if (item.result) URL.revokeObjectURL(item.result.url); // retry: drop the old result URL
          return { ...item, status: "done", result, error: null };
        }),
      );
    } catch (caughtError) {
      setItems((prev) =>
        prev.map((item) =>
          item.id === id
            ? {
                ...item,
                status: "error",
                error: normalizeError(caughtError, m),
              }
            : item,
        ),
      );
    }
  }

  async function processQueue() {
    if (items.length === 0) {
      setError(m.noImages);
      return;
    }
    const invalid = settingsError();
    if (invalid) {
      setError(invalid);
      return;
    }

    setError(null);
    setIsProcessing(true);
    try {
      const snapshot = items.map((item) => ({ id: item.id, file: item.file }));
      for (const { id, file } of snapshot) {
        await processItem(id, file);
      }
    } finally {
      setIsProcessing(false);
    }
  }

  async function retryItem(id: string) {
    if (isProcessing) return;
    const target = items.find((item) => item.id === id);
    if (!target) return;
    const invalid = settingsError();
    if (invalid) {
      setError(invalid);
      return;
    }
    setError(null);
    setIsProcessing(true);
    try {
      await processItem(id, target.file);
    } finally {
      setIsProcessing(false);
    }
  }

  function downloadAll() {
    const results = items
      .map((item) => item.result)
      .filter((result): result is ProcessedResult => result !== null);
    if (results.length === 0) return;

    // downloadZip stores rather than deflates: WebP is already compressed, so
    // deflating costs CPU for no size win.
    downloadZip(
      results.map((result) => ({
        filename: result.filename,
        bytes: result.bytes,
      })),
      m.zipName(results.length),
    );
  }

  const summary = buildSummary(items);
  const doneCount = summary.doneCount;
  const processedCount = items.filter(
    (item) => item.status === "done" || item.status === "error",
  ).length;

  return (
    <div className="app-shell tool-page image-tool">
      <main id="top">
        <section className="hero">
          <div className="hero-copy-group">
            <p className="eyebrow">LOCAL-FIRST IMAGE TOOL</p>
            <h1>
              {m.hero.titleLine1}
              <br />
              {m.hero.titleLine2}
            </h1>
            <p className="hero-copy">{m.hero.copy}</p>
          </div>
          <div className="hero-facts" aria-label={m.hero.factsLabel}>
            <span>
              <BoltIcon />
              <b>{m.hero.facts.speed.title}</b>
              <small>{m.hero.facts.speed.detail}</small>
            </span>
            <span>
              <ImageIcon />
              <b>{m.hero.facts.formats.title}</b>
              <small>{m.hero.facts.formats.detail}</small>
            </span>
            <span>
              <ShieldIcon />
              <b>{m.hero.facts.privacy.title}</b>
              <small>{m.hero.facts.privacy.detail}</small>
            </span>
          </div>
        </section>

        <section className="workspace" aria-label={m.workspaceLabel}>
          <div className="workspace-main">
            <ImageDropZone
              itemCount={items.length}
              accept="image/jpeg,image/png,image/bmp,image/webp,image/gif,image/tiff,image/x-icon,image/vnd.microsoft.icon,.jpg,.jpeg,.png,.bmp,.webp,.gif,.tif,.tiff,.ico"
              title={m.dropZone.title}
              hint={m.dropZone.hint}
              onFiles={(files) => void addFiles(files)}
            />

            {error && (
              <div className="error-message" role="alert">
                {error}
              </div>
            )}

            {(summary.doneCount > 0 || summary.errorCount > 0) && (
              <div className="batch-summary" aria-live="polite">
                <div className="summary-metrics">
                  <div>
                    <span>{m.summary.succeeded}</span>
                    <strong>
                      {summary.doneCount}/{items.length}
                    </strong>
                  </div>
                  <div>
                    <span>{m.summary.before}</span>
                    <strong>{formatBytes(summary.totalBefore)}</strong>
                  </div>
                  <div>
                    <span>{m.summary.after}</span>
                    <strong>{formatBytes(summary.totalAfter)}</strong>
                  </div>
                  <div
                    className={
                      summary.savings !== null && summary.savings >= 0
                        ? "positive"
                        : ""
                    }
                  >
                    <span>
                      {summary.savings !== null && summary.savings >= 0
                        ? m.summary.saved
                        : m.summary.grew}
                    </span>
                    <strong>
                      {summary.savings === null
                        ? "—"
                        : `${Math.abs(summary.savings).toFixed(1)}%`}
                    </strong>
                  </div>
                </div>
                <button
                  className="download-all"
                  type="button"
                  onClick={downloadAll}
                  disabled={doneCount === 0 || isProcessing}
                >
                  <DownloadIcon />
                  {m.summary.downloadAll(doneCount)}
                </button>
                {summary.errorCount > 0 && (
                  <p className="summary-note">
                    {m.summary.failedNote(summary.errorCount)}
                  </p>
                )}
              </div>
            )}

            {items.length > 0 && (
              <ul className="queue-list">
                {items.map((item) => (
                  <li
                    key={item.id}
                    className={`queue-item status-${item.status}`}
                  >
                    <div className="queue-thumb">
                      {item.result ? (
                        <img src={item.result.url} alt="" />
                      ) : item.sourceDimensions ? (
                        <img src={item.sourceUrl} alt="" />
                      ) : (
                        <ImageIcon />
                      )}
                    </div>
                    <div className="queue-meta">
                      <strong title={item.file.name}>
                        {item.result ? item.result.filename : item.file.name}
                      </strong>
                      <span
                        className={`queue-sub${item.status === "error" ? " is-error" : ""}`}
                      >
                        {renderSubline(item, m)}
                      </span>
                    </div>
                    <div className="queue-actions">
                      {item.status === "processing" && (
                        <span className="status-chip">
                          <SpinnerIcon />
                          {m.queue.processing}
                        </span>
                      )}
                      {item.status === "done" && item.result && (
                        <a
                          className="icon-button"
                          href={item.result.url}
                          download={item.result.filename}
                          title={m.queue.downloadTitle}
                          aria-label={m.queue.downloadLabel(
                            item.result.filename,
                          )}
                        >
                          <DownloadIcon />
                        </a>
                      )}
                      {item.status === "error" && (
                        <button
                          className="icon-button"
                          type="button"
                          onClick={() => void retryItem(item.id)}
                          disabled={isProcessing}
                          title={m.queue.retry}
                          aria-label={m.queue.retry}
                        >
                          <RetryIcon />
                        </button>
                      )}
                      {item.status !== "processing" && (
                        <button
                          className="icon-button ghost"
                          type="button"
                          onClick={() => removeItem(item.id)}
                          disabled={isProcessing}
                          title={m.queue.remove}
                          aria-label={m.queue.remove}
                        >
                          <CloseIcon />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <aside className="settings-panel">
            <div className="panel-heading">
              <p className="section-label">{m.settings.heading}</p>
              <span className="format-badge">WEBP</span>
            </div>

            <PresetBar
              api={presets}
              current={presetOptions}
              onApply={applyPreset}
              exportFileName="image-optimize-presets.json"
            />

            <label className="field-label" htmlFor="target-width">
              {m.settings.targetWidth}
            </label>
            <div className="number-control">
              <input
                id="target-width"
                type="number"
                min={TARGET_WIDTH_RANGE.min}
                max={TARGET_WIDTH_RANGE.max}
                step="1"
                value={targetWidth}
                onChange={(event) => {
                  widthTouched.current = true;
                  setTargetWidth(Number(event.target.value));
                }}
              />
              <span>px</span>
            </div>
            <p className="field-help">{m.settings.targetWidthHelp}</p>

            <div className="slider-heading">
              <label className="field-label" htmlFor="quality">
                {m.settings.quality}
              </label>
              <output htmlFor="quality">{encode.quality}%</output>
            </div>
            <input
              id="quality"
              className="quality-slider"
              type="range"
              min={QUALITY_RANGE.min}
              max={QUALITY_RANGE.max}
              value={encode.quality}
              onChange={(event) =>
                setEncode((prev) => ({
                  ...prev,
                  quality: Number(event.target.value),
                }))
              }
            />
            <div className="slider-scale">
              <span>{m.settings.smaller}</span>
              <span>{m.settings.sharper}</span>
            </div>

            <button
              className="advanced-toggle"
              type="button"
              aria-expanded={showAdvanced}
              onClick={() => setShowAdvanced((prev) => !prev)}
            >
              <ChevronIcon open={showAdvanced} />
              {m.settings.advanced}
            </button>

            {showAdvanced && (
              <div className="advanced-panel">
                <div className="slider-heading">
                  <label className="field-label" htmlFor="method">
                    {m.settings.method}
                  </label>
                  <output htmlFor="method">
                    {m.settings.methodLabels[encode.method] ?? encode.method}
                  </output>
                </div>
                <input
                  id="method"
                  className="quality-slider"
                  type="range"
                  min={METHOD_RANGE.min}
                  max={METHOD_RANGE.max}
                  value={encode.method}
                  onChange={(event) =>
                    setEncode((prev) => ({
                      ...prev,
                      method: Number(event.target.value),
                    }))
                  }
                />
                <div className="slider-scale">
                  <span>{m.settings.faster}</span>
                  <span>{m.settings.smallerFile}</span>
                </div>
                <p className="field-help">{m.settings.methodHelp}</p>

                <label className="checkbox-field" htmlFor="sharp-yuv">
                  <input
                    id="sharp-yuv"
                    type="checkbox"
                    checked={encode.useSharpYuv}
                    onChange={(event) =>
                      setEncode((prev) => ({
                        ...prev,
                        useSharpYuv: event.target.checked,
                      }))
                    }
                  />
                  <span>
                    <strong>{m.settings.sharpYuv}</strong>
                    <small>{m.settings.sharpYuvHelp}</small>
                  </span>
                </label>
              </div>
            )}

            <div className="local-note">
              <LockIcon />
              <div>
                <strong>{m.settings.localTitle}</strong>
                <span>{m.settings.localBody}</span>
              </div>
            </div>

            <button
              className="process-button"
              type="button"
              disabled={items.length === 0 || isProcessing}
              onClick={() => void processQueue()}
            >
              {isProcessing ? (
                <>
                  <SpinnerIcon />
                  {m.settings.processingProgress(processedCount, items.length)}
                </>
              ) : (
                <>
                  <SparkIcon />
                  {m.settings.start(items.length)}
                </>
              )}
            </button>
            {items.length > 0 && (
              <button
                className="text-button clear-button"
                type="button"
                onClick={clearAll}
                disabled={isProcessing}
              >
                {m.settings.clear}
              </button>
            )}
          </aside>
        </section>

        <section className="process-explainer" aria-labelledby="how-it-works">
          <div>
            <p className="section-label">{m.explainer.label}</p>
            <h2 id="how-it-works">{m.explainer.heading}</h2>
          </div>
          <ol>
            {m.explainer.steps.map((step, index) => (
              <li key={step.title}>
                <span>{String(index + 1).padStart(2, "0")}</span>
                <strong>{step.title}</strong>
                <p>{step.body}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer>
        <span>Dabang Local Image · MVP 0.1</span>
        <span>React + Rust + WebAssembly</span>
      </footer>
    </div>
  );
}

function renderSubline(item: QueueItem, m: ImageOptimizeMessages) {
  if (item.status === "error") {
    return item.error ?? m.queue.failed;
  }
  if (item.status === "processing") {
    return m.queue.processingEllipsis;
  }
  if (item.status === "done" && item.result) {
    const savings =
      item.file.size > 0 ? (1 - item.result.size / item.file.size) * 100 : null;
    const change =
      savings === null
        ? ""
        : ` · ${m.queue.change(savings >= 0, Math.abs(savings).toFixed(1))}`;
    return `${formatBytes(item.file.size)} → ${formatBytes(item.result.size)}${change} · ${item.result.dimensions.width} × ${item.result.dimensions.height}`;
  }
  const dims = item.sourceDimensions
    ? `${item.sourceDimensions.width} × ${item.sourceDimensions.height} · `
    : "";
  return `${dims}${formatBytes(item.file.size)}`;
}

function readImageDimensions(url: string): Promise<ImageDetails> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () =>
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("Image decode failed"));
    image.src = url;
  });
}

function normalizeError(error: unknown, m: ImageOptimizeMessages): string {
  if (error instanceof Error) return describeWorkerError(error.message, m);
  return typeof error === "string"
    ? describeWorkerError(error, m)
    : m.errors.failed;
}
