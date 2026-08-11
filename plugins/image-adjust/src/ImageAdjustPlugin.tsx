import { useCallback, useEffect, useRef, useState } from "react";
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
  MODE_LABELS,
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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "处理失败，请重试。";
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
    () => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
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
      setError(`${file.name}：${rejection}`);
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
      setError(errorMessage(caught));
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
          setError(errorMessage(caught));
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
  }, [loaded, settings, comparing, run, paint]);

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
          suffix: settings.mode === "blur" ? "-模糊" : "-锐化",
          extension: IMAGE_FORMATS[format].extension,
        }),
      );
    } catch (caught) {
      setError(errorMessage(caught));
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
              模糊与锐化，
              <br />
              所见即所得。
            </h1>
            <p className="hero-copy">
              拖动滑杆即时预览高斯模糊与反锐化遮罩效果，确认后按原分辨率导出。
              图片全程留在浏览器内，不会上传。
            </p>
          </div>
          <div className="hero-facts" aria-label="产品特点">
            <span>
              <BoltIcon />
              <b>实时预览</b>
              <small>Worker 内计算</small>
            </span>
            <span>
              <SparkIcon />
              <b>高斯模糊 / 锐化</b>
              <small>可分离盒式近似</small>
            </span>
            <span>
              <ShieldIcon />
              <b>无上传请求</b>
              <small>文件留在设备</small>
            </span>
          </div>
        </section>

        <section className="workspace" aria-label="图片调整工作区">
          <div className="workspace-main">
            {loaded ? (
              <div className="preview-stage">
                <canvas
                  ref={canvasRef}
                  className="preview-canvas"
                  aria-label="调整效果预览"
                />
                {rendering && (
                  <span className="preview-badge">
                    <SpinnerIcon />
                    渲染中
                  </span>
                )}
              </div>
            ) : (
              <ImageDropZone
                itemCount={0}
                accept={ACCEPT}
                multiple={false}
                title="拖入一张图片"
                hint="支持 JPG / PNG / WebP，单张最大 100 MB"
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
                    {loaded.clamped && " · 超出像素上限，导出将等比缩小"}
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
                    按住对比原图
                  </button>
                  <button type="button" className="ghost-button" onClick={reset}>
                    换一张
                  </button>
                </div>
              </div>
            )}
          </div>

          <aside className="workspace-aside" aria-label="调整参数">
            <div className="mode-switch" role="group" aria-label="调整模式">
              {(Object.keys(MODE_LABELS) as Mode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={settings.mode === mode ? "is-active" : ""}
                  onClick={() => switchMode(mode)}
                >
                  {MODE_LABELS[mode]}
                </button>
              ))}
            </div>

            {settings.mode === "blur" ? (
              <Slider
                label="模糊半径"
                unit="px"
                range={BLUR_RADIUS}
                value={settings.radius}
                onChange={(radius) => setSettings({ mode: "blur", radius })}
              />
            ) : (
              <>
                <Slider
                  label="锐化半径"
                  unit="px"
                  range={SHARPEN_RADIUS}
                  value={settings.radius}
                  onChange={(radius) => setSettings({ ...settings, radius })}
                />
                <Slider
                  label="强度"
                  range={SHARPEN_AMOUNT}
                  value={settings.amount}
                  onChange={(amount) => setSettings({ ...settings, amount })}
                />
                <Slider
                  label="阈值"
                  range={SHARPEN_THRESHOLD}
                  value={settings.threshold}
                  hint="提高阈值可避免平坦区域的噪点被放大"
                  onChange={(threshold) =>
                    setSettings({ ...settings, threshold })
                  }
                />
              </>
            )}

            <div className="field">
              <label htmlFor="adjust-format">导出格式</label>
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
                label="质量"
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
              {busy ? "处理中…" : "导出图片"}
            </button>

            <p className="aside-note">
              导出按原图分辨率重新计算，预览仅为最长边 {PREVIEW_MAX_SIDE}px
              的代理图。
            </p>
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
