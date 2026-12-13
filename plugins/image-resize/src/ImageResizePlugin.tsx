import { useCallback, useEffect, useRef, useState } from "react";
import { formatList, useMessages } from "@repo/i18n";
import {
  BatchSummaryPanel,
  BoltIcon,
  CloseIcon,
  DownloadIcon,
  IMAGE_FORMATS,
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
  DIMENSION_RANGE,
  FIT_MODES,
  OUTPUT_FORMAT_CHOICES,
  PERCENT_PRESETS,
  PERCENT_RANGE,
  QUALITY_RANGE,
  RESIZE_MODES,
  SIDE_AXES,
  SIZE_PRESETS,
  SOURCE_FORMAT,
  computeResizePlan,
  formatSupportsAlpha,
  formatSupportsQuality,
  resolveOutputFormat,
  scaleLinkedDimension,
  validateResizeSettings,
  type FitMode,
  type OutputFormatChoice,
  type ResizeMode,
  type ResizeSettings,
  type SideAxis,
} from "./lib/resize-plan";
import {
  INPUT_ACCEPT,
  buildResizeOutputName,
  buildSummary,
  createQueueItem,
  formatBytes,
  validateFile,
  type QueueItem,
  type ResizedResult,
} from "./lib/resize-batch";
import {
  describeSettingsIssue,
  describeWorkerError,
} from "./lib/worker-errors";
import { imageResizeMessages, type ImageResizeMessages } from "./messages";
import { ResizePreview } from "./ResizePreview";
import {
  DEFAULT_OPTIONS,
  IMAGE_RESIZE_PRESET_NAMESPACE,
  OPTIONS_VERSION,
  optionsSchema,
  type ImageResizeOptions,
} from "./options";
import type { ResizeRequestPayload, ResizeResult } from "./protocol";

export function ImageResizePlugin() {
  const m = useMessages(imageResizeMessages);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [settings, setSettings] = useState<ResizeSettings>(DEFAULT_OPTIONS);
  const dimensionsTouchedRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const presets = usePresets({
    namespace: IMAGE_RESIZE_PRESET_NAMESPACE,
    schema: optionsSchema,
    optionsVersion: OPTIONS_VERSION,
  });

  const applyPreset = useCallback((options: ImageResizeOptions) => {
    dimensionsTouchedRef.current = true;
    setSettings({ ...options });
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

  const previewItem =
    items.find(
      (item) => item.id === selectedId && item.sourceDimensions !== null,
    ) ??
    items.find((item) => item.sourceDimensions !== null) ??
    null;

  const referenceDims = previewItem?.sourceDimensions ?? null;

  const handlePreviewSettingsChange = useCallback((next: ResizeSettings) => {
    dimensionsTouchedRef.current = true;
    setSettings(next);
  }, []);

  const handleResetToSource = useCallback(() => {
    const dims = previewItem?.sourceDimensions;
    if (!dims) return;
    dimensionsTouchedRef.current = true;
    setSettings((prev) => {
      if (prev.mode === "percent") {
        return { ...prev, percent: 100 };
      }
      if (prev.mode === "side") {
        const len =
          prev.sideAxis === "width"
            ? dims.width
            : prev.sideAxis === "height"
              ? dims.height
              : Math.max(dims.width, dims.height);
        return {
          ...prev,
          sideLength: Math.min(len, DIMENSION_RANGE.max),
        };
      }
      return {
        ...prev,
        width: Math.min(dims.width, DIMENSION_RANGE.max),
        height: Math.min(dims.height, DIMENSION_RANGE.max),
      };
    });
  }, [previewItem]);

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
      setItems((prev) => {
        if (prev.length === 0 && !dimensionsTouchedRef.current) {
          const firstDims = accepted.find(
            (item) => item.sourceDimensions !== null,
          )?.sourceDimensions;
          if (firstDims) {
            setSettings((current) => ({
              ...current,
              width: Math.min(firstDims.width, DIMENSION_RANGE.max),
              height: Math.min(firstDims.height, DIMENSION_RANGE.max),
            }));
          }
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

  function updateWidth(nextWidth: number) {
    dimensionsTouchedRef.current = true;
    setSettings((prev) => {
      if (!prev.lockAspect) {
        return { ...prev, width: nextWidth };
      }
      const refW = referenceDims?.width ?? prev.width;
      const refH = referenceDims?.height ?? prev.height;
      return {
        ...prev,
        width: nextWidth,
        height: scaleLinkedDimension(nextWidth, refW, refH),
      };
    });
  }

  function updateHeight(nextHeight: number) {
    dimensionsTouchedRef.current = true;
    setSettings((prev) => {
      if (!prev.lockAspect) {
        return { ...prev, height: nextHeight };
      }
      const refW = referenceDims?.width ?? prev.width;
      const refH = referenceDims?.height ?? prev.height;
      return {
        ...prev,
        height: nextHeight,
        width: scaleLinkedDimension(nextHeight, refH, refW),
      };
    });
  }

  function swapDimensions() {
    dimensionsTouchedRef.current = true;
    setSettings((prev) => ({
      ...prev,
      width: prev.height,
      height: prev.width,
    }));
  }

  function applyQuickSize(width: number, height: number) {
    dimensionsTouchedRef.current = true;
    setSettings((prev) => ({
      ...prev,
      mode: "exact",
      width,
      height,
    }));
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
    setSelectedId((prev) => (prev === id ? null : prev));
  }

  function clearAll() {
    setItems((prev) => {
      for (const item of prev) {
        URL.revokeObjectURL(item.sourceUrl);
        if (item.result) URL.revokeObjectURL(item.result.url);
      }
      return [];
    });
    setSelectedId(null);
    setError(null);
  }

  function settingsError(): string | null {
    const issue = validateResizeSettings(settings);
    return issue ? describeSettingsIssue(issue, m) : null;
  }

  async function processItem(
    id: string,
    file: File,
    runSettings: ResizeSettings,
  ) {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, status: "processing", error: null } : item,
      ),
    );
    const startedAt = performance.now();
    try {
      const { bytes, width, height, format, clamped } = await run<
        ResizeRequestPayload,
        ResizeResult
      >("resize", {
        file,
        filename: file.name,
        mime: file.type,
        settings: runSettings,
      });
      const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], {
        type: IMAGE_FORMATS[format].mime,
      });
      const result: ResizedResult = {
        url: URL.createObjectURL(blob),
        bytes,
        size: blob.size,
        filename: buildResizeOutputName(file.name, width, height, format),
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
      .filter((result): result is ResizedResult => result !== null);
    if (results.length === 0) return;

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

  const isPadMode = settings.mode === "exact" && settings.fit === "pad";
  const showQuality =
    settings.format === SOURCE_FORMAT
      ? items.length === 0 ||
        items.some((item) =>
          formatSupportsQuality(
            resolveOutputFormat(SOURCE_FORMAT, item.file.type, item.file.name),
          ),
        )
      : formatSupportsQuality(settings.format);

  const mightOutputJpeg =
    settings.format === "jpeg" ||
    (settings.format === SOURCE_FORMAT &&
      items.some(
        (item) =>
          resolveOutputFormat(SOURCE_FORMAT, item.file.type, item.file.name) ===
          "jpeg",
      ));

  const showBackground = isPadMode || mightOutputJpeg;
  const canTransparentPad =
    isPadMode &&
    (settings.format === SOURCE_FORMAT || formatSupportsAlpha(settings.format));

  const headerBadge =
    settings.mode === "exact"
      ? `${settings.width}×${settings.height}`
      : settings.mode === "percent"
        ? `${settings.percent}%`
        : `${settings.sideLength}px`;

  return (
    <div className="app-shell tool-page image-tool resize-tool">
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
              <b>{m.hero.facts.modes.title}</b>
              <small>{m.hero.facts.modes.detail}</small>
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
            {previewItem && (
              <ResizePreview
                item={previewItem}
                settings={settings}
                onChangeSettings={handlePreviewSettingsChange}
                onResetToSource={handleResetToSource}
              />
            )}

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
                  const previewDims = computePreviewDims(item, settings);
                  const isPreviewSelected = previewItem?.id === item.id;
                  return (
                    <li
                      key={item.id}
                      className={`queue-item status-${item.status}${isPreviewSelected ? " is-selected" : ""}`}
                    >
                      <button
                        type="button"
                        className="queue-select-button"
                        aria-pressed={isPreviewSelected}
                        aria-label={m.queue.previewSelect(item.file.name)}
                        onClick={() => setSelectedId(item.id)}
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
                            {previewDims && (
                              <span
                                className={`dims-flow-pill${item.status === "done" ? " is-done" : ""}`}
                              >
                                {previewDims}
                              </span>
                            )}
                          </div>
                          <span
                            className={`queue-sub${item.status === "error" ? " is-error" : ""}`}
                          >
                            {renderSubline(item, m)}
                          </span>
                        </div>
                      </button>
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
                  );
                })}
              </ul>
            )}
          </div>

          <aside className="settings-panel">
            <div className="panel-heading">
              <p className="section-label">{m.settings.heading}</p>
              <span className="format-badge">{headerBadge}</span>
            </div>

            <PresetBar
              api={presets}
              current={settings}
              onApply={applyPreset}
              exportFileName="image-resize-presets.json"
            />

            <p className="field-label" id="resize-mode-label">
              {m.settings.modeLabel}
            </p>
            <div
              className="segmented-tabs"
              role="radiogroup"
              aria-labelledby="resize-mode-label"
            >
              {RESIZE_MODES.map((mode: ResizeMode) => {
                const active = settings.mode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`segmented-tab${active ? " is-active" : ""}`}
                    onClick={() => setSettings((prev) => ({ ...prev, mode }))}
                  >
                    {m.settings.modes[mode]}
                  </button>
                );
              })}
            </div>

            {settings.mode === "exact" && (
              <>
                <div className="dimension-row">
                  <div className="dimension-field">
                    <label className="field-label" htmlFor="resize-width">
                      {m.settings.width}
                    </label>
                    <div className="number-control">
                      <input
                        id="resize-width"
                        type="number"
                        min={DIMENSION_RANGE.min}
                        max={DIMENSION_RANGE.max}
                        step="1"
                        value={settings.width}
                        onChange={(event) =>
                          updateWidth(Number(event.target.value))
                        }
                      />
                      <span>px</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    className="swap-button"
                    title={m.settings.swapDimensions}
                    aria-label={m.settings.swapDimensions}
                    onClick={swapDimensions}
                  >
                    <SwapIcon />
                  </button>

                  <div className="dimension-field">
                    <label className="field-label" htmlFor="resize-height">
                      {m.settings.height}
                    </label>
                    <div className="number-control">
                      <input
                        id="resize-height"
                        type="number"
                        min={DIMENSION_RANGE.min}
                        max={DIMENSION_RANGE.max}
                        step="1"
                        value={settings.height}
                        onChange={(event) =>
                          updateHeight(Number(event.target.value))
                        }
                      />
                      <span>px</span>
                    </div>
                  </div>
                </div>

                <label className="checkbox-field" htmlFor="resize-lock-aspect">
                  <input
                    id="resize-lock-aspect"
                    type="checkbox"
                    checked={settings.lockAspect}
                    onChange={(event) =>
                      setSettings((prev) => ({
                        ...prev,
                        lockAspect: event.target.checked,
                      }))
                    }
                  />
                  <span>
                    <strong>{m.settings.lockAspect}</strong>
                  </span>
                </label>

                <p className="field-label">{m.settings.quickPresets}</p>
                <div className="preset-chips">
                  {SIZE_PRESETS.map((preset) => {
                    const active =
                      settings.width === preset.width &&
                      settings.height === preset.height;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        className={`preset-chip${active ? " is-active" : ""}`}
                        onClick={() =>
                          applyQuickSize(preset.width, preset.height)
                        }
                      >
                        <strong>
                          {m.settings.presetLabels[preset.id] ?? preset.id}
                        </strong>
                        <span>
                          {preset.width} × {preset.height}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <p className="field-label" id="resize-fit-label">
                  {m.settings.fitLabel}
                </p>
                <div
                  className="fit-grid"
                  role="radiogroup"
                  aria-labelledby="resize-fit-label"
                >
                  {FIT_MODES.map((fit: FitMode) => {
                    const selected = settings.fit === fit;
                    return (
                      <button
                        key={fit}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        className={`fit-option${selected ? " is-selected" : ""}`}
                        onClick={() =>
                          setSettings((prev) => ({ ...prev, fit }))
                        }
                      >
                        <strong>{m.settings.fits[fit].label}</strong>
                        <span>{m.settings.fits[fit].hint}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {settings.mode === "side" && (
              <>
                <p className="field-label" id="resize-axis-label">
                  {m.settings.sideAxisLabel}
                </p>
                <div
                  className="segmented-tabs"
                  role="radiogroup"
                  aria-labelledby="resize-axis-label"
                >
                  {SIDE_AXES.map((axis: SideAxis) => {
                    const active = settings.sideAxis === axis;
                    return (
                      <button
                        key={axis}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`segmented-tab${active ? " is-active" : ""}`}
                        onClick={() =>
                          setSettings((prev) => ({ ...prev, sideAxis: axis }))
                        }
                      >
                        {m.settings.sideAxes[axis]}
                      </button>
                    );
                  })}
                </div>

                <label className="field-label" htmlFor="resize-side-length">
                  {m.settings.sideLengthLabel}
                </label>
                <div className="number-control">
                  <input
                    id="resize-side-length"
                    type="number"
                    min={DIMENSION_RANGE.min}
                    max={DIMENSION_RANGE.max}
                    step="1"
                    value={settings.sideLength}
                    onChange={(event) =>
                      setSettings((prev) => ({
                        ...prev,
                        sideLength: Number(event.target.value),
                      }))
                    }
                  />
                  <span>px</span>
                </div>
                <p className="field-help">{m.settings.sideLengthHelp}</p>
              </>
            )}

            {settings.mode === "percent" && (
              <>
                <div className="slider-heading">
                  <label className="field-label" htmlFor="resize-percent">
                    {m.settings.percentLabel}
                  </label>
                  <output htmlFor="resize-percent">{settings.percent}%</output>
                </div>
                <input
                  id="resize-percent"
                  className="quality-slider"
                  type="range"
                  min={PERCENT_RANGE.min}
                  max={PERCENT_RANGE.max}
                  value={settings.percent}
                  onChange={(event) =>
                    setSettings((prev) => ({
                      ...prev,
                      percent: Number(event.target.value),
                    }))
                  }
                />
                <div className="slider-scale">
                  <span>{PERCENT_RANGE.min}%</span>
                  <span>100%</span>
                  <span>{PERCENT_RANGE.max}%</span>
                </div>
                <div className="percent-chips">
                  {PERCENT_PRESETS.map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      className={`percent-chip${settings.percent === pct ? " is-active" : ""}`}
                      onClick={() =>
                        setSettings((prev) => ({ ...prev, percent: pct }))
                      }
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
                <p className="field-help">{m.settings.percentHelp}</p>
              </>
            )}

            {(settings.mode === "side" ||
              (settings.mode === "exact" &&
                (settings.fit === "inside" || settings.fit === "pad"))) && (
              <label className="checkbox-field" htmlFor="resize-no-upscale">
                <input
                  id="resize-no-upscale"
                  type="checkbox"
                  checked={settings.noUpscale}
                  onChange={(event) =>
                    setSettings((prev) => ({
                      ...prev,
                      noUpscale: event.target.checked,
                    }))
                  }
                />
                <span>
                  <strong>{m.settings.noUpscale}</strong>
                  <small>{m.settings.noUpscaleHelp}</small>
                </span>
              </label>
            )}

            <label className="field-label" htmlFor="resize-format">
              {m.settings.formatLabel}
            </label>
            <select
              id="resize-format"
              className="select-control"
              value={settings.format}
              onChange={(event) =>
                setSettings((prev) => ({
                  ...prev,
                  format: event.target.value as OutputFormatChoice,
                }))
              }
            >
              {OUTPUT_FORMAT_CHOICES.map((fmt) => (
                <option key={fmt} value={fmt}>
                  {m.settings.formats[fmt]}
                </option>
              ))}
            </select>

            {showQuality && (
              <>
                <div className="slider-heading">
                  <label className="field-label" htmlFor="resize-quality">
                    {m.settings.quality}
                  </label>
                  <output htmlFor="resize-quality">{settings.quality}%</output>
                </div>
                <input
                  id="resize-quality"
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

            {showBackground && (
              <>
                <label className="field-label" htmlFor="resize-bg-color">
                  {m.settings.backgroundLabel}
                </label>
                {canTransparentPad && (
                  <label
                    className="checkbox-field"
                    htmlFor="resize-transparent-pad"
                    style={{ marginTop: 0, marginBottom: 10 }}
                  >
                    <input
                      id="resize-transparent-pad"
                      type="checkbox"
                      checked={settings.transparentPad}
                      onChange={(event) =>
                        setSettings((prev) => ({
                          ...prev,
                          transparentPad: event.target.checked,
                        }))
                      }
                    />
                    <span>
                      <strong>{m.settings.transparentPad}</strong>
                    </span>
                  </label>
                )}
                {(!canTransparentPad ||
                  !settings.transparentPad ||
                  mightOutputJpeg) && (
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
                        id="resize-bg-color"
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
                )}
                <p className="field-help">
                  {isPadMode
                    ? m.settings.backgroundHelpPad
                    : m.settings.backgroundHelpJpeg}
                </p>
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

function computePreviewDims(
  item: QueueItem,
  settings: ResizeSettings,
): string | null {
  if (item.status === "done" && item.result) {
    if (item.sourceDimensions) {
      return `${item.sourceDimensions.width}×${item.sourceDimensions.height} → ${item.result.dimensions.width}×${item.result.dimensions.height}`;
    }
    return `${item.result.dimensions.width}×${item.result.dimensions.height}`;
  }
  if (!item.sourceDimensions) return null;
  if (validateResizeSettings(settings) !== null) return null;
  const plan = computeResizePlan(
    item.sourceDimensions.width,
    item.sourceDimensions.height,
    settings,
  );
  return `${item.sourceDimensions.width}×${item.sourceDimensions.height} → ${plan.canvasWidth}×${plan.canvasHeight}`;
}

function renderSubline(item: QueueItem, m: ImageResizeMessages) {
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
    return `${formatBytes(item.file.size)} → ${formatBytes(item.result.size)}${change} · ${IMAGE_FORMATS[item.result.format].label}${clamped}`;
  }
  return formatBytes(item.file.size);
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

function normalizeError(error: unknown, m: ImageResizeMessages): string {
  if (error instanceof Error) return describeWorkerError(error.message, m);
  return typeof error === "string"
    ? describeWorkerError(error, m)
    : m.errors.failed;
}

function SwapIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7 16V4m0 0-3 3m3-3 3 3M17 8v12m0 0 3-3m-3 3-3-3" />
    </svg>
  );
}
