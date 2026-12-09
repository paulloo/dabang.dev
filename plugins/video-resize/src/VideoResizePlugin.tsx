import { useMessages } from "@repo/i18n";
import {
  trackJobEnd,
  trackJobStart,
  usePluginId,
} from "@repo/plugin-sdk";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BatchSummaryPanel,
  BoltIcon,
  FilmIcon,
  LockIcon,
  LogPanel,
  ShieldIcon,
  SparkIcon,
  SpinnerIcon,
  VideoDropZone,
  VideoQueueList,
  convertVideo,
  describeUndecodable,
  formatBytes,
  pickOutputPlan,
  probeVideo,
  toEven,
  useVideoQueue,
  videoCoreMessages,
  type ConversionOutput,
  type ConvertCallbacks,
  type PlanFallback,
  type QualityLevel,
  type QueueItem,
} from "@repo/video-core";
import { CropCanvas } from "./CropCanvas";
import { DEFAULT_CROP_VIEW, viewToCrop, type CropView } from "./lib/crop-view";
import {
  MAX_DIMENSION,
  MAX_PERCENT,
  MIN_DIMENSION,
  MIN_PERCENT,
  RATIOS,
  SHORT_SIDES,
  frameSettingsError,
  resolveFrame,
  toConversionRequest,
  type FrameSettings,
  type OutputChoice,
  type Ratio,
} from "./lib/frame-settings";
import { resizeMessages, type ResizeMessages } from "./messages";

const ACCEPT =
  "video/mp4,video/quicktime,video/webm,video/x-msvideo,video/x-matroska,video/mpeg,.mp4,.m4v,.mov,.webm,.avi,.mkv,.mpg,.mpeg";

// Stable module-level identity — CropCanvas's `frame` prop must not be a
// fresh object literal every render (see the `frame` useMemo below).
const PLACEHOLDER_FRAME = { width: 1, height: 1 };

// Values only; labels come from the catalog so they follow the locale toggle.
const MODES: readonly FrameSettings["mode"][] = ["ratio", "exact", "scale"];
const OUTPUTS: readonly OutputChoice[] = ["source", "mp4", "webm"];
const QUALITIES: readonly QualityLevel[] = ["low", "medium", "high"];

function labeled<T extends string | number>(
  values: readonly T[],
  label: (value: T) => string,
): ReadonlyArray<{ label: string; value: T }> {
  return values.map((value) => ({ label: label(value), value }));
}

function shortSideLabel(value: number, m: ResizeMessages): string {
  return value === 2160 ? m.shortSide4k : String(value);
}

type LabeledSelectProps<T extends string | number> = {
  id: string;
  label: string;
  value: T;
  options: ReadonlyArray<{ label: string; value: T }>;
  help?: string;
  onChange: (value: T) => void;
  // Only short-side needs this — its option values are numbers, everything
  // else is already a string union.
  parse?: (raw: string) => T;
};

// The settings-panel selects (ratio, short side, output, quality) all share
// this exact shape — extracted to remove real duplication, not to chase a
// line count.
function LabeledSelect<T extends string | number>({
  id,
  label,
  value,
  options,
  help,
  onChange,
  parse,
}: LabeledSelectProps<T>) {
  return (
    <>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="select-control"
        value={value}
        onChange={(event) =>
          onChange(
            parse ? parse(event.target.value) : (event.target.value as T),
          )
        }
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {help && <p className="field-help">{help}</p>}
    </>
  );
}

export function VideoResizePlugin() {
  const m = useMessages(resizeMessages);
  const pluginId = usePluginId() ?? "video-resize";
  const coreMessages = useMessages(videoCoreMessages);
  const [mode, setMode] = useState<FrameSettings["mode"]>("ratio");
  const [ratio, setRatio] = useState<Ratio>("9:16");
  const [shortSide, setShortSide] = useState(1080);
  const [width, setWidth] = useState(1080);
  const [height, setHeight] = useState(1920);
  const [lockAspect, setLockAspect] = useState(true);
  const [percent, setPercent] = useState(100);
  const [output, setOutput] = useState<OutputChoice>("source");
  const [quality, setQuality] = useState<QualityLevel>("medium");
  // A code, not a string, so the notice re-renders in the current locale.
  const [fallback, setFallback] = useState<PlanFallback | null>(null);
  const [planError, setPlanError] = useState<string | null>(null);
  const fallbackNotice = fallback
    ? coreMessages.plan.fallback[fallback]
    : planError;

  const settings = useMemo<FrameSettings>(() => {
    if (mode === "scale") return { mode: "scale", percent };
    if (mode === "exact") return { mode: "exact", width, height, lockAspect };
    return { mode: "ratio", ratio, shortSide };
  }, [height, lockAspect, mode, percent, ratio, shortSide, width]);

  // Which queue item the canvas is framing, and each item's own framing.
  // `views[id]` is deliberately left unset until the user actually adjusts
  // that item — reading a missing key as DEFAULT_CROP_VIEW (centred cover)
  // is how an unadjusted item stays correct without ever writing a default
  // in ahead of time (spec FR-002).
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [views, setViews] = useState<Record<string, CropView>>({});

  // useVideoQueue's convert() only receives a File, not the QueueItem id, so
  // this ref lets convert() look up which item (and therefore which
  // CropView) a given File belongs to. Kept in sync below on every render;
  // starts empty because `queue` doesn't exist yet at this point in the
  // component.
  const queueRef = useRef<QueueItem[]>([]);

  const convert = useCallback(
    async (
      file: File,
      callbacks: ConvertCallbacks,
    ): Promise<ConversionOutput> => {
      const jobType = settings.mode === "scale" ? "scale" : "resize";
      const batchSize = Math.max(1, queueRef.current.length);
      const startedAt = trackJobStart({
        pluginId,
        jobType,
        sizeBytes: file.size,
        batchSize,
      });

      try {
        const source = await probeVideo(file);
        if (!source.canDecode) throw new Error(describeUndecodable(source));

        const frameSize = resolveFrame(settings, source);

        // Scale mode always outputs the full source frame (spec: 「百分比模式按源
        // 比例整幅输出，无需取景」) — a stored ratio-mode `views` entry must NOT be
        // applied here, or switching modes would silently re-crop the export
        // even though the canvas shows (and its disabled hint promises) a full
        // frame. Omitting `crop` entirely is also cheaper than passing a
        // no-op full-frame rectangle through mediabunny.
        let result: ConversionOutput;
        if (settings.mode === "scale") {
          const request = toConversionRequest(settings, output, quality, source);
          const { plan } = await pickOutputPlan(request, source, file.name);
          callbacks.onLog?.(
            m.log.scaled(
              file.name,
              `${source.width}×${source.height}`,
              `${frameSize.width}×${frameSize.height}`,
            ),
          );
          result = await convertVideo(file, plan, callbacks);
        } else {
          const item = queueRef.current.find((entry) => entry.file === file);
          const view = item
            ? (views[item.id] ?? DEFAULT_CROP_VIEW)
            : DEFAULT_CROP_VIEW;
          const crop = viewToCrop(view, frameSize, source);

          const request = toConversionRequest(
            settings,
            output,
            quality,
            source,
            crop,
          );
          const { plan } = await pickOutputPlan(request, source, file.name);
          callbacks.onLog?.(
            m.log.cropped(
              file.name,
              `${source.width}×${source.height}`,
              `${crop.width}×${crop.height}`,
              `${frameSize.width}×${frameSize.height}`,
            ),
          );
          result = await convertVideo(file, plan, callbacks);
        }

        trackJobEnd({
          pluginId,
          jobType,
          sizeBytes: file.size,
          batchSize,
          outcome: "done",
          durationMs: Date.now() - startedAt,
        });
        return result;
      } catch (error) {
        trackJobEnd({
          pluginId,
          jobType,
          sizeBytes: file.size,
          batchSize,
          outcome: "error",
          durationMs: Date.now() - startedAt,
          error,
        });
        throw error;
      }
    },
    [m, output, pluginId, quality, settings, views],
  );

  const queue = useVideoQueue({ convert, probe: probeVideo });
  queueRef.current = queue.items;

  // Selection rules (spec): auto-select the first item when the queue goes
  // from empty to non-empty; when the selected item is removed, selection
  // moves to whatever is now first; with no items, selection is null.
  // Re-running this on every items change and only calling setSelectedId
  // with an actually-different value keeps it a no-op once settled.
  useEffect(() => {
    setSelectedId((prev) => {
      if (queue.items.length === 0) return null;
      if (prev && queue.items.some((item) => item.id === prev)) return prev;
      return queue.items[0].id;
    });
  }, [queue.items]);

  const selected = queue.items.find((item) => item.id === selectedId) ?? null;
  const selectedSource = selected?.source ?? null;
  // Memoised so its identity only changes when the inputs actually do —
  // `useVideoQueue` re-renders this component on every progress tick, and an
  // unmemoised object literal here would give CropCanvas a fresh `frame` prop
  // every tick, which its prop-sync effect would treat as a real framing
  // change and re-apply, stomping any in-flight wheel-zoom gesture (see
  // CropCanvas's wheelTimerRef guard, the other half of this fix).
  const frame = useMemo(
    () =>
      selectedSource && !frameSettingsError(settings, selectedSource)
        ? resolveFrame(settings, selectedSource)
        : null,
    [settings, selectedSource],
  );

  // Scale mode ignores any stored ratio-mode framing for display too — the
  // canvas is disabled with a "整幅输出" message, so it must actually show
  // the full frame rather than a stale zoomed/panned view. The stored
  // `views` entry itself is untouched, so switching back to ratio mode
  // restores exactly what the user had.
  const canvasView =
    settings.mode === "scale"
      ? DEFAULT_CROP_VIEW
      : selectedId
        ? (views[selectedId] ?? DEFAULT_CROP_VIEW)
        : DEFAULT_CROP_VIEW;

  const handleViewChange = useCallback(
    (next: CropView) => {
      if (!selectedId) return;
      setViews((prev) => ({ ...prev, [selectedId]: next }));
    },
    [selectedId],
  );

  // Non-null exactly when `frame` above is null, so the canvas always gets a
  // reason to hide the <video> instead of laying it out against the {1,1}
  // placeholder frame.
  const settingsIssue = selectedSource
    ? frameSettingsError(settings, selectedSource)
    : null;

  // Order matters here: `selectedSource` is null both while a probe is still
  // running (status "probing") AND when the probe itself threw (status
  // "error", useVideoQueue's catch path leaves `source: null`). Checking
  // "probing" and "error" before falling back to `settingsIssue` is what
  // keeps every `frame === null` case covered — `settingsIssue` alone is
  // null whenever `selectedSource` is null, so if either status check above
  // were ever removed or reordered after it, this could go back to handing
  // the canvas a null statusMessage against the {1,1} placeholder frame.
  const canvasStatusMessage =
    selected?.status === "probing"
      ? m.canvas.probing
      : selected?.status === "error"
        ? selected.error
        : settingsIssue;

  const canvasDisabled = settings.mode === "scale";
  const canvasDisabledReason = canvasDisabled ? m.canvas.scaleDisabled : null;

  // `views` is otherwise only ever added to, never pruned — without this it
  // grows unbounded across a long session as items are removed and replaced.
  const handleRemoveItem = useCallback(
    (id: string) => {
      queue.removeItem(id);
      setViews((prev) => {
        if (!(id in prev)) return prev;
        return Object.fromEntries(
          Object.entries(prev).filter(([entryId]) => entryId !== id),
        );
      });
    },
    [queue],
  );

  const handleClearAll = useCallback(() => {
    queue.clearAll();
    setViews({});
  }, [queue]);

  // Probe the browser's encoder up front so "will output WebM instead" is shown
  // before the user presses start, not 80% into a conversion.
  const firstSource = queue.items.find((item) => item.source)?.source ?? null;
  const firstName = queue.items.find((item) => item.source)?.file.name ?? "";
  useEffect(() => {
    let cancelled = false;
    if (!firstSource || frameSettingsError(settings, firstSource)) {
      setFallback(null);
      setPlanError(null);
      return;
    }
    const request = toConversionRequest(settings, output, quality, firstSource);
    void pickOutputPlan(request, firstSource, firstName)
      .then((outcome) => {
        if (cancelled) return;
        setFallback(outcome.fallback);
        setPlanError(null);
      })
      .catch((caught: unknown) => {
        if (cancelled) return;
        setFallback(null);
        setPlanError(
          caught instanceof Error ? caught.message : m.errors.noEncoder,
        );
      });
    return () => {
      cancelled = true;
    };
  }, [firstName, firstSource, m, output, quality, settings]);

  // The height shown while the aspect ratio is locked: derived from whatever
  // video is queued, using the same formula resolveFrame() uses at
  // conversion time — so the preview never lies about what will happen.
  const derivedHeight =
    mode === "exact" && lockAspect && firstSource
      ? toEven(Math.round((width * firstSource.height) / firstSource.width))
      : null;

  const start = useCallback(async () => {
    const invalid = frameSettingsError(settings, firstSource ?? undefined);
    if (invalid) {
      queue.setError(invalid);
      return;
    }
    await queue.process();
  }, [firstSource, queue, settings]);

  // Mirrors start(): retry() itself no longer validates (see queue's own
  // history), and this plugin has free-form width/height/percent inputs that
  // can genuinely be invalid, unlike the sibling's fixed dropdown. Validates
  // against the retried item's own source (not firstSource) since a batch can
  // mix aspect ratios and this is the file that's actually about to convert.
  const handleRetry = useCallback(
    (id: string) => {
      const target = queue.items.find((item) => item.id === id);
      const invalid = frameSettingsError(settings, target?.source ?? undefined);
      if (invalid) {
        queue.setError(invalid);
        return;
      }
      void queue.retry(id);
    },
    [queue, settings],
  );

  const renderSubline = useCallback(
    (item: QueueItem) => {
      const s = m.subline;
      if (item.status === "error") return item.error ?? s.failed;
      if (item.status === "probing") return s.probing;
      if (item.status === "processing") {
        return item.progress > 0 ? s.encoding : s.preparing;
      }
      if (item.status === "done" && item.result) {
        return `${formatBytes(item.file.size)} → ${formatBytes(item.result.size)}`;
      }
      if (item.source) {
        const target = frameSettingsError(settings, item.source)
          ? null
          : resolveFrame(settings, item.source);
        const arrow = target ? ` → ${target.width}×${target.height}` : "";
        return `${item.source.width}×${item.source.height}${arrow}`;
      }
      return formatBytes(item.file.size);
    },
    [m, settings],
  );

  const processedCount = queue.items.filter(
    (item) => item.status === "done" || item.status === "error",
  ).length;
  const formatBadge = output === "source" ? "AUTO" : output.toUpperCase();

  return (
    <div className="app-shell tool-page video-tool">
      <main id="top">
        <section className="hero">
          <div className="hero-copy-group">
            <p className="eyebrow">LOCAL-FIRST VIDEO TOOL</p>
            <h1>
              {m.hero.titleLine1}
              <br />
              {m.hero.titleLine2}
            </h1>
            <p className="hero-copy">{m.hero.copy}</p>
          </div>
          <div className="hero-facts" aria-label={m.factsLabel}>
            <span>
              <BoltIcon />
              <b>{m.facts.hardware}</b>
              <small>WebCodecs</small>
            </span>
            <span>
              <FilmIcon />
              <b>{m.facts.keepFormat}</b>
              <small>{m.facts.sameContainer}</small>
            </span>
            <span>
              <ShieldIcon />
              <b>{m.facts.noUpload}</b>
              <small>{m.facts.staysOnDevice}</small>
            </span>
          </div>
        </section>

        <section className="workspace" aria-label={m.workspaceLabel}>
          <div className="workspace-main">
            <VideoDropZone
              itemCount={queue.items.length}
              accept={ACCEPT}
              hint={m.dropHint}
              onFiles={queue.addFiles}
            />

            <CropCanvas
              file={selected?.file ?? null}
              source={selectedSource}
              frame={frame ?? PLACEHOLDER_FRAME}
              view={canvasView}
              disabled={canvasDisabled}
              disabledReason={canvasDisabledReason}
              statusMessage={canvasStatusMessage}
              onViewChange={handleViewChange}
            />

            {queue.error && (
              <div className="error-message" role="alert">
                {queue.error}
              </div>
            )}

            <BatchSummaryPanel
              summary={queue.summary}
              itemCount={queue.items.length}
            />

            <VideoQueueList
              items={queue.items}
              isProcessing={queue.isProcessing}
              downloadTitle={m.downloadTitle}
              renderSubline={renderSubline}
              onRetry={handleRetry}
              onRemove={handleRemoveItem}
              selectedId={selectedId}
              onSelect={setSelectedId}
            />

            <LogPanel
              logs={queue.logs}
              defaultOpen={queue.summary.errorCount > 0}
            />
          </div>

          <aside className="settings-panel">
            <div className="panel-heading">
              <p className="section-label">{m.settings.heading}</p>
              <span className="format-badge">{formatBadge}</span>
            </div>

            <div
              className="mode-switch"
              role="group"
              aria-label={m.settings.modeGroup}
            >
              {MODES.map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={mode === value}
                  onClick={() => setMode(value)}
                >
                  {m.mode[value]}
                </button>
              ))}
            </div>

            {mode === "ratio" && (
              <>
                <LabeledSelect
                  id="ratio"
                  label={m.settings.ratio}
                  value={ratio}
                  options={labeled(RATIOS, (value) => m.ratio[value])}
                  onChange={setRatio}
                />
                <LabeledSelect
                  id="short-side"
                  label={m.settings.shortSide}
                  value={shortSide}
                  options={labeled(SHORT_SIDES, (value) =>
                    shortSideLabel(value, m),
                  )}
                  help={m.settings.shortSideHelp}
                  onChange={setShortSide}
                  parse={Number}
                />
              </>
            )}

            {mode === "exact" && (
              <>
                <label className="field-label" htmlFor="width">
                  {m.settings.dimensions}
                </label>
                <div className="dimension-pair">
                  <input
                    id="width"
                    className="select-control"
                    type="number"
                    step={2}
                    min={MIN_DIMENSION}
                    max={MAX_DIMENSION}
                    value={width}
                    onChange={(event) => setWidth(Number(event.target.value))}
                  />
                  <span>×</span>
                  <input
                    id="height"
                    className="select-control"
                    type="number"
                    step={2}
                    min={MIN_DIMENSION}
                    max={MAX_DIMENSION}
                    value={lockAspect ? (derivedHeight ?? height) : height}
                    disabled={lockAspect}
                    onChange={(event) => setHeight(Number(event.target.value))}
                  />
                </div>
                <label className="lock-aspect" htmlFor="lock-aspect">
                  <input
                    id="lock-aspect"
                    type="checkbox"
                    checked={lockAspect}
                    onChange={(event) => setLockAspect(event.target.checked)}
                  />
                  {m.settings.lockAspect}
                </label>
              </>
            )}

            {mode === "scale" && (
              <>
                <div className="slider-heading">
                  <label className="field-label" htmlFor="percent">
                    {m.settings.percent}
                  </label>
                  <output htmlFor="percent">{percent}%</output>
                </div>
                <input
                  id="percent"
                  className="quality-slider"
                  type="range"
                  min={MIN_PERCENT}
                  max={MAX_PERCENT}
                  step={5}
                  value={percent}
                  onChange={(event) => setPercent(Number(event.target.value))}
                />
                <div className="slider-scale">
                  <span>{MIN_PERCENT}%</span>
                  <span>{MAX_PERCENT}%</span>
                </div>
                <p className="field-help">{m.settings.percentHelp}</p>
              </>
            )}

            <LabeledSelect
              id="output"
              label={m.settings.output}
              value={output}
              options={labeled(OUTPUTS, (value) => m.output[value])}
              onChange={setOutput}
            />

            <LabeledSelect
              id="quality"
              label={m.settings.quality}
              value={quality}
              options={labeled(QUALITIES, (value) => m.quality[value])}
              help={m.settings.qualityHelp}
              onChange={setQuality}
            />

            {fallbackNotice && (
              <p className="fallback-notice" role="status">
                {fallbackNotice}
              </p>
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
              disabled={queue.items.length === 0 || queue.isProcessing}
              onClick={() => void start()}
            >
              {queue.isProcessing ? (
                <>
                  <SpinnerIcon />
                  {m.settings.processing(processedCount, queue.items.length)}
                </>
              ) : (
                <>
                  <SparkIcon />
                  {m.settings.start}
                  {queue.items.length > 0
                    ? m.settings.startCount(queue.items.length)
                    : ""}
                </>
              )}
            </button>
            {queue.items.length > 0 && (
              <button
                className="text-button clear-button"
                type="button"
                onClick={handleClearAll}
                disabled={queue.isProcessing}
              >
                {m.settings.clear}
              </button>
            )}
          </aside>
        </section>

        <section className="process-explainer" aria-labelledby="how-it-works">
          <div>
            <p className="section-label">{m.explainer.label}</p>
            <h2 id="how-it-works">{m.explainer.title}</h2>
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
        <span>Dabang Local Video · MVP 0.1</span>
        <span>React + WebCodecs + Mediabunny</span>
      </footer>
    </div>
  );
}
