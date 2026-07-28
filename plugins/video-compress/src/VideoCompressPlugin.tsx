import { useCallback, useMemo, useState } from "react";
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

const ACCEPT =
  "video/mp4,video/quicktime,video/webm,video/x-msvideo,video/x-matroska,video/mpeg,.mp4,.m4v,.mov,.webm,.avi,.mkv,.mpg,.mpeg";

const DROP_HINT =
  "支持 MP4 / MOV / MKV / WebM / AVI 等，单个最大 2 GB · 由浏览器解码能力决定";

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
  const [quality, setQuality] = useState<QualityLevel>("medium");
  // A 720p cap is a sensible "compress for web" default. It clamps the LONGEST
  // side and never upscales, so smaller sources are untouched.
  const [maxWidth, setMaxWidth] = useState(1280);

  const settings = useMemo<CompressSettings>(
    () => ({ quality, maxWidth }),
    [quality, maxWidth],
  );

  const convert = useCallback(
    async (
      file: File,
      callbacks: ConvertCallbacks,
    ): Promise<ConversionOutput> => {
      const source = await probeVideo(file);
      if (!source.canDecode) throw new Error(describeUndecodable(source));
      const request = toConversionRequest(settings, source);
      const { plan } = await pickOutputPlan(request, source, file.name);
      callbacks.onLog?.(
        `源：${source.width}×${source.height}（${source.codec ?? "未知"}）`,
      );
      return convertVideo(file, plan, callbacks);
    },
    [settings],
  );

  const queue = useVideoQueue({ convert, probe: probeVideo });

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
              视频变小，
              <br />
              隐私不离开电脑。
            </h1>
            <p className="hero-copy">
              使用浏览器原生 WebCodecs 硬件加速编码，把视频转换为适合网页播放的
              WebM。无需上传，也不依赖后端服务。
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
              <b>转 WebM 格式</b>
              <small>VP9 / VP8 + Opus</small>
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
              downloadTitle="下载 WebM"
              renderSubline={renderSubline}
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
                  开始压缩
                  {queue.items.length > 0 ? `（${queue.items.length}）` : ""}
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
  if (item.status === "error") return item.error ?? "处理失败";
  if (item.status === "probing") return "读取视频信息…";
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
