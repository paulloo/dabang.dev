import { useEffect, useRef, useState } from "react";
import { zipSync } from "fflate";
import { usePluginWorker } from "@repo/plugin-sdk";
import { readMetadata, type MetadataReport } from "./lib/metadata";
import {
  buildOutputName,
  buildSummary,
  validateFile,
  type QueueItem,
} from "./lib/privacy-batch";
import type { StripRequestPayload, StripResult } from "./protocol";

// De-dupes a proposed zip entry name against names already used in this zip,
// appending a numeric suffix before the extension on collision (e.g.
// "IMG_0001-clean.jpg" -> "IMG_0001-clean-2.jpg" -> "IMG_0001-clean-3.jpg").
function uniqueZipEntryName(name: string, used: ReadonlySet<string>): string {
  if (!used.has(name)) return name;
  const dot = name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  let counter = 2;
  let candidate = `${base}-${counter}${ext}`;
  while (used.has(candidate)) {
    counter += 1;
    candidate = `${base}-${counter}${ext}`;
  }
  return candidate;
}

// Renders a raw metadata value for the expandable field list; keeps the
// contract simple (no per-type formatting) since these are debug-facing.
function formatRawValue(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

type RiskPill = { cls: string; label: string };

// The risk pill is the signature moment: it names, in the user's terms, what
// the file is leaking. An unreadable file is presented calmly (not an error) —
// stripping still produces a guaranteed-clean copy.
function riskPill(report: MetadataReport | null): RiskPill {
  if (!report || !report.readable) {
    return { cls: "is-unknown", label: "未检出元数据" };
  }
  if (report.riskLevel === "gps") return { cls: "is-gps", label: "含 GPS 位置" };
  if (report.riskLevel === "fingerprint")
    return { cls: "is-fingerprint", label: "含设备 / 时间" };
  return { cls: "is-clean", label: "未发现敏感信息" };
}

type StatusChip = { cls: string; label: string };

function statusChip(status: QueueItem["status"]): StatusChip {
  switch (status) {
    case "reading":
      return { cls: "is-reading", label: "读取中" };
    case "ready":
      return { cls: "is-ready", label: "待清除" };
    case "cleaning":
      return { cls: "is-cleaning", label: "清除中" };
    case "error":
      return { cls: "is-error", label: "失败" };
    default:
      return { cls: "is-ready", label: "待清除" };
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ImagePrivacyPlugin() {
  const [items, setItems] = useState<QueueItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const { run } = usePluginWorker(
    () =>
      new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
  );

  const itemsRef = useRef(items);
  itemsRef.current = items;

  useEffect(() => {
    return () => {
      for (const item of itemsRef.current) {
        URL.revokeObjectURL(item.sourceUrl);
        if (item.clean) URL.revokeObjectURL(item.clean.url);
      }
    };
  }, []);

  function patch(id: string, next: Partial<QueueItem>) {
    setItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...next } : item)),
    );
  }

  function openPicker() {
    inputRef.current?.click();
  }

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
      accepted.push({
        id: crypto.randomUUID(),
        file,
        sourceUrl: URL.createObjectURL(file),
        report: null,
        status: "reading",
        clean: null,
        error: null,
      });
    }
    setError(rejected.length > 0 ? `已跳过：${rejected.join("、")}` : null);
    if (accepted.length === 0) return;
    setItems((prev) => [...prev, ...accepted]);

    // Read metadata per file (header-only; safe on the main thread).
    for (const item of accepted) {
      try {
        const report = await readMetadata(item.file);
        patch(item.id, { report, status: "ready" });
      } catch (readError) {
        patch(item.id, {
          report: null,
          status: "ready",
          error: readError instanceof Error ? readError.message : "读取失败",
        });
      }
    }
  }

  function removeItem(id: string) {
    const target = itemsRef.current.find((item) => item.id === id);
    if (target) {
      URL.revokeObjectURL(target.sourceUrl);
      if (target.clean) URL.revokeObjectURL(target.clean.url);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  }

  function clearAll() {
    for (const item of itemsRef.current) {
      URL.revokeObjectURL(item.sourceUrl);
      if (item.clean) URL.revokeObjectURL(item.clean.url);
    }
    setItems([]);
    setError(null);
  }

  async function cleanAll() {
    const targets = itemsRef.current.filter((item) => item.status === "ready");
    if (targets.length === 0) return;
    setIsProcessing(true);
    for (const item of targets) {
      patch(item.id, { status: "cleaning" });
      try {
        const buffer = await item.file.arrayBuffer();
        const result = await run<StripRequestPayload, StripResult>("strip", {
          fileBytes: buffer,
          mime: item.file.type,
        });
        const blob = new Blob([result.bytes.buffer as ArrayBuffer], {
          type: item.file.type,
        });
        patch(item.id, {
          status: "done",
          clean: {
            bytes: result.bytes,
            url: URL.createObjectURL(blob),
            size: result.bytes.byteLength,
          },
        });
      } catch (stripError) {
        patch(item.id, {
          status: "error",
          error: stripError instanceof Error ? stripError.message : "清除失败",
        });
      }
    }
    setIsProcessing(false);
  }

  function downloadZip() {
    const done = itemsRef.current.filter((item) => item.clean);
    if (done.length === 0) return;
    const usedNames = new Set<string>();
    const entries: Record<string, Uint8Array> = {};
    for (const item of done) {
      const name = uniqueZipEntryName(buildOutputName(item.file.name), usedNames);
      usedNames.add(name);
      entries[name] = item.clean!.bytes;
    }
    const zipped = zipSync(entries);
    const url = URL.createObjectURL(
      new Blob([zipped.buffer as ArrayBuffer], { type: "application/zip" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "image-privacy-clean.zip";
    // Anchor must be in the DOM and the blob URL kept alive past the click
    // for the browser to reliably start the download (esp. larger zips).
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  const summary = buildSummary(items);
  const hasItems = items.length > 0;

  return (
    <div className="app-shell tool-page privacy-tool">
      <section className="privacy-hero">
        <p className="eyebrow">
          <span aria-hidden="true" />
          Local-first privacy tool
        </p>
        <h1>清除照片里的隐私信息</h1>
        <p className="hero-copy">
          去掉 GPS 定位、相机型号和拍摄时间，画质与格式完全不变。
          全程在浏览器本地完成——<b>文件不离开本设备</b>。
        </p>
        <ul className="hero-facts" aria-label="工具特点">
          <li>
            <span>无损</span>像素与格式原样保留
          </li>
          <li>
            <span>本地</span>无上传、无网络请求
          </li>
          <li>
            <span>批量</span>多图一次清除并打包
          </li>
        </ul>
      </section>

      <section className="privacy-workspace" aria-label="隐私清理工作区">
        <div
          className={`privacy-dropzone${isDragging ? " is-dragging" : ""}${
            hasItems ? " is-compact" : ""
          }`}
          role="button"
          tabIndex={0}
          aria-label="选择或拖入 JPEG、PNG、WebP 图片"
          onClick={openPicker}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              if (event.key === " ") event.preventDefault();
              openPicker();
            }
          }}
          onDragOver={(event) => {
            event.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setIsDragging(false);
            void addFiles(event.dataTransfer.files);
          }}
        >
          <span className="dropzone-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none">
              <path d="M12 15V4m0 0L8 8m4-4 4 4" />
              <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
            </svg>
          </span>
          <span className="dropzone-title">拖入或点击选择图片</span>
          <span className="dropzone-hint">支持 JPEG · PNG · WebP，可一次多张</span>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            hidden
            onChange={(event) => void addFiles(event.target.files ?? undefined)}
          />
        </div>

        {error && (
          <p className="privacy-error" role="alert">
            {error}
          </p>
        )}

        {hasItems && (
          <>
            <div className="privacy-summary" aria-live="polite">
              <div className="summary-metric">
                <b>{items.length}</b>
                <span>张图片</span>
              </div>
              <div className="summary-metric">
                <b className={summary.gpsCount > 0 ? "is-alert" : undefined}>
                  {summary.gpsCount}
                </b>
                <span>含 GPS 位置</span>
              </div>
              <div className="summary-metric">
                <b className={summary.doneCount > 0 ? "is-ok" : undefined}>
                  {summary.doneCount}
                </b>
                <span>已清除</span>
              </div>
            </div>

            <ul className="privacy-queue">
              {items.map((item) => {
                const pill = riskPill(item.report);
                const status = statusChip(item.status);
                const report = item.report;
                return (
                  <li key={item.id} className="privacy-row">
                    <img
                      className="privacy-thumb"
                      src={item.sourceUrl}
                      alt=""
                      width={56}
                      height={56}
                    />

                    <div className="privacy-detail">
                      <div className="detail-head">
                        <span className="privacy-name" title={item.file.name}>
                          {item.file.name}
                        </span>
                        <span className={`risk-pill ${pill.cls}`}>
                          {pill.label}
                        </span>
                      </div>

                      {report?.readable && (
                        <div className="meta-chips">
                          {report.gps && (
                            <span className="meta-chip is-gps">
                              <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                                <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10Z" />
                                <circle cx="12" cy="11" r="2" />
                              </svg>
                              {report.gps.lat.toFixed(4)}, {report.gps.lng.toFixed(4)}
                            </span>
                          )}
                          {report.camera && (
                            <span className="meta-chip">相机 {report.camera}</span>
                          )}
                          {report.takenAt && (
                            <span className="meta-chip">拍摄 {report.takenAt}</span>
                          )}
                          {report.software && (
                            <span className="meta-chip">软件 {report.software}</span>
                          )}
                          {report.tagCount > 0 && (
                            <span className="meta-chip is-muted">
                              {report.tagCount} 项元数据
                            </span>
                          )}
                        </div>
                      )}

                      {item.error && (
                        <p className="detail-error" role="alert">
                          {item.error}
                        </p>
                      )}

                      {report?.readable &&
                        Object.keys(report.raw).length > 0 && (
                          <details className="raw-details">
                            <summary>查看全部元数据</summary>
                            <dl>
                              {Object.entries(report.raw).map(([key, value]) => (
                                <div key={key}>
                                  <dt>{key}</dt>
                                  <dd>{formatRawValue(value)}</dd>
                                </div>
                              ))}
                            </dl>
                          </details>
                        )}
                    </div>

                    <div className="privacy-action">
                      {item.status === "done" && item.clean ? (
                        <>
                          <a
                            className="download-button"
                            href={item.clean.url}
                            download={buildOutputName(item.file.name)}
                          >
                            下载
                          </a>
                          <span className="clean-size">
                            {formatBytes(item.clean.size)}
                          </span>
                        </>
                      ) : (
                        <span className={`status-chip ${status.cls}`}>
                          {status.label}
                        </span>
                      )}
                      <button
                        type="button"
                        className="row-remove"
                        aria-label={`移除 ${item.file.name}`}
                        onClick={() => removeItem(item.id)}
                      >
                        ×
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="privacy-actionbar">
              <button
                type="button"
                className="ghost-button"
                onClick={clearAll}
                disabled={isProcessing}
              >
                清空列表
              </button>
              <div className="actionbar-primary">
                {summary.doneCount > 1 && (
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={downloadZip}
                  >
                    打包下载 ZIP
                  </button>
                )}
                <button
                  type="button"
                  className="clean-button"
                  onClick={() => void cleanAll()}
                  disabled={isProcessing || summary.readyCount === 0}
                >
                  {isProcessing
                    ? "清除中…"
                    : `清除全部${summary.readyCount > 0 ? ` (${summary.readyCount})` : ""}`}
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
