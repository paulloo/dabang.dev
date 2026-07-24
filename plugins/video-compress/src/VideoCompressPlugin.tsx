import { useEffect, useRef, useState } from "react";
import {
  buildSummary,
  formatBytes,
  settingsError,
  validateFile,
  type CompressedResult,
  type CompressSettings,
  type QualityLevel,
  type QueueItem,
} from "./lib/video-batch";
import { compressFile } from "./lib/webcodecs-client";

const RESOLUTION_OPTIONS: ReadonlyArray<{ label: string; value: number }> = [
  { label: "原始分辨率", value: 0 },
  { label: "1080p (最长边 1920)", value: 1920 },
  { label: "720p (最长边 1280)", value: 1280 },
  { label: "480p (最长边 854)", value: 854 },
  { label: "360p (最长边 640)", value: 640 },
];

const QUALITY_OPTIONS: ReadonlyArray<{ label: string; value: QualityLevel }> = [
  { label: "更小体积", value: "low" },
  { label: "均衡", value: "medium" },
  { label: "更高画质", value: "high" },
];

export function VideoCompressPlugin() {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [quality, setQuality] = useState<QualityLevel>("medium");
  // A 720p cap is a sensible "compress for web" default. It clamps the LONGEST
  // side and never upscales, so smaller sources are untouched.
  const [maxWidth, setMaxWidth] = useState(1280);
  const [error, setError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        if (item.result) URL.revokeObjectURL(item.result.url);
      }
    };
  }, []);

  function addFiles(fileList: FileList | File[] | undefined) {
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
      accepted.push({
        id: crypto.randomUUID(),
        file,
        status: "pending",
        progress: 0,
        result: null,
        error: null,
      });
    }

    if (accepted.length > 0) {
      setItems((prev) => [...prev, ...accepted]);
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
      if (target?.result) URL.revokeObjectURL(target.result.url);
      return prev.filter((item) => item.id !== id);
    });
  }

  function clearAll() {
    setItems((prev) => {
      for (const item of prev) {
        if (item.result) URL.revokeObjectURL(item.result.url);
      }
      return [];
    });
    setError(null);
  }

  function currentSettings(): CompressSettings {
    return { quality, maxWidth };
  }

  async function processItem(id: string, file: File) {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, status: "processing", progress: 0, error: null }
          : item,
      ),
    );
    const startedAt = performance.now();
    try {
      const { bytes, filename } = await compressFile(file, currentSettings(), {
        onProgress: (ratio) =>
          setItems((prev) =>
            prev.map((item) =>
              item.id === id ? { ...item, progress: ratio } : item,
            ),
          ),
        onLog: (line) => setLogs((prev) => [...prev, line].slice(-500)),
      });
      const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], {
        type: "video/webm",
      });
      const url = URL.createObjectURL(blob);
      const result: CompressedResult = {
        url,
        bytes,
        size: blob.size,
        filename,
        durationMs: performance.now() - startedAt,
      };
      setItems((prev) =>
        prev.map((item) => {
          if (item.id !== id) return item;
          if (item.result) URL.revokeObjectURL(item.result.url); // retry: drop old URL
          return { ...item, status: "done", progress: 1, result, error: null };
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
      setError("请先选择视频。");
      return;
    }
    const invalid = settingsError(currentSettings());
    if (invalid) {
      setError(invalid);
      return;
    }

    setError(null);
    setLogs([]);
    setIsProcessing(true);
    try {
      const snapshot = items
        .filter((item) => item.status !== "done")
        .map((item) => ({ id: item.id, file: item.file }));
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
    const invalid = settingsError(currentSettings());
    if (invalid) {
      setError(invalid);
      return;
    }
    setError(null);
    setLogs([]);
    setIsProcessing(true);
    try {
      await processItem(id, target.file);
    } finally {
      setIsProcessing(false);
    }
  }

  const summary = buildSummary(items);
  const processedCount = items.filter(
    (item) => item.status === "done" || item.status === "error",
  ).length;

  return (
    <div className="app-shell">
      <header className="site-header">
        <a className="brand" href="#top" aria-label="Dabang Local Video 首页">
          <span className="brand-mark" aria-hidden="true">
            <LogoIcon />
          </span>
          <span>Dabang Local Video</span>
        </a>
        <div className="privacy-chip">
          <LockIcon />
          100% 浏览器本地处理
        </div>
      </header>

      <main id="top">
        <section className="hero">
          <p className="eyebrow">LOCAL-FIRST VIDEO TOOL</p>
          <h1>
            视频变小，
            <br />
            隐私不离开电脑。
          </h1>
          <p className="hero-copy">
            使用浏览器原生 WebCodecs
            硬件加速编码，把视频压缩并转换为适合网页播放的 WebM（VP9/VP8 +
            Opus）。 文件不经过上传，也不依赖后端服务。
          </p>
          <div className="hero-facts" aria-label="产品特点">
            <span>
              <BoltIcon />
              硬件加速
            </span>
            <span>
              <FilmIcon />转 WebM 格式
            </span>
            <span>
              <ShieldIcon />
              无上传请求
            </span>
          </div>
        </section>

        <section className="workspace" aria-label="视频处理工作区">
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
                addFiles(event.dataTransfer.files);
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
                    <strong>继续添加视频</strong>
                    <span>已选 {items.length} 个 · 支持一次多选</span>
                  </>
                ) : (
                  <>
                    <strong>拖入视频，可一次多个</strong>
                    <span>
                      支持 MP4 / MOV / MKV / WebM / AVI 等，单个最大 2 GB ·
                      由浏览器解码能力决定
                    </span>
                    <span className="choose-button">选择视频</span>
                  </>
                )}
              </button>
              <input
                ref={inputRef}
                className="visually-hidden"
                type="file"
                multiple
                accept="video/mp4,video/quicktime,video/webm,video/x-msvideo,video/x-matroska,video/mpeg,.mp4,.m4v,.mov,.webm,.avi,.mkv,.mpg,.mpeg"
                onChange={(event) => {
                  addFiles(event.target.files ?? undefined);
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
                {summary.errorCount > 0 && (
                  <p className="summary-note">
                    {summary.errorCount} 个处理失败，可单独重试。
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
                      <FilmIcon />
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
                      {item.status === "processing" && (
                        <div
                          className="progress-track"
                          role="progressbar"
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={Math.round(item.progress * 100)}
                        >
                          <div
                            className="progress-fill"
                            style={{
                              width: `${Math.round(item.progress * 100)}%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                    <div className="queue-actions">
                      {item.status === "processing" && (
                        <span className="status-chip">
                          <SpinnerIcon />
                          {Math.round(item.progress * 100)}%
                        </span>
                      )}
                      {item.status === "done" && item.result && (
                        <a
                          className="icon-button"
                          href={item.result.url}
                          download={item.result.filename}
                          title="下载 WebM"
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

            {logs.length > 0 && (
              <details className="log-panel" open={summary.errorCount > 0}>
                <summary>转换详情（{logs.length} 条）</summary>
                <pre>{logs.join("\n")}</pre>
              </details>
            )}
          </div>

          <aside className="settings-panel">
            <div className="panel-heading">
              <p className="section-label">输出设置</p>
              <span className="format-badge">WEBM</span>
            </div>

            <label className="field-label" htmlFor="resolution">
              最大分辨率
            </label>
            <select
              id="resolution"
              className="select-control"
              value={maxWidth}
              onChange={(event) => setMaxWidth(Number(event.target.value))}
            >
              {RESOLUTION_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <p className="field-help">
              仅在源视频更大时缩小，绝不放大，高度按比例自动计算。
            </p>

            <label className="field-label" htmlFor="quality">
              画质
            </label>
            <select
              id="quality"
              className="select-control"
              value={quality}
              onChange={(event) =>
                setQuality(event.target.value as QualityLevel)
              }
            >
              {QUALITY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <p className="field-help">
              画质越高，输出体积越大。音频统一转为 Opus。
            </p>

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
                  开始压缩{items.length > 0 ? `（${items.length}）` : ""}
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
            <p className="field-help engine-note">
              使用浏览器原生
              WebCodecs，无需下载编码器，通常有硬件加速。能否处理某个编码（如
              HEVC/H.265）取决于你的浏览器与系统支持，不支持时会明确提示。
            </p>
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
              <p>浏览器读取本地视频为二进制数据。</p>
            </li>
            <li>
              <span>02</span>
              <strong>编码</strong>
              <p>WebCodecs 硬件加速转码为 WebM。</p>
            </li>
            <li>
              <span>03</span>
              <strong>下载</strong>
              <p>浏览器生成临时链接供你逐个保存。</p>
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

function renderSubline(item: QueueItem) {
  if (item.status === "error") {
    return item.error ?? "处理失败";
  }
  if (item.status === "processing") {
    // Before the first progress event we're still probing/configuring the codecs.
    return item.progress > 0 ? "编码中…" : "准备编码器…";
  }
  if (item.status === "done" && item.result) {
    const savings =
      item.file.size > 0 ? (1 - item.result.size / item.file.size) * 100 : null;
    const change =
      savings === null
        ? ""
        : ` · ${savings >= 0 ? "节省" : "增加"} ${Math.abs(savings).toFixed(1)}%`;
    return `${formatBytes(item.file.size)} → ${formatBytes(item.result.size)}${change}`;
  }
  return formatBytes(item.file.size);
}

function normalizeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "视频处理失败，请更换文件重试。";
}

type IconProps = { className?: string };

function LogoIcon({ className }: IconProps) {
  return (
    <svg
      className={className}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
    >
      <rect
        x="4"
        y="6.5"
        width="20"
        height="15"
        rx="3"
        stroke="currentColor"
        strokeWidth="2.2"
      />
      <path d="m12 11 5 3-5 3v-6Z" fill="currentColor" />
    </svg>
  );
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

function FilmIcon() {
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
        d="M6 3v12M12 3v12M2.2 7h3.8M2.2 11h3.8M12 7h3.8M12 11h3.8"
        stroke="currentColor"
        strokeWidth="1.2"
      />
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
