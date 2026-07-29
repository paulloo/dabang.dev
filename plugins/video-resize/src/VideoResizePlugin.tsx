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
  type ConversionOutput,
  type ConvertCallbacks,
  type QualityLevel,
  type QueueItem,
} from "@repo/video-core";
import { CropCanvas } from "./CropCanvas";
import {
  DEFAULT_CROP_VIEW,
  viewToCrop,
  type CropView,
} from "./lib/crop-view";
import {
  MAX_DIMENSION,
  MAX_PERCENT,
  MIN_DIMENSION,
  MIN_PERCENT,
  RATIO_OPTIONS,
  SHORT_SIDE_OPTIONS,
  frameSettingsError,
  resolveFrame,
  toConversionRequest,
  type FrameSettings,
  type OutputChoice,
  type Ratio,
} from "./lib/frame-settings";

const ACCEPT =
  "video/mp4,video/quicktime,video/webm,video/x-msvideo,video/x-matroska,video/mpeg,.mp4,.m4v,.mov,.webm,.avi,.mkv,.mpg,.mpeg";

const DROP_HINT =
  "支持 MP4 / MOV / MKV / WebM / AVI 等，单个最大 2 GB · 由浏览器解码能力决定";

// Stable module-level identity — CropCanvas's `frame` prop must not be a
// fresh object literal every render (see the `frame` useMemo below).
const PLACEHOLDER_FRAME = { width: 1, height: 1 };

const MODE_OPTIONS: ReadonlyArray<{
  label: string;
  value: FrameSettings["mode"];
}> = [
  { label: "按比例", value: "ratio" },
  { label: "精确尺寸", value: "exact" },
  { label: "百分比", value: "scale" },
];

const OUTPUT_OPTIONS: ReadonlyArray<{ label: string; value: OutputChoice }> = [
  { label: "保持原格式", value: "source" },
  { label: "MP4 (H.264)", value: "mp4" },
  { label: "WebM (VP9)", value: "webm" },
];

const QUALITY_OPTIONS: ReadonlyArray<{ label: string; value: QualityLevel }> = [
  { label: "更小体积", value: "low" },
  { label: "均衡", value: "medium" },
  { label: "更高画质", value: "high" },
];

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
  const [mode, setMode] = useState<FrameSettings["mode"]>("ratio");
  const [ratio, setRatio] = useState<Ratio>("9:16");
  const [shortSide, setShortSide] = useState(1080);
  const [width, setWidth] = useState(1080);
  const [height, setHeight] = useState(1920);
  const [lockAspect, setLockAspect] = useState(true);
  const [percent, setPercent] = useState(100);
  const [output, setOutput] = useState<OutputChoice>("source");
  const [quality, setQuality] = useState<QualityLevel>("medium");
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);

  const settings = useMemo<FrameSettings>(() => {
    if (mode === "scale") return { mode: "scale", percent };
    if (mode === "exact")
      return { mode: "exact", width, height, lockAspect };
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
      const source = await probeVideo(file);
      if (!source.canDecode) throw new Error(describeUndecodable(source));

      const frameSize = resolveFrame(settings, source);

      // Scale mode always outputs the full source frame (spec: 「百分比模式按源
      // 比例整幅输出，无需取景」) — a stored ratio-mode `views` entry must NOT be
      // applied here, or switching modes would silently re-crop the export
      // even though the canvas shows (and its disabled hint promises) a full
      // frame. Omitting `crop` entirely is also cheaper than passing a
      // no-op full-frame rectangle through mediabunny.
      if (settings.mode === "scale") {
        const request = toConversionRequest(settings, output, quality, source);
        const { plan } = await pickOutputPlan(request, source, file.name);
        callbacks.onLog?.(
          `${file.name}：${source.width}×${source.height} → 输出 ${frameSize.width}×${frameSize.height}`,
        );
        return convertVideo(file, plan, callbacks);
      }

      const item = queueRef.current.find((entry) => entry.file === file);
      const view = item ? (views[item.id] ?? DEFAULT_CROP_VIEW) : DEFAULT_CROP_VIEW;
      const crop = viewToCrop(view, frameSize, source);

      const request = toConversionRequest(settings, output, quality, source, crop);
      const { plan } = await pickOutputPlan(request, source, file.name);
      callbacks.onLog?.(
        `${file.name}：${source.width}×${source.height} → 裁切 ${crop.width}×${crop.height} → 输出 ${frameSize.width}×${frameSize.height}`,
      );
      return convertVideo(file, plan, callbacks);
    },
    [output, quality, settings, views],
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
      ? "读取视频信息…"
      : selected?.status === "error"
        ? selected.error
        : settingsIssue;

  const canvasDisabled = settings.mode === "scale";
  const canvasDisabledReason = canvasDisabled
    ? "百分比模式按源比例整幅输出，无需取景"
    : null;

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
      setFallbackNotice(null);
      return;
    }
    const request = toConversionRequest(settings, output, quality, firstSource);
    void pickOutputPlan(request, firstSource, firstName)
      .then((outcome) => {
        if (!cancelled) setFallbackNotice(outcome.fallbackNotice);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setFallbackNotice(
            caught instanceof Error
              ? caught.message
              : "无法确定可用的编码格式，请更换浏览器后重试。",
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [firstName, firstSource, output, quality, settings]);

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
      if (item.status === "error") return item.error ?? "处理失败";
      if (item.status === "probing") return "读取视频信息…";
      if (item.status === "processing") {
        return item.progress > 0 ? "编码中…" : "准备编码器…";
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
    [settings],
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
              框好画面，
              <br />
              不改格式。
            </h1>
            <p className="hero-copy">
              直接在预览画布里拖动、缩放取景，浏览器原生 WebCodecs
              硬件加速按你选好的画面裁切输出，容器格式保持不变。无需上传，也不依赖后端服务。
            </p>
          </div>
          <div className="hero-facts" aria-label="产品特点">
            <span>
              <BoltIcon />
              <b>硬件加速</b>
              <small>WebCodecs</small>
            </span>
            <span>
              <FilmIcon />
              <b>保持原格式</b>
              <small>容器不变</small>
            </span>
            <span>
              <ShieldIcon />
              <b>无上传请求</b>
              <small>文件留在设备</small>
            </span>
          </div>
        </section>

        <section className="workspace" aria-label="视频处理工作区">
          <div className="workspace-main">
            <VideoDropZone
              itemCount={queue.items.length}
              accept={ACCEPT}
              hint={DROP_HINT}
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
              downloadTitle="下载结果"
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
              <p className="section-label">画幅设置</p>
              <span className="format-badge">{formatBadge}</span>
            </div>

            <div className="mode-switch" role="group" aria-label="调整方式">
              {MODE_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={mode === option.value}
                  onClick={() => setMode(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>

            {mode === "ratio" && (
              <>
                <LabeledSelect
                  id="ratio"
                  label="比例"
                  value={ratio}
                  options={RATIO_OPTIONS}
                  onChange={setRatio}
                />
                <LabeledSelect
                  id="short-side"
                  label="短边"
                  value={shortSide}
                  options={SHORT_SIDE_OPTIONS}
                  help="数字为短边，长边按比例自动计算。"
                  onChange={setShortSide}
                  parse={Number}
                />
              </>
            )}

            {mode === "exact" && (
              <>
                <label className="field-label" htmlFor="width">
                  宽 × 高（像素）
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
                  锁定宽高比（高度由源视频自动推算）
                </label>
              </>
            )}

            {mode === "scale" && (
              <>
                <div className="slider-heading">
                  <label className="field-label" htmlFor="percent">
                    缩放比例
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
                <p className="field-help">按同一比例缩放宽高，画面不会变形。</p>
              </>
            )}

            <LabeledSelect
              id="output"
              label="输出格式"
              value={output}
              options={OUTPUT_OPTIONS}
              onChange={setOutput}
            />

            <LabeledSelect
              id="quality"
              label="画质"
              value={quality}
              options={QUALITY_OPTIONS}
              help="画质越高，输出体积越大。音频统一转为 Opus。"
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
                <strong>文件不会离开设备</strong>
                <span>视频直接交给浏览器原生编解码器处理。</span>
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
                  正在处理 {processedCount}/{queue.items.length}
                </>
              ) : (
                <>
                  <SparkIcon />
                  开始调整画幅
                  {queue.items.length > 0 ? `（${queue.items.length}）` : ""}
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
                清空队列
              </button>
            )}
          </aside>
        </section>

        <section className="process-explainer" aria-labelledby="how-it-works">
          <div>
            <p className="section-label">工作方式</p>
            <h2 id="how-it-works">只有三步，画面由你取景。</h2>
          </div>
          <ol>
            <li>
              <span>01</span>
              <strong>读取</strong>
              <p>浏览器读取本地视频为二进制数据。</p>
            </li>
            <li>
              <span>02</span>
              <strong>取景</strong>
              <p>在画布上拖动、缩放，选好要保留的画面。</p>
            </li>
            <li>
              <span>03</span>
              <strong>导出</strong>
              <p>WebCodecs 硬件加速按取景裁切，浏览器生成临时链接下载。</p>
            </li>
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
