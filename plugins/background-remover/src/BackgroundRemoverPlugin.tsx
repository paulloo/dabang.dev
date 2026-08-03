import { useEffect, useRef, useState } from "react";
import { zipSync } from "fflate";
import { usePluginWorker } from "@repo/plugin-sdk";
import {
  MODEL_LABEL,
  MODEL_SHA256,
  MODEL_SIZE_BYTES,
  MODEL_URL,
} from "./config";
import {
  buildOutputName,
  buildSummary,
  validateFile,
  type QueueItem,
} from "./lib/batch";
import { detectBackend, type CapabilityReport } from "./lib/capability";
import {
  clearModelCache,
  fetchModel,
  getCacheStatus,
  type CacheStatus,
} from "./lib/model-cache";
import { composite, normalizeMask, type Background } from "./lib/postprocess";
import type {
  InitPayload,
  InitResult,
  SegmentPayload,
  SegmentResult,
} from "./protocol";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "处理失败，请重试。";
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
    throw new Error("当前浏览器不支持图片处理画布");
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
    if (!context) throw new Error("当前浏览器不支持图片处理画布");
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
  if (!context) throw new Error("当前浏览器不支持图片处理画布");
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
  const [capability, setCapability] = useState<CapabilityReport | null>(null);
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
  const [opError, setOpError] = useState<string | null>(null);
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
    void Promise.all([detectBackend(), getCacheStatus(MODEL_URL)]).then(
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
    const rejected: string[] = [];
    for (const file of files ? Array.from(files) : []) {
      const error = validateFile(file);
      if (error) rejected.push(`${file.name}（${error}）`);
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
    setOpError(rejected.length ? `已跳过：${rejected.join("、")}` : null);
  }

  async function loadModel(): Promise<void> {
    if (!capability?.ok)
      throw new Error(capability?.reason ?? "正在检测设备能力");
    if (sessionReady) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);
    setOpError(null);
    try {
      const modelBytes = await fetchModel(
        MODEL_URL,
        MODEL_SHA256,
        (received, total) => setProgress({ received, total }),
        controller.signal,
      );
      setCacheStatus("cached");
      const result = await run<InitPayload, InitResult>(
        "init",
        { modelBytes, backend: capability.backend },
        undefined,
        [modelBytes],
      );
      setCapability({
        ok: true,
        backend: result.backend,
        note:
          result.backend === "wasm" && capability.backend === "webgpu"
            ? `WebGPU 无法运行该模型，已回退到 CPU 模式，处理会明显变慢。原因：${result.fallbackReason ?? "未知"}`
            : capability.note,
      });
      setSessionReady(true);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError"))
        setOpError(errorMessage(error));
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
            name: buildOutputName(item.file.name, ext),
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

  function downloadZip(): void {
    const entries: Record<string, Uint8Array> = {};
    for (const item of items) {
      if (!item.result) continue;
      const dot = item.result.name.lastIndexOf(".");
      const base = item.result.name.slice(0, dot);
      const extension = item.result.name.slice(dot);
      let name = item.result.name;
      let index = 2;
      while (entries[name]) name = `${base}-${index++}${extension}`;
      entries[name] = item.result.bytes;
    }
    const bytes = zipSync(entries, { level: 0 });
    const url = URL.createObjectURL(
      new Blob([bytes as Uint8Array<ArrayBuffer>], { type: "application/zip" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "抠图结果.zip";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  const summary = buildSummary(items);
  const percent = progress?.total
    ? Math.round((progress.received / progress.total) * 100)
    : null;
  const modelSize = Math.round(MODEL_SIZE_BYTES / 1024 / 1024);

  return (
    <div className="app-shell tool-page bg-tool">
      <header className="bg-hero">
        <p>LOCAL WEBGPU IMAGE TOOL</p>
        <h1>本地抠图，图片不上传</h1>
        <span>
          仅首次下载约 {modelSize} MB 模型；之后可离线处理透明图与电商白底图。
        </span>
      </header>
      <main className="bg-workspace">
        <section className="model-panel" aria-live="polite">
          <div>
            <small>分割模型</small>
            <b>{MODEL_LABEL}</b>
            <span>
              {cacheStatus === "cached"
                ? "已缓存"
                : cacheStatus === "missing"
                  ? "未下载"
                  : "检查中"}
            </span>
          </div>
          {capability?.ok && (
            <p className={capability.note ? "warning" : "ok"}>
              {capability.note ?? "WebGPU 可用，推理在显卡中运行。"}
            </p>
          )}
          {capability && !capability.ok && (
            <p className="error" role="alert">
              {capability.reason}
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
                {cacheStatus === "cached" ? "加载本地模型" : "下载并加载模型"}
              </button>
            )}
            {busy && abortRef.current && (
              <button type="button" onClick={() => abortRef.current?.abort()}>
                取消下载
              </button>
            )}
            {cacheStatus === "cached" && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  void clearModelCache(MODEL_URL).then(() => {
                    setCacheStatus("missing");
                    setSessionReady(false);
                  })
                }
              >
                清除已下载模型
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
          <b>拖入或选择图片</b>
          <span>JPEG · PNG · WebP，支持批量</span>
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
                  <img src={item.sourceUrl} alt="原图" />
                  {item.result ? (
                    <img src={item.result.url} alt="抠图结果" />
                  ) : (
                    <span>
                      {item.status === "processing" ? "处理中…" : "等待处理"}
                    </span>
                  )}
                </div>
                <div>
                  <b>{item.file.name}</b>
                  <small>
                    {item.error ??
                      (item.result
                        ? `${(item.result.size / 1024).toFixed(0)} KB`
                        : item.status === "ready"
                          ? "待处理"
                          : item.status)}
                  </small>
                </div>
                {item.result && (
                  <a href={item.result.url} download={item.result.name}>
                    下载
                  </a>
                )}
                <button
                  type="button"
                  aria-label={`移除 ${item.file.name}`}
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
            <legend>背景</legend>
            <label>
              <input
                type="radio"
                checked={background.kind === "transparent"}
                onChange={() => {
                  setBackground({ kind: "transparent" });
                  setOutputFormat("png");
                }}
              />{" "}
              透明
            </label>
            <label>
              <input
                type="radio"
                checked={background.kind === "color"}
                onChange={() =>
                  setBackground({ kind: "color", hex: "#ffffff" })
                }
              />{" "}
              纯色
            </label>
            {background.kind === "color" && (
              <input
                type="color"
                aria-label="背景颜色"
                value={background.hex}
                onChange={(event) =>
                  setBackground({ kind: "color", hex: event.target.value })
                }
              />
            )}
          </fieldset>
          {background.kind === "color" && (
            <fieldset>
              <legend>格式</legend>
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
            {busy ? "处理中…" : `开始抠图 (${items.length})`}
          </button>
          {summary.doneCount > 1 && (
            <button type="button" disabled={busy} onClick={downloadZip}>
              下载 ZIP ({summary.doneCount})
            </button>
          )}
          {opError && <p role="alert">{opError}</p>}
        </div>
      </main>
    </div>
  );
}
