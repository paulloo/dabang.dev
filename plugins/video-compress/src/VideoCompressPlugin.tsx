import { useMessages } from "@repo/i18n";
import {
  trackJobEnd,
  trackJobStart,
  usePluginId,
} from "@repo/plugin-sdk";
import { PresetBar, usePresets } from "@repo/plugin-sdk/presets";
import { useCallback, useMemo, useRef, useState } from "react";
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
  useVideoQueue,
  type ConversionOutput,
  type ConvertCallbacks,
  type QualityLevel,
  type QueueItem,
} from "@repo/video-core";
import {
  settingsError,
  toConversionRequest,
  type CompressSettings,
} from "./lib/compress-plan";
import { compressMessages } from "./messages";
import {
  DEFAULT_OPTIONS,
  MAX_WIDTH_VALUES,
  OPTIONS_VERSION,
  VIDEO_COMPRESS_PRESET_NAMESPACE,
  optionsSchema,
  type VideoCompressOptions,
} from "./options";

const ACCEPT =
  "video/mp4,video/quicktime,video/webm,video/x-msvideo,video/x-matroska,video/mpeg,.mp4,.m4v,.mov,.webm,.avi,.mkv,.mpg,.mpeg";

// Labels live in the catalog, keyed by value, so they follow the locale toggle.
const RESOLUTION_VALUES: readonly number[] = MAX_WIDTH_VALUES;

const QUALITY_VALUES: readonly QualityLevel[] = ["low", "medium", "high"];

type CompressMessages = (typeof compressMessages)["en"];

export function VideoCompressPlugin() {
  const m = useMessages(compressMessages);
  const pluginId = usePluginId() ?? "video-compress";
  const batchSizeRef = useRef(1);
  const [quality, setQuality] = useState<QualityLevel>(DEFAULT_OPTIONS.quality);
  // A 720p cap is a sensible "compress for web" default. It clamps the LONGEST
  // side and never upscales, so smaller sources are untouched.
  const [maxWidth, setMaxWidth] = useState<number>(DEFAULT_OPTIONS.maxWidth);

  const settings = useMemo<CompressSettings>(
    () => ({ quality, maxWidth }),
    [quality, maxWidth],
  );

  const presets = usePresets({
    namespace: VIDEO_COMPRESS_PRESET_NAMESPACE,
    schema: optionsSchema,
    optionsVersion: OPTIONS_VERSION,
  });
  // maxWidth is a plain number in state; the schema validates it on save.
  const presetOptions = useMemo(
    () => ({ quality, maxWidth }) as VideoCompressOptions,
    [quality, maxWidth],
  );
  const applyPreset = useCallback((options: VideoCompressOptions) => {
    setQuality(options.quality);
    setMaxWidth(options.maxWidth);
  }, []);

  const convert = useCallback(
    async (
      file: File,
      callbacks: ConvertCallbacks,
    ): Promise<ConversionOutput> => {
      const batchSize = batchSizeRef.current;
      const startedAt = trackJobStart({
        pluginId,
        jobType: "compress",
        sizeBytes: file.size,
        batchSize,
      });
      try {
        const source = await probeVideo(file);
        if (!source.canDecode) throw new Error(describeUndecodable(source));
        const request = toConversionRequest(settings, source);
        const { plan } = await pickOutputPlan(request, source, file.name);
        callbacks.onLog?.(
          m.sourceLog(
            source.width,
            source.height,
            source.codec ?? m.unknownCodec,
          ),
        );
        const output = await convertVideo(file, plan, callbacks);
        trackJobEnd({
          pluginId,
          jobType: "compress",
          sizeBytes: file.size,
          batchSize,
          outcome: "done",
          durationMs: Date.now() - startedAt,
        });
        return output;
      } catch (error) {
        trackJobEnd({
          pluginId,
          jobType: "compress",
          sizeBytes: file.size,
          batchSize,
          outcome: "error",
          durationMs: Date.now() - startedAt,
          error,
        });
        throw error;
      }
    },
    [m, pluginId, settings],
  );

  const queue = useVideoQueue({ convert, probe: probeVideo });
  batchSizeRef.current = Math.max(1, queue.items.length);

  const start = useCallback(async () => {
    const invalid = settingsError(settings);
    if (invalid) {
      queue.setError(invalid);
      return;
    }
    await queue.process();
  }, [queue, settings]);

  const processedCount = queue.items.filter(
    (item) => item.status === "done" || item.status === "error",
  ).length;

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
              <b>{m.facts.webm}</b>
              <small>VP9 / VP8 + Opus</small>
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
              renderSubline={(item) => renderSubline(item, m)}
              onRetry={(id) => void queue.retry(id)}
              onRemove={queue.removeItem}
            />

            <LogPanel
              logs={queue.logs}
              defaultOpen={queue.summary.errorCount > 0}
            />
          </div>

          <aside className="settings-panel">
            <div className="panel-heading">
              <p className="section-label">{m.settings.heading}</p>
              <span className="format-badge">WEBM</span>
            </div>

            <PresetBar
              api={presets}
              current={presetOptions}
              onApply={applyPreset}
              exportFileName="video-compress-presets.json"
            />

            <label className="field-label" htmlFor="resolution">
              {m.settings.maxResolution}
            </label>
            <select
              id="resolution"
              className="select-control"
              value={maxWidth}
              onChange={(event) => setMaxWidth(Number(event.target.value))}
            >
              {RESOLUTION_VALUES.map((value) => (
                <option key={value} value={value}>
                  {m.resolution[String(value)]}
                </option>
              ))}
            </select>
            <p className="field-help">{m.settings.resolutionHelp}</p>

            <label className="field-label" htmlFor="quality">
              {m.settings.quality}
            </label>
            <select
              id="quality"
              className="select-control"
              value={quality}
              onChange={(event) =>
                setQuality(event.target.value as QualityLevel)
              }
            >
              {QUALITY_VALUES.map((value) => (
                <option key={value} value={value}>
                  {m.quality[value]}
                </option>
              ))}
            </select>
            <p className="field-help">{m.settings.qualityHelp}</p>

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
                onClick={queue.clearAll}
                disabled={queue.isProcessing}
              >
                {m.settings.clear}
              </button>
            )}
            <p className="field-help engine-note">{m.settings.engineNote}</p>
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

function renderSubline(item: QueueItem, m: CompressMessages) {
  const s = m.subline;
  if (item.status === "error") return item.error ?? s.failed;
  if (item.status === "probing") return s.probing;
  if (item.status === "processing") {
    // Before the first progress event we're still probing/configuring the codecs.
    return item.progress > 0 ? s.encoding : s.preparing;
  }
  if (item.status === "done" && item.result) {
    const savings =
      item.file.size > 0 ? (1 - item.result.size / item.file.size) * 100 : null;
    const change =
      savings === null
        ? ""
        : ` · ${s.change(savings >= 0, Math.abs(savings).toFixed(1))}`;
    return `${formatBytes(item.file.size)} → ${formatBytes(item.result.size)}${change}`;
  }
  return formatBytes(item.file.size);
}
