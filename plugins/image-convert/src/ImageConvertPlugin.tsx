import { useCallback, useEffect, useRef, useState } from "react";
import { formatList, useMessages } from "@repo/i18n";
import {
  BatchSummaryPanel,
  BoltIcon,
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
  type ImageDimensions,
} from "@repo/image-core";
import { usePluginWorker } from "@repo/plugin-sdk";
import { PresetBar, usePresets } from "@repo/plugin-sdk/presets";
import {
  BACKGROUND_SWATCHES,
  ICO_SIZES,
  QUALITY_RANGE,
  TARGET_FORMATS,
  TARGET_FORMAT_SPECS,
  validateConvertSettings,
  type ConvertSettings,
  type IcoSize,
  type TargetFormat,
} from "./lib/convert-formats";
import {
  INPUT_ACCEPT,
  buildConvertOutputName,
  buildSummary,
  createQueueItem,
  formatBytes,
  validateFile,
  type ConvertedResult,
  type QueueItem,
} from "./lib/convert-batch";
import {
  describeSettingsIssue,
  describeWorkerError,
} from "./lib/worker-errors";
import { imageConvertMessages, type ImageConvertMessages } from "./messages";
import {
  DEFAULT_OPTIONS,
  IMAGE_CONVERT_PRESET_NAMESPACE,
  OPTIONS_VERSION,
  optionsSchema,
  type ImageConvertOptions,
} from "./options";
import type { ConvertRequestPayload, ConvertResult } from "./protocol";

export function ImageConvertPlugin() {
  const m = useMessages(imageConvertMessages);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [settings, setSettings] = useState<ConvertSettings>(DEFAULT_OPTIONS);
  const [error, setError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const presets = usePresets({
    namespace: IMAGE_CONVERT_PRESET_NAMESPACE,
    schema: optionsSchema,
    optionsVersion: OPTIONS_VERSION,
  });

  const applyPreset = useCallback((options: ImageConvertOptions) => {
    setSettings({
      format: options.format,
      quality: options.quality,
      background: options.background,
      icoSize: options.icoSize as IcoSize,
    });
  }, []);

  const { run } = usePluginWorker(
    () =>
      new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
  );

  // Keep the latest items for unmount-only URL revocation.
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
      const sourceDimensions = await readImageDimensions(sourceUrl).catch(
        () => null,
      );
      accepted.push(createQueueItem(file, sourceUrl, sourceDimensions));
    }

    if (accepted.length > 0) {
      setItems((prev) => [...prev, ...accepted]);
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
    const issue = validateConvertSettings(settings);
    return issue ? describeSettingsIssue(issue, m) : null;
  }

  async function processItem(
    id: string,
    file: File,
    runSettings: ConvertSettings,
  ) {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, status: "processing", error: null } : item,
      ),
    );
    const startedAt = performance.now();
    try {
      const { bytes, width, height, format, clamped } = await run<
        ConvertRequestPayload,
        ConvertResult
      >("convert", {
        file,
        settings: runSettings,
      });
      const spec = TARGET_FORMAT_SPECS[format];
      const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], {
        type: spec.mime,
      });
      const result: ConvertedResult = {
        url: URL.createObjectURL(blob),
        bytes,
        size: blob.size,
        filename: buildConvertOutputName(file.name, format),
        format,
        dimensions: { width, height },
        clamped,
        durationMs: performance.now() - startedAt,
      };
      setItems((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          if (item.result) URL.revokeObjectURL(item.result.url);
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

    const runSettings = { ...settings };
    setError(null);
    setIsProcessing(true);
    try {
      const snapshot = items.map((item) => ({ id: item.id, file: item.file }));
      for (const { id, file } of snapshot) {
        await processItem(id, file, runSettings);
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

    const runSettings = { ...settings };
    setError(null);
    setIsProcessing(true);
    try {
      await processItem(id, target.file, runSettings);
    } finally {
      setIsProcessing(false);
    }
  }

  function downloadAll() {
    const results = items
      .map((item) => item.result)
      .filter((result): result is ConvertedResult => result !== null);
    if (results.length === 0) return;

    downloadZip(
      results.map((result) => ({
        filename: result.filename,
        bytes: result.bytes,
      })),
      m.zipName(settings.format, results.length),
    );
  }

  const activeSpec = TARGET_FORMAT_SPECS[settings.format];
  const summary = buildSummary(items);
  const doneCount = summary.doneCount;
  const processedCount = items.filter(
    (item) => item.status === "done" || item.status === "error",
  ).length;

  return (
    <div className="app-shell tool-page image-tool convert-tool">
      <main id="top">
        <section className="hero">
          <div className="hero-copy-group">
            <p className="eyebrow">{m.hero.eyebrow}</p>
            <h1>
              {m.hero.titleLine1}
              <br />
              {m.hero.titleLine2}
            </h1>
            <p className="hero-copy">{m.hero.copy}</p>
          </div>
          <div className="hero-facts" aria-label={m.hero.factsLabel}>
            <span>
              <ImageIcon />
              <b>{m.hero.facts.formats.title}</b>
              <small>{m.hero.facts.formats.detail}</small>
            </span>
            <span>
              <BoltIcon />
              <b>{m.hero.facts.batch.title}</b>
              <small>{m.hero.facts.batch.detail}</small>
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
              accept={INPUT_ACCEPT}
              title={m.dropZone.title}
              hint={m.dropZone.hint}
              onFiles={(files) => void addFiles(files)}
            />

            {error && (
              <div className="error-message" role="alert">
                {error}
              </div>
            )}

            <BatchSummaryPanel
              summary={summary}
              itemCount={items.length}
              noun="image"
              actions={
                <button
                  className="download-all"
                  type="button"
                  onClick={downloadAll}
                  disabled={doneCount === 0 || isProcessing}
                >
                  <DownloadIcon />
                  {m.summary.downloadAll(doneCount)}
                </button>
              }
            />

            {items.length > 0 && (
              <ul className="queue-list">
                {items.map((item) => {
                  const resultSpec = item.result
                    ? TARGET_FORMAT_SPECS[item.result.format]
                    : null;
                  const targetBadge = resultSpec
                    ? resultSpec.badge
                    : activeSpec.badge;
                  return (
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
                        <div className="queue-title-row">
                          <strong title={item.file.name}>
                            {item.result
                              ? item.result.filename
                              : item.file.name}
                          </strong>
                          <span
                            className={`format-flow-pill${item.status === "done" ? " is-done" : ""}`}
                          >
                            {item.sourceFormat} → {targetBadge}
                          </span>
                        </div>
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
                        {item.status === "done" &&
                          item.result &&
                          resultSpec && (
                            <a
                              className="icon-button"
                              href={item.result.url}
                              download={item.result.filename}
                              title={m.queue.downloadTitle(resultSpec.label)}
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
                  );
                })}
              </ul>
            )}
          </div>

          <aside className="settings-panel">
            <div className="panel-heading">
              <p className="section-label">{m.settings.heading}</p>
              <span className="format-badge">{activeSpec.badge}</span>
            </div>

            <PresetBar
              api={presets}
              current={settings}
              onApply={applyPreset}
              exportFileName="image-convert-presets.json"
            />

            <p className="field-label" id="target-format-label">
              {m.settings.formatLabel}
            </p>
            <div
              className="format-grid"
              role="radiogroup"
              aria-labelledby="target-format-label"
            >
              {TARGET_FORMATS.map((fmt: TargetFormat) => {
                const spec = TARGET_FORMAT_SPECS[fmt];
                const selected = settings.format === fmt;
                return (
                  <button
                    key={fmt}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    className={`format-option${selected ? " is-selected" : ""}`}
                    onClick={() =>
                      setSettings((prev) => ({ ...prev, format: fmt }))
                    }
                  >
                    <strong>{spec.label}</strong>
                    <span>{m.settings.formatNotes[fmt]}</span>
                  </button>
                );
              })}
            </div>

            {activeSpec.supportsQuality && (
              <>
                <div className="slider-heading">
                  <label className="field-label" htmlFor="convert-quality">
                    {m.settings.quality}
                  </label>
                  <output htmlFor="convert-quality">{settings.quality}%</output>
                </div>
                <input
                  id="convert-quality"
                  className="quality-slider"
                  type="range"
                  min={QUALITY_RANGE.min}
                  max={QUALITY_RANGE.max}
                  value={settings.quality}
                  onChange={(event) =>
                    setSettings((prev) => ({
                      ...prev,
                      quality: Number(event.target.value),
                    }))
                  }
                />
                <div className="slider-scale">
                  <span>{m.settings.smaller}</span>
                  <span>{m.settings.sharper}</span>
                </div>
              </>
            )}

            {!activeSpec.supportsAlpha && (
              <>
                <label className="field-label" htmlFor="convert-bg-color">
                  {m.settings.backgroundLabel}
                </label>
                <div className="bg-picker-row">
                  {BACKGROUND_SWATCHES.map((swatch) => {
                    const selected =
                      settings.background.toLowerCase() === swatch;
                    return (
                      <button
                        key={swatch}
                        type="button"
                        className={`swatch-button${selected ? " is-selected" : ""}`}
                        style={{ backgroundColor: swatch }}
                        aria-label={m.settings.swatchLabels[swatch] ?? swatch}
                        aria-pressed={selected}
                        title={m.settings.swatchLabels[swatch] ?? swatch}
                        onClick={() =>
                          setSettings((prev) => ({
                            ...prev,
                            background: swatch,
                          }))
                        }
                      />
                    );
                  })}
                  <label className="color-input-wrap">
                    <input
                      id="convert-bg-color"
                      type="color"
                      aria-label={m.settings.customColor}
                      value={settings.background}
                      onChange={(event) =>
                        setSettings((prev) => ({
                          ...prev,
                          background: event.target.value,
                        }))
                      }
                    />
                    <code>{settings.background}</code>
                  </label>
                </div>
                <p className="field-help">{m.settings.backgroundHelp}</p>
              </>
            )}

            {settings.format === "ico" && (
              <>
                <label className="field-label" htmlFor="convert-ico-size">
                  {m.settings.icoSizeLabel}
                </label>
                <select
                  id="convert-ico-size"
                  className="select-control"
                  value={settings.icoSize}
                  onChange={(event) =>
                    setSettings((prev) => ({
                      ...prev,
                      icoSize: Number(event.target.value) as IcoSize,
                    }))
                  }
                >
                  {ICO_SIZES.map((size) => (
                    <option key={size} value={size}>
                      {size === 0
                        ? m.settings.icoSizeAuto
                        : `${size} × ${size} px`}
                    </option>
                  ))}
                </select>
                <p className="field-help">{m.settings.icoSizeHelp}</p>
              </>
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
        <span>{m.footer.product}</span>
        <span>{m.footer.stack}</span>
      </footer>
    </div>
  );
}

function renderSubline(item: QueueItem, m: ImageConvertMessages) {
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
    const clamped = item.result.clamped ? ` · ${m.queue.clampedNote}` : "";
    return `${formatBytes(item.file.size)} → ${formatBytes(item.result.size)}${change} · ${item.result.dimensions.width} × ${item.result.dimensions.height}${clamped}`;
  }
  const dims = item.sourceDimensions
    ? `${item.sourceDimensions.width} × ${item.sourceDimensions.height} · `
    : "";
  return `${dims}${formatBytes(item.file.size)}`;
}

function readImageDimensions(url: string): Promise<ImageDimensions> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () =>
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error("Image decode failed"));
    image.src = url;
  });
}

function normalizeError(error: unknown, m: ImageConvertMessages): string {
  if (error instanceof Error) return describeWorkerError(error.message, m);
  return typeof error === "string"
    ? describeWorkerError(error, m)
    : m.errors.failed;
}
