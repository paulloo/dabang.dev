import { useCallback, useEffect, useRef, useState } from "react";
import { useMessages } from "@repo/i18n";
import {
  BoltIcon,
  DownloadIcon,
  IMAGE_FORMATS,
  ImageDropZone,
  ShieldIcon,
  SparkIcon,
  SpinnerIcon,
  buildOutputName,
  createFileValidator,
  downloadBlob,
  formatBytes,
  WEB_RASTER,
  type ImageFormat,
} from "@repo/image-core";
import { usePluginWorker } from "@repo/plugin-sdk";
import {
  BLUR_RADIUS,
  DEFAULT_SETTINGS,
  DEFAULT_SHARPEN,
  MODES,
  PREVIEW_MAX_SIDE,
  SHARPEN_AMOUNT,
  SHARPEN_RADIUS,
  SHARPEN_THRESHOLD,
  DEFAULT_BLUR_RADIUS,
  isNoOp,
  type AdjustSettings,
  type Mode,
  type Range,
} from "./lib/adjust-options";
import type {
  ExportPayload,
  ExportResult,
  LoadPayload,
  LoadResult,
  PreviewPayload,
  PreviewResult,
} from "./protocol";
import { describeWorkerError } from "./lib/worker-errors";
import { imageAdjustMessages, type ImageAdjustMessages } from "./messages";

const ACCEPT = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";
const PREVIEW_DEBOUNCE_MS = 80;

const validateFile = createFileValidator(WEB_RASTER);

type Loaded = {
  file: File;
  /** Untouched proxy pixels, kept for hold-to-compare. */
  original: ImageData;
  sourceWidth: number;
  sourceHeight: number;
  clamped: boolean;
};

function errorMessage(error: unknown, m: ImageAdjustMessages): string {
  return error instanceof Error
    ? describeWorkerError(error.message, m)
    : m.errors.retry;
}

function toImageData(
  bytes: Uint8Array,
  width: number,
  height: number,
): ImageData {
  // Wraps the transferred buffer rather than copying it. The cast is safe: this
  // buffer arrived through a worker transfer, which never yields SharedArrayBuffer.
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

export function ImageAdjustPlugin() {
  const m = useMessages(imageAdjustMessages);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [settings, setSettings] = useState<AdjustSettings>(DEFAULT_SETTINGS);
  const [format, setFormat] = useState<ImageFormat>("png");
  const [quality, setQuality] = useState(0.9);
  const [comparing, setComparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Monotonic request id: usePluginWorker cannot cancel an in-flight request, so
  // stale previews from a fast slider drag are discarded on arrival instead.
  const previewSeqRef = useRef(0);

  const { run } = usePluginWorker(
    () =>
      new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
  );

  const paint = useCallback((image: ImageData) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== image.width) canvas.width = image.width;
    if (canvas.height !== image.height) canvas.height = image.height;
    canvas.getContext("2d")?.putImageData(image, 0, 0);
  }, []);

  async function addFiles(files: FileList | File[] | undefined) {
    const file = (files ? Array.from(files) : [])[0];
    if (!file) return;

    const rejection = validateFile(file);
    if (rejection) {
      setError(m.rejected(file.name, rejection));
      return;
    }

    setError(null);
    setBusy(true);
    try {
      const result = await run<LoadPayload, LoadResult>("load", {
        file,
        maxSide: PREVIEW_MAX_SIDE,
      });
      const original = toImageData(result.bytes, result.width, result.height);
      // Painting here would be dropped: the canvas only mounts once `loaded` is
      // set, so canvasRef is still null on this line. The effect below does it.
      setLoaded({
        file,
        original,
        sourceWidth: result.sourceWidth,
        sourceHeight: result.sourceHeight,
        clamped: result.clamped,
      });
    } catch (caught) {
      setError(errorMessage(caught, m));
      setLoaded(null);
    } finally {
      setBusy(false);
    }
  }

  // Show the untouched image the moment it lands, rather than leaving the stage
  // empty until the first filtered frame comes back from the worker. Runs before
  // the preview effect below, which then paints over it.
  useEffect(() => {
    if (loaded) paint(loaded.original);
  }, [loaded, paint]);

  /*
   * One effect owns the canvas. Comparing and "no filter" both resolve to the
   * untouched proxy we already hold, so they paint synchronously; everything
   * else goes to the worker after a short debounce so a slider drag queues one
   * render rather than one per pointer event.
   *
   * Bumping `previewSeqRef` on every run is what makes releasing the compare button
   * safe: any preview still in flight sees a stale sequence and drops itself
   * instead of painting over the current view.
   */
  useEffect(() => {
    if (!loaded) return;

    const seq = (previewSeqRef.current += 1);

    if (comparing || isNoOp(settings)) {
      paint(loaded.original);
      return;
    }

    const timer = setTimeout(() => {
      setRendering(true);
      run<PreviewPayload, PreviewResult>("preview", { settings })
        .then((result) => {
          if (seq !== previewSeqRef.current) return; // superseded mid-flight
          paint(toImageData(result.bytes, result.width, result.height));
          setRendering(false);
        })
        .catch((caught) => {
          if (seq !== previewSeqRef.current) return;
          setError(errorMessage(caught, m));
          setRendering(false);
        });
    }, PREVIEW_DEBOUNCE_MS);

    // Clearing the badge belongs in cleanup, not in the synchronous branch
    // above: this runs before the next pass whichever branch it takes, so
    // dropping the radius back to zero cannot strand a stale "rendering" badge.
    return () => {
      clearTimeout(timer);
      setRendering(false);
    };
  }, [loaded, settings, comparing, run, paint, m]);

  async function exportImage() {
    if (!loaded) return;
    setBusy(true);
    setError(null);
    try {
      const result = await run<ExportPayload, ExportResult>("export", {
        settings,
        format,
        quality,
      });
      const blob = new Blob([result.bytes as BlobPart], {
        type: IMAGE_FORMATS[format].mime,
      });
      downloadBlob(
        blob,
        buildOutputName(loaded.file.name, {
          suffix: m.fileSuffix[settings.mode],
          extension: IMAGE_FORMATS[format].extension,
        }),
      );
    } catch (caught) {
      setError(errorMessage(caught, m));
    } finally {
      setBusy(false);
    }
  }

  function reset() {
    previewSeqRef.current += 1;
    setLoaded(null);
    setError(null);
    setSettings(DEFAULT_SETTINGS);
    void run("release", {}).catch(() => {
      /* releasing the cache is best-effort */
    });
  }

  function switchMode(mode: Mode) {
    setSettings(
      mode === "blur"
        ? { mode: "blur", radius: DEFAULT_BLUR_RADIUS }
        : { mode: "sharpen", ...DEFAULT_SHARPEN },
    );
  }

  return (
    <div className="app-shell tool-page image-tool image-adjust-tool">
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
              <b>{m.hero.facts.live.title}</b>
              <small>{m.hero.facts.live.detail}</small>
            </span>
            <span>
              <SparkIcon />
              <b>{m.hero.facts.filters.title}</b>
              <small>{m.hero.facts.filters.detail}</small>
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
            {loaded ? (
              <div className="preview-stage">
                <canvas
                  ref={canvasRef}
                  className="preview-canvas"
                  aria-label={m.previewLabel}
                />
                {rendering && (
                  <span className="preview-badge">
                    <SpinnerIcon />
                    {m.rendering}
                  </span>
                )}
              </div>
            ) : (
              <ImageDropZone
                itemCount={0}
                accept={ACCEPT}
                multiple={false}
                title={m.dropZone.title}
                hint={m.dropZone.hint}
                onFiles={addFiles}
              />
            )}

            {error && (
              <div className="error-message" role="alert">
                {error}
              </div>
            )}

            {loaded && (
              <div className="stage-bar">
                <div className="stage-meta">
                  <strong title={loaded.file.name}>{loaded.file.name}</strong>
                  <span>
                    {loaded.sourceWidth} × {loaded.sourceHeight} ·{" "}
                    {formatBytes(loaded.file.size)}
                    {loaded.clamped && m.clampedNote}
                  </span>
                </div>
                <div className="stage-actions">
                  <button
                    type="button"
                    className="ghost-button"
                    onPointerDown={() => setComparing(true)}
                    onPointerUp={() => setComparing(false)}
                    onPointerLeave={() => setComparing(false)}
                    disabled={isNoOp(settings)}
                  >
                    {m.compare}
                  </button>
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={reset}
                  >
                    {m.replace}
                  </button>
                </div>
              </div>
            )}
          </div>

          <aside className="workspace-aside" aria-label={m.asideLabel}>
            <div className="mode-switch" role="group" aria-label={m.modeLabel}>
              {MODES.map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={settings.mode === mode ? "is-active" : ""}
                  onClick={() => switchMode(mode)}
                >
                  {m.modes[mode]}
                </button>
              ))}
            </div>

            {settings.mode === "blur" ? (
              <Slider
                label={m.sliders.blurRadius}
                unit="px"
                range={BLUR_RADIUS}
                value={settings.radius}
                onChange={(radius) => setSettings({ mode: "blur", radius })}
              />
            ) : (
              <>
                <Slider
                  label={m.sliders.sharpenRadius}
                  unit="px"
                  range={SHARPEN_RADIUS}
                  value={settings.radius}
                  onChange={(radius) => setSettings({ ...settings, radius })}
                />
                <Slider
                  label={m.sliders.amount}
                  range={SHARPEN_AMOUNT}
                  value={settings.amount}
                  onChange={(amount) => setSettings({ ...settings, amount })}
                />
                <Slider
                  label={m.sliders.threshold}
                  range={SHARPEN_THRESHOLD}
                  value={settings.threshold}
                  hint={m.sliders.thresholdHint}
                  onChange={(threshold) =>
                    setSettings({ ...settings, threshold })
                  }
                />
              </>
            )}

            <div className="field">
              <label htmlFor="adjust-format">{m.exportFormat}</label>
              <select
                id="adjust-format"
                value={format}
                onChange={(event) =>
                  setFormat(event.target.value as ImageFormat)
                }
              >
                {(Object.keys(IMAGE_FORMATS) as ImageFormat[]).map((key) => (
                  <option key={key} value={key}>
                    {IMAGE_FORMATS[key].label}
                  </option>
                ))}
              </select>
            </div>

            {IMAGE_FORMATS[format].supportsQuality && (
              <Slider
                label={m.sliders.quality}
                range={{ min: 0.1, max: 1, step: 0.05 }}
                value={quality}
                onChange={setQuality}
              />
            )}

            <button
              type="button"
              className="download-all"
              onClick={exportImage}
              disabled={!loaded || busy}
            >
              {busy ? <SpinnerIcon /> : <DownloadIcon />}
              {busy ? m.processing : m.exportImage}
            </button>

            <p className="aside-note">{m.exportNote(PREVIEW_MAX_SIDE)}</p>
          </aside>
        </section>
      </main>
    </div>
  );
}

type SliderProps = {
  label: string;
  range: Range;
  value: number;
  unit?: string;
  hint?: string;
  onChange: (value: number) => void;
};

function Slider({ label, range, value, unit, hint, onChange }: SliderProps) {
  return (
    <div className="field">
      <label>
        <span>{label}</span>
        <b>
          {value}
          {unit ?? ""}
        </b>
      </label>
      <input
        type="range"
        min={range.min}
        max={range.max}
        step={range.step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      {hint && <small>{hint}</small>}
    </div>
  );
}
