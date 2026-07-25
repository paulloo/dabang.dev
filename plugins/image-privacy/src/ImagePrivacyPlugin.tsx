import { useEffect, useRef, useState } from "react";
import { zipSync } from "fflate";
import { usePluginWorker } from "@repo/plugin-sdk";
import { readMetadata, type RiskLevel } from "./lib/metadata";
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

function badgeClass(item: QueueItem): { cls: string; label: string } {
  if (!item.report || !item.report.readable) {
    return { cls: "is-unknown", label: "无法读取，可剥离" };
  }
  const level: RiskLevel = item.report.riskLevel;
  if (level === "gps") return { cls: "is-gps", label: "含 GPS 位置" };
  if (level === "fingerprint") return { cls: "is-fingerprint", label: "含设备/时间信息" };
  return { cls: "is-clean", label: "未发现敏感信息" };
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

  return (
    <main className="image-privacy">
      <header>
        <h1>Image Privacy</h1>
        <p>清除照片里的 GPS 位置和设备信息，画质不变。文件不离开本设备。</p>
      </header>

      <div
        className={`image-privacy-dropzone${isDragging ? " is-dragging" : ""}`}
        role="button"
        tabIndex={0}
        aria-label="选择或拖入 JPEG / PNG / WebP 图片"
        onClick={() => inputRef.current?.click()}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            if (event.key === " ") event.preventDefault();
            inputRef.current?.click();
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
        拖入或点击选择 JPEG / PNG / WebP 图片
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          hidden
          onChange={(event) => void addFiles(event.target.files ?? undefined)}
        />
      </div>

      {error && <p role="alert">{error}</p>}

      {items.length > 0 && (
        <>
          <div>
            共 {items.length} 张 · {summary.gpsCount} 张含 GPS ·{" "}
            {summary.doneCount} 张已清除
          </div>
          <ul className="image-privacy-list">
            {items.map((item) => {
              const badge = badgeClass(item);
              return (
                <li key={item.id} className="image-privacy-row">
                  <img
                    src={item.sourceUrl}
                    alt={item.file.name}
                    width={48}
                    height={48}
                    style={{ objectFit: "cover", borderRadius: 6 }}
                  />
                  <div>
                    <div>{item.file.name}</div>
                    <span className={`image-privacy-badge ${badge.cls}`}>
                      {badge.label}
                    </span>
                    {item.report?.gps && (
                      <small>
                        {" "}
                        {item.report.gps.lat.toFixed(4)},{" "}
                        {item.report.gps.lng.toFixed(4)}
                      </small>
                    )}
                    {item.report?.readable && item.report.camera && (
                      <small> 相机：{item.report.camera}</small>
                    )}
                    {item.report?.readable && item.report.takenAt && (
                      <small> 拍摄时间：{item.report.takenAt}</small>
                    )}
                    {item.report?.readable && item.report.software && (
                      <small> 软件：{item.report.software}</small>
                    )}
                    {item.report?.readable && item.report.tagCount > 0 && (
                      <small> {item.report.tagCount} 项元数据</small>
                    )}
                    {item.error && <small role="alert"> {item.error}</small>}
                    {item.report?.readable &&
                      Object.keys(item.report.raw).length > 0 && (
                        <details>
                          <summary>查看全部元数据</summary>
                          <ul>
                            {Object.entries(item.report.raw).map(
                              ([key, value]) => (
                                <li key={key}>
                                  {key}: {formatRawValue(value)}
                                </li>
                              ),
                            )}
                          </ul>
                        </details>
                      )}
                  </div>
                  <div>
                    {item.status === "done" && item.clean ? (
                      <a
                        href={item.clean.url}
                        download={buildOutputName(item.file.name)}
                      >
                        下载
                      </a>
                    ) : (
                      <span>{item.status}</span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          <div style={{ display: "flex", gap: "0.75rem" }}>
            <button
              type="button"
              onClick={() => void cleanAll()}
              disabled={isProcessing || summary.readyCount === 0}
            >
              {isProcessing ? "清除中…" : "清除全部"}
            </button>
            {summary.doneCount > 1 && (
              <button type="button" onClick={downloadZip}>
                打包下载 ZIP
              </button>
            )}
          </div>
        </>
      )}
    </main>
  );
}
