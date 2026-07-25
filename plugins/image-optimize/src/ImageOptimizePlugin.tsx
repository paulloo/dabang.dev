import { useEffect, useRef, useState } from "react";
import { zipSync } from "fflate";
import { usePluginWorker } from "@repo/plugin-sdk";
import {
  buildOutputName,
  buildSummary,
  formatBytes,
  uniqueName,
  validateFile,
  type ImageDetails,
  type ProcessedResult,
  type QueueItem,
} from "./lib/image-batch";
import type { ResizeRequestPayload, ResizeResult } from "./protocol";

const DEFAULT_WIDTH = 1200;
const DEFAULT_QUALITY = 82;

export function ImageOptimizePlugin() {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [targetWidth, setTargetWidth] = useState(DEFAULT_WIDTH);
  const [quality, setQuality] = useState(DEFAULT_QUALITY);
  const [error, setError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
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
        rejected.push(`${file.name}（${reason}）`);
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
        // the widest known source, capped at DEFAULT_WIDTH to avoid upscaling.
        if (prev.length === 0) {
          const widest = accepted.reduce<number>(
            (max, item) => Math.max(max, item.sourceDimensions?.width ?? 0),
            0,
          );
          setTargetWidth(
            widest > 0 ? Math.min(widest, DEFAULT_WIDTH) : DEFAULT_WIDTH,
          );
        }
        return [...prev, ...accepted];
      });
    }

    setError(
      rejected.length > 0
        ? `已跳过 ${rejected.length} 个文件：${rejected.join("、")}`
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
    if (
      !Number.isInteger(targetWidth) ||
      targetWidth < 1 ||
      targetWidth > 8192
    ) {
      return "目标宽度必须是 1 到 8192 之间的整数。";
    }
    return null;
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
      const { bytes } = await run<ResizeRequestPayload, ResizeResult>(
        "resize",
        {
          fileBytes,
          targetWidth,
          quality,
        },
      );
      // ResizeResult#bytes is typed as plain Uint8Array (ArrayBufferLike-backed);
      // it's always allocated fresh in worker.ts, so it's safe to narrow to
      // Uint8Array<ArrayBuffer> for the DOM Blob constructor's BlobPart type.
      const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], {
        type: "image/webp",
      });
      const url = URL.createObjectURL(blob);
      const dimensions = await readImageDimensions(url);
      const result: ProcessedResult = {
        url,
        bytes,
        size: blob.size,
        filename: buildOutputName(file.name, targetWidth),
        dimensions,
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
            ? { ...item, status: "error", error: normalizeError(caughtError) }
            : item,
        ),
      );
    }
  }

  async function processQueue() {
    if (items.length === 0) {
      setError("请先选择图片。");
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

  function downloadZip() {
    const results = items
      .map((item) => item.result)
      .filter((result): result is ProcessedResult => result !== null);
    if (results.length === 0) return;

    const used = new Set<string>();
    const files: Record<string, Uint8Array> = {};
    for (const result of results) {
      const name = uniqueName(result.filename, used);
      used.add(name);
      files[name] = result.bytes;
    }
    // WebP is already compressed, so store (level 0) — smaller CPU cost, no size loss.
    const zipped = zipSync(files, { level: 0 });
    const blob = new Blob([zipped as BlobPart], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `dabang-webp-${results.length}张.zip`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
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
              商品图变轻，
              <br />
              隐私不离开电脑。
            </h1>
            <p className="hero-copy">
              使用 Rust 与 WebAssembly 在浏览器中批量缩放常用位图并转换为
              WebP。无需上传，也不依赖后端服务。
            </p>
          </div>
          <div className="hero-facts" aria-label="产品特点">
            <span>
              <BoltIcon />
              <b>本地高速处理</b>
              <small>Rust + Wasm</small>
            </span>
            <span>
              <ImageIcon />
              <b>7 种输入格式</b>
              <small>支持批量队列</small>
            </span>
            <span>
              <ShieldIcon />
              <b>无上传请求</b>
              <small>文件留在设备</small>
            </span>
          </div>
        </section>

        <section className="workspace" aria-label="图片处理工作区">
          <div className="workspace-main">
            <div
              className={`drop-zone${isDragging ? " is-dragging" : ""}${items.length > 0 ? " is-compact" : ""}`}
              onDragEnter={(event) => {
                event.preventDefault();
                setIsDragging(true);
              }}
              onDragOver={(event) => event.preventDefault()}
              onDragLeave={(event) => {
                if (
                  !event.currentTarget.contains(event.relatedTarget as Node)
                ) {
                  setIsDragging(false);
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                setIsDragging(false);
                void addFiles(event.dataTransfer.files);
              }}
            >
              <button
                className={`drop-prompt${items.length > 0 ? " compact" : ""}`}
                type="button"
                onClick={() => inputRef.current?.click()}
              >
                <span className="upload-icon">
                  <UploadIcon />
                </span>
                {items.length > 0 ? (
                  <>
                    <strong>继续添加图片</strong>
                    <span>已选 {items.length} 张 · 支持一次多选</span>
                  </>
                ) : (
                  <>
                    <strong>拖入商品图片，可一次多张</strong>
                    <span>
                      支持 JPG / PNG / BMP / WebP / GIF / TIFF / ICO，单张最大
                      100 MB
                    </span>
                    <span className="choose-button">选择图片</span>
                  </>
                )}
              </button>
              <input
                ref={inputRef}
                className="visually-hidden"
                type="file"
                multiple
                accept="image/jpeg,image/png,image/bmp,image/webp,image/gif,image/tiff,image/x-icon,image/vnd.microsoft.icon,.jpg,.jpeg,.png,.bmp,.webp,.gif,.tif,.tiff,.ico"
                onChange={(event) => {
                  void addFiles(event.target.files ?? undefined);
                  event.target.value = "";
                }}
              />
            </div>

            {error && (
              <div className="error-message" role="alert">
                {error}
              </div>
            )}

            {(summary.doneCount > 0 || summary.errorCount > 0) && (
              <div className="batch-summary" aria-live="polite">
                <div className="summary-metrics">
                  <div>
                    <span>成功</span>
                    <strong>
                      {summary.doneCount}/{items.length}
                    </strong>
                  </div>
                  <div>
                    <span>处理前</span>
                    <strong>{formatBytes(summary.totalBefore)}</strong>
                  </div>
                  <div>
                    <span>处理后</span>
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
                        ? "节省"
                        : "增加"}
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
                  onClick={downloadZip}
                  disabled={doneCount === 0 || isProcessing}
                >
                  <DownloadIcon />
                  下载全部 ZIP（{doneCount}）
                </button>
                {summary.errorCount > 0 && (
                  <p className="summary-note">
                    {summary.errorCount} 张处理失败，可单独重试。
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
                        {renderSubline(item)}
                      </span>
                    </div>
                    <div className="queue-actions">
                      {item.status === "processing" && (
                        <span className="status-chip">
                          <SpinnerIcon />
                          处理中
                        </span>
                      )}
                      {item.status === "done" && item.result && (
                        <a
                          className="icon-button"
                          href={item.result.url}
                          download={item.result.filename}
                          title="下载 WebP"
                          aria-label={`下载 ${item.result.filename}`}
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
                          title="重试"
                          aria-label="重试"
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
                          title="移除"
                          aria-label="移除"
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
              <p className="section-label">输出设置</p>
              <span className="format-badge">WEBP</span>
            </div>

            <label className="field-label" htmlFor="target-width">
              目标宽度
            </label>
            <div className="number-control">
              <input
                id="target-width"
                type="number"
                min="1"
                max="8192"
                step="1"
                value={targetWidth}
                onChange={(event) => setTargetWidth(Number(event.target.value))}
              />
              <span>px</span>
            </div>
            <p className="field-help">
              应用于队列中的每一张图，高度按各自比例自动计算。
            </p>

            <div className="slider-heading">
              <label className="field-label" htmlFor="quality">
                图片质量
              </label>
              <output htmlFor="quality">{quality}%</output>
            </div>
            <input
              id="quality"
              className="quality-slider"
              type="range"
              min="1"
              max="100"
              value={quality}
              onChange={(event) => setQuality(Number(event.target.value))}
            />
            <div className="slider-scale">
              <span>更小</span>
              <span>更清晰</span>
            </div>

            <div className="local-note">
              <LockIcon />
              <div>
                <strong>文件不会离开设备</strong>
                <span>图片字节直接交给浏览器中的 Wasm 模块。</span>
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
                  正在处理 {processedCount}/{items.length}
                </>
              ) : (
                <>
                  <SparkIcon />
                  开始处理{items.length > 0 ? `（${items.length}）` : ""}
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
                清空队列
              </button>
            )}
          </aside>
        </section>

        <section className="process-explainer" aria-labelledby="how-it-works">
          <div>
            <p className="section-label">工作方式</p>
            <h2 id="how-it-works">只有三步，没有服务器。</h2>
          </div>
          <ol>
            <li>
              <span>01</span>
              <strong>读取</strong>
              <p>浏览器读取本地文件为二进制数据。</p>
            </li>
            <li>
              <span>02</span>
              <strong>计算</strong>
              <p>Rust Wasm 逐张完成解码、缩放和编码。</p>
            </li>
            <li>
              <span>03</span>
              <strong>下载</strong>
              <p>浏览器生成临时链接供你单张或打包保存。</p>
            </li>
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

function renderSubline(item: QueueItem) {
  if (item.status === "error") {
    return item.error ?? "处理失败";
  }
  if (item.status === "processing") {
    return "处理中…";
  }
  if (item.status === "done" && item.result) {
    const savings =
      item.file.size > 0 ? (1 - item.result.size / item.file.size) * 100 : null;
    const change =
      savings === null
        ? ""
        : ` · ${savings >= 0 ? "节省" : "增加"} ${Math.abs(savings).toFixed(1)}%`;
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

function normalizeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "图片处理失败，请换一张图片重试。";
}

function LockIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <rect
        x="4"
        y="8"
        width="12"
        height="9"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path
        d="M7 8V6a3 3 0 0 1 6 0v2"
        stroke="currentColor"
        strokeWidth="1.6"
      />
    </svg>
  );
}

function UploadIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d="M12 16V5m0 0L8 9m4-4 4 4M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M10 3v9m0 0 3.5-3.5M10 12 6.5 8.5M4 14v2a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function RetryIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M15.5 6.5A6 6 0 1 0 16.5 11"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <path
        d="M16.5 3.5V7H13"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M6 6l8 8M14 6l-8 8"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

function BoltIcon() {
  return (
    <svg viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path
        d="m10.3 1.8-6 8h4l-.6 6.4 6-8h-4l.6-6.4Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ImageIcon() {
  return (
    <svg viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <rect
        x="2.2"
        y="3"
        width="13.6"
        height="12"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="m4.5 12 3-3 2.3 2.2 1.6-1.6 2.2 2.4"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <circle cx="11.8" cy="6.7" r="1.1" fill="currentColor" />
    </svg>
  );
}

function ShieldIcon() {
  return (
    <svg viewBox="0 0 18 18" fill="none" aria-hidden="true">
      <path
        d="M9 1.8 14.5 4v4.2c0 3.5-2.2 6.3-5.5 8-3.3-1.7-5.5-4.5-5.5-8V4L9 1.8Z"
        stroke="currentColor"
        strokeWidth="1.4"
      />
      <path
        d="m6.5 8.8 1.6 1.6 3.4-3.5"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SparkIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path
        d="M10 2.5c.5 3.3 2.2 5 5.5 5.5-3.3.5-5 2.2-5.5 5.5C9.5 10.2 7.8 8.5 4.5 8 7.8 7.5 9.5 5.8 10 2.5Z"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d="M15.5 12.5c.2 1.4 1 2.2 2.4 2.4-1.4.2-2.2 1-2.4 2.4-.2-1.4-1-2.2-2.4-2.4 1.4-.2 2.2-1 2.4-2.4Z"
        fill="currentColor"
      />
    </svg>
  );
}

function SpinnerIcon() {
  return (
    <svg className="spinner" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <circle
        cx="10"
        cy="10"
        r="7"
        stroke="currentColor"
        strokeOpacity=".28"
        strokeWidth="2"
      />
      <path
        d="M10 3a7 7 0 0 1 7 7"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
