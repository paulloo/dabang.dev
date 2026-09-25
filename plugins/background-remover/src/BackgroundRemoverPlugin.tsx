import { useEffect, useRef, useState } from "react";
import { useLocale, useMessages, type Locale } from "@repo/i18n";
import { downloadZip } from "@repo/image-core";
import {
  capabilityText,
  clearModel,
  detectBackend,
  fetchModel,
  getCacheStatus,
  type CacheStatus,
  type CapabilityReport,
} from "@repo/model-core";
import { usePluginWorker } from "@repo/plugin-sdk";
import { ISNET_ASSET } from "./config";
import { BG_ERRORS } from "./errors";
import {
  buildOutputName,
  buildSummary,
  validateFile,
  type QueueItem,
} from "./lib/batch";
import { composite, normalizeMask, type Background } from "./lib/postprocess";
import {
  bgMessages,
  describeError,
  describeSkipped,
  type BgMessages,
  type SkippedFile,
} from "./messages";
import type {
  InitPayload,
  InitResult,
  SegmentPayload,
  SegmentResult,
} from "./protocol";

// Errors are stored as raw codes/messages and translated at render time.
type OpError =
  | { kind: "skipped"; files: readonly SkippedFile[] }
  | { kind: "error"; message: string };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : BG_ERRORS.processingFailed;
}

function capabilityNote(
  capability: CapabilityReport & { ok: true },
  gpuFallback: string | null,
  m: BgMessages,
  locale: Locale,
): string | null {
  if (gpuFallback !== null)
    return m.gpuFallback(gpuFallback || m.unknownReason);
  if (capability.noteCode) return capabilityText(capability.noteCode, locale);
  return capability.note;
}

function resizeMask(
  mask: Uint8ClampedArray,
  size: number,
  width: number,
  height: number,
): Uint8ClampedArray {
  const source = new OffscreenCanvas(size, size);
  const sourceContext = source.getContext("2d", { willReadFrequently: true });
  const target = new OffscreenCanvas(width, height);
  const targetContext = target.getContext("2d", { willReadFrequently: true });
  if (!sourceContext || !targetContext)
    throw new Error(BG_ERRORS.canvasUnsupported);
  const rgba = new Uint8ClampedArray(size * size * 4);
  for (let index = 0; index < mask.length; index += 1) {
    rgba[index * 4] = rgba[index * 4 + 1] = rgba[index * 4 + 2] = mask[index];
    rgba[index * 4 + 3] = 255;
  }
  sourceContext.putImageData(
    new ImageData(Uint8ClampedArray.from(rgba), size, size),
    0,
    0,
  );
  targetContext.imageSmoothingEnabled = true;
  targetContext.imageSmoothingQuality = "high";
  targetContext.drawImage(source, 0, 0, width, height);
  const resized = targetContext.getImageData(0, 0, width, height).data;
  return Uint8ClampedArray.from(
    { length: width * height },
    (_, index) => resized[index * 4],
  );
}

async function decode(
  file: File,
): Promise<{ rgba: Uint8ClampedArray; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error(BG_ERRORS.canvasUnsupported);
    context.drawImage(bitmap, 0, 0);
    return {
      rgba: context.getImageData(0, 0, bitmap.width, bitmap.height).data,
      width: bitmap.width,
      height: bitmap.height,
    };
  } finally {
    bitmap.close();
  }
}

async function encode(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  type: "image/png" | "image/jpeg",
): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  if (!context) throw new Error(BG_ERRORS.canvasUnsupported);
  context.putImageData(
    new ImageData(Uint8ClampedArray.from(rgba), width, height),
    0,
    0,
  );
  return canvas.convertToBlob({
    type,
    quality: type === "image/jpeg" ? 0.92 : undefined,
  });
}

export function BackgroundRemoverPlugin() {
  const m = useMessages(bgMessages);
  const locale = useLocale();
  const [capability, setCapability] = useState<CapabilityReport | null>(null);
  // Raw WebGPU session error when the worker fell back to CPU; "" = no detail.
  const [gpuFallback, setGpuFallback] = useState<string | null>(null);
  const [cacheStatus, setCacheStatus] = useState<CacheStatus>("checking");
  const [progress, setProgress] = useState<{
    received: number;
    total: number | null;
  } | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [items, setItems] = useState<QueueItem[]>([]);
  const [background, setBackground] = useState<Background>({
    kind: "transparent",
  });
  const [outputFormat, setOutputFormat] = useState<"png" | "jpg">("png");
  const [busy, setBusy] = useState(false);
  const [opError, setOpError] = useState<OpError | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const { run } = usePluginWorker(
    () =>
      new Worker(new URL("./segment.worker.ts", import.meta.url), {
        type: "module",
      }),
  );

  useEffect(() => {
    let live = true;
    void Promise.all([detectBackend(), getCacheStatus(ISNET_ASSET)]).then(
      ([report, status]) => {
        if (live) {
          setCapability(report);
          setCacheStatus(status);
        }
      },
    );
    return () => {
      live = false;
      abortRef.current?.abort();
      for (const item of itemsRef.current) {
        URL.revokeObjectURL(item.sourceUrl);
        if (item.result) URL.revokeObjectURL(item.result.url);
      }
    };
  }, []);

  function patch(id: string, values: Partial<QueueItem>): void {
    setItems((current) =>
      current.map((item) => (item.id === id ? { ...item, ...values } : item)),
    );
  }

  function addFiles(files: FileList | null): void {
    const accepted: QueueItem[] = [];
    const rejected: SkippedFile[] = [];
    for (const file of files ? Array.from(files) : []) {
      const error = validateFile(file);
      if (error) rejected.push({ name: file.name, reason: error });
      else
        accepted.push({
          id: crypto.randomUUID(),
          file,
          sourceUrl: URL.createObjectURL(file),
          status: "ready",
          result: null,
          error: null,
        });
    }
    setItems((current) => [...current, ...accepted]);
    setOpError(rejected.length ? { kind: "skipped", files: rejected } : null);
  }

  async function loadModel(): Promise<void> {
    if (!capability?.ok)
      throw new Error(capability?.reason ?? BG_ERRORS.capabilityPending);
    if (sessionReady) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setOpError(null);
    try {
      const modelBytes = await fetchModel(
        ISNET_ASSET,
        (received, total) => setProgress({ received, total }),
        { signal: controller.signal },
      );
      setCacheStatus("cached");
      const result = await run<InitPayload, InitResult>(
        "init",
        { modelBytes, backend: capability.backend },
        undefined,
        [modelBytes],
      );
      setCapability({ ...capability, backend: result.backend });
      setGpuFallback(
        result.backend === "wasm" && capability.backend === "webgpu"
          ? (result.fallbackReason ?? "")
          : null,
      );
      setSessionReady(true);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        setOpError({ kind: "error", message: errorMessage(error) });
      throw error;
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  }

  async function processAll(): Promise<void> {
    const targets = itemsRef.current.filter(
      ({ status }) => status !== "processing",
    );
    if (!targets.length) return;
    try {
      await loadModel();
    } catch {
      return;
    }
    setBusy(true);
    setOpError(null);
    for (const item of targets) {
      patch(item.id, { status: "processing", error: null });
      try {
        const source = await decode(item.file);
        const transferable = source.rgba.slice().buffer;
        const result = await run<SegmentPayload, SegmentResult>(
          "segment",
          { rgba: transferable, width: source.width, height: source.height },
          undefined,
          [transferable],
        );
        const mask = resizeMask(
          normalizeMask(result.output, result.size),
          result.size,
          source.width,
          source.height,
        );
        const pixels = composite(
          source.rgba,
          mask,
          source.width,
          source.height,
          background,
        );
        const ext = background.kind === "transparent" ? "png" : outputFormat;
        const blob = await encode(
          pixels,
          source.width,
          source.height,
          ext === "jpg" ? "image/jpeg" : "image/png",
        );
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const previous = itemsRef.current.find(
          ({ id }) => id === item.id,
        )?.result;
        if (previous) URL.revokeObjectURL(previous.url);
        patch(item.id, {
          status: "done",
          result: {
            url: URL.createObjectURL(blob),
            size: blob.size,
            bytes,
            name: buildOutputName(item.file.name, ext, m.outputSuffix),
          },
        });
      } catch (error) {
        patch(item.id, { status: "error", error: errorMessage(error) });
      }
    }
    setBusy(false);
  }

  function remove(id: string): void {
    const item = itemsRef.current.find((entry) => entry.id === id);
    if (item) {
      URL.revokeObjectURL(item.sourceUrl);
      if (item.result) URL.revokeObjectURL(item.result.url);
    }
    setItems((current) => current.filter((entry) => entry.id !== id));
  }

  function downloadAll(): void {
    downloadZip(
      items
        .filter((item) => item.result)
        .map((item) => ({
          filename: item.result!.name,
          bytes: item.result!.bytes,
        })),
      m.zipName,
    );
  }

  const summary = buildSummary(items);
  const percent = progress?.total
    ? Math.round((progress.received / progress.total) * 100)
    : null;
  const modelSize = Math.round(ISNET_ASSET.sizeBytes / 1024 / 1024);
  const note = capability?.ok
    ? capabilityNote(capability, gpuFallback, m, locale)
    : null;
  const opErrorText = !opError
    ? null
    : opError.kind === "skipped"
      ? describeSkipped(opError.files, m, locale)
      : describeError(opError.message, m, locale);

  return (
    <div className="app-shell tool-page bg-tool">
      <header className="bg-hero">
        <p>LOCAL WEBGPU IMAGE TOOL</p>
        <h1>{m.heroTitle}</h1>
        <span>{m.heroBody(modelSize)}</span>
      </header>
      <main className="bg-workspace">
        <section className="model-panel" aria-live="polite">
          <div>
            <small>{m.segmentationModel}</small>
            <b>{ISNET_ASSET.label}</b>
            <span>
              {cacheStatus === "cached"
                ? m.cache.cached
                : cacheStatus === "missing"
                  ? m.cache.missing
                  : m.cache.checking}
            </span>
          </div>
          {capability?.ok && (
            <p className={note ? "warning" : "ok"}>{note ?? m.webGpuOk}</p>
          )}
          {capability && !capability.ok && (
            <p className="error" role="alert">
              {capability.reasonCode
                ? capabilityText(capability.reasonCode, locale)
                : capability.reason}
            </p>
          )}
          {progress && busy && (
            <div
              className="model-progress"
              role="progressbar"
              aria-valuenow={percent ?? undefined}
            >
              <i style={{ width: `${percent ?? 100}%` }} />
              <span>
                {percent === null
                  ? `${Math.round(progress.received / 1024 / 1024)} MB`
                  : `${percent}%`}
              </span>
            </div>
          )}
          <div className="model-actions">
            {!sessionReady && (
              <button
                type="button"
                disabled={busy || !capability?.ok}
                onClick={() => void loadModel().catch(() => undefined)}
              >
                {cacheStatus === "cached" ? m.loadCached : m.downloadAndLoad}
              </button>
            )}
            {busy && abortRef.current && (
              <button type="button" onClick={() => abortRef.current?.abort()}>
                {m.cancelDownload}
              </button>
            )}
            {cacheStatus === "cached" && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void clearModel(ISNET_ASSET).then(() => {
                    setCacheStatus("missing");
                    setSessionReady(false);
                  })
                }
              >
                {m.clearModel}
              </button>
            )}
          </div>
        </section>

        <button
          className="bg-dropzone"
          type="button"
          disabled={!capability?.ok}
          onClick={() => inputRef.current?.click()}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            event.preventDefault();
            addFiles(event.dataTransfer.files);
          }}
        >
          <b>{m.dropTitle}</b>
          <span>{m.dropHint}</span>
        </button>
        <input
          ref={inputRef}
          hidden
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          onChange={(event) => {
            addFiles(event.target.files);
            event.target.value = "";
          }}
        />

        {items.length > 0 && (
          <ul className="bg-list">
            {items.map((item) => (
              <li key={item.id}>
                <div className="preview-pair">
                  <img src={item.sourceUrl} alt={m.original} />
                  {item.result ? (
                    <img src={item.result.url} alt={m.result} />
                  ) : (
                    <span>
                      {item.status === "processing" ? m.processing : m.waiting}
                    </span>
                  )}
                </div>
                <div>
                  <b>{item.file.name}</b>
                  <small>
                    {(item.error && describeError(item.error, m, locale)) ??
                      (item.result
                        ? `${(item.result.size / 1024).toFixed(0)} KB`
                        : item.status === "ready"
                          ? m.pending
                          : item.status)}
                  </small>
                </div>
                {item.result && (
                  <a href={item.result.url} download={item.result.name}>
                    {m.download}
                  </a>
                )}
                <button
                  type="button"
                  aria-label={m.remove(item.file.name)}
                  disabled={item.status === "processing"}
                  onClick={() => remove(item.id)}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}

        <section className="output-panel">
          <fieldset>
            <legend>{m.background}</legend>
            <label>
              <input
                type="radio"
                checked={background.kind === "transparent"}
                onChange={() => {
                  setBackground({ kind: "transparent" });
                  setOutputFormat("png");
                }}
              />{" "}
              {m.transparent}
            </label>
            <label>
              <input
                type="radio"
                checked={background.kind === "color"}
                onChange={() =>
                  setBackground({ kind: "color", hex: "#ffffff" })
                }
              />{" "}
              {m.solid}
            </label>
            {background.kind === "color" && (
              <input
                type="color"
                aria-label={m.backgroundColor}
                value={background.hex}
                onChange={(event) =>
                  setBackground({ kind: "color", hex: event.target.value })
                }
              />
            )}
          </fieldset>
          {background.kind === "color" && (
            <fieldset>
              <legend>{m.format}</legend>
              <label>
                <input
                  type="radio"
                  checked={outputFormat === "png"}
                  onChange={() => setOutputFormat("png")}
                />{" "}
                PNG
              </label>
              <label>
                <input
                  type="radio"
                  checked={outputFormat === "jpg"}
                  onChange={() => setOutputFormat("jpg")}
                />{" "}
                JPEG
              </label>
            </fieldset>
          )}
        </section>

        <div className="bg-actionbar">
          <button
            type="button"
            disabled={busy || items.length === 0 || !capability?.ok}
            onClick={() => void processAll()}
          >
            {busy ? m.processing : m.start(items.length)}
          </button>
          {summary.doneCount > 1 && (
            <button type="button" disabled={busy} onClick={downloadAll}>
              {m.downloadZip(summary.doneCount)}
            </button>
          )}
          {opErrorText && <p role="alert">{opErrorText}</p>}
        </div>
      </main>
    </div>
  );
}
