import { useEffect, useRef, useState } from "react";
import { formatList, useMessages } from "@repo/i18n";
import { downloadZip } from "@repo/image-core";
import { usePluginWorker } from "@repo/plugin-sdk";
import { readMetadata, type MetadataReport } from "./lib/metadata";
import {
  buildOutputName,
  buildSummary,
  validateFile,
  type QueueItem,
} from "./lib/privacy-batch";
import type { StripRequestPayload, StripResult } from "./protocol";
import { describeStripError } from "./lib/strip-errors";
import { imagePrivacyMessages, type RiskKey, type StatusKey } from "./messages";

// Renders a raw metadata value for the expandable field list; keeps the
// contract simple (no per-type formatting) since these are debug-facing.
function formatRawValue(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

type RiskPill = { cls: string; key: RiskKey };

// The risk pill is the signature moment: it names, in the user's terms, what
// the file is leaking. An unreadable file is presented calmly (not an error) —
// stripping still produces a guaranteed-clean copy.
function riskPill(report: MetadataReport | null): RiskPill {
  if (!report || !report.readable) {
    return { cls: "is-unknown", key: "unknown" };
  }
  if (report.riskLevel === "gps") return { cls: "is-gps", key: "gps" };
  if (report.riskLevel === "fingerprint")
    return { cls: "is-fingerprint", key: "fingerprint" };
  return { cls: "is-clean", key: "clean" };
}

type StatusChip = { cls: string; key: StatusKey };

function statusChip(status: QueueItem["status"]): StatusChip {
  switch (status) {
    case "reading":
      return { cls: "is-reading", key: "reading" };
    case "ready":
      return { cls: "is-ready", key: "ready" };
    case "cleaning":
      return { cls: "is-cleaning", key: "cleaning" };
    case "error":
      return { cls: "is-error", key: "error" };
    default:
      return { cls: "is-ready", key: "ready" };
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ImagePrivacyPlugin() {
  const m = useMessages(imagePrivacyMessages);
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
        if (item.result) URL.revokeObjectURL(item.result.url);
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
        rejected.push(m.rejectedItem(file.name, reason));
        continue;
      }
      accepted.push({
        id: crypto.randomUUID(),
        file,
        sourceUrl: URL.createObjectURL(file),
        report: null,
        status: "reading",
        result: null,
        error: null,
      });
    }
    setError(rejected.length > 0 ? m.skipped(formatList(rejected)) : null);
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
          error: readError instanceof Error ? readError.message : m.readFailed,
        });
      }
    }
  }

  function removeItem(id: string) {
    const target = itemsRef.current.find((item) => item.id === id);
    if (target) {
      URL.revokeObjectURL(target.sourceUrl);
      if (target.result) URL.revokeObjectURL(target.result.url);
    }
    setItems((prev) => prev.filter((item) => item.id !== id));
  }

  function clearAll() {
    for (const item of itemsRef.current) {
      URL.revokeObjectURL(item.sourceUrl);
      if (item.result) URL.revokeObjectURL(item.result.url);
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
          result: {
            bytes: result.bytes,
            url: URL.createObjectURL(blob),
            size: result.bytes.byteLength,
          },
        });
      } catch (stripError) {
        patch(item.id, {
          status: "error",
          error: describeStripError(stripError, m),
        });
      }
    }
    setIsProcessing(false);
  }

  function downloadAll() {
    // buildZip de-dupes entry names, so two folders' worth of IMG_0001.jpg
    // survive the flattening.
    downloadZip(
      itemsRef.current
        .filter((item) => item.result)
        .map((item) => ({
          filename: buildOutputName(item.file.name),
          bytes: item.result!.bytes,
        })),
      "image-privacy-clean.zip",
    );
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
        <h1>{m.hero.title}</h1>
        <p className="hero-copy">
          {m.hero.copyLead}
          <b>{m.hero.copyEmphasis}</b>
          {m.hero.copyEnd}
        </p>
        <ul className="hero-facts" aria-label={m.hero.factsLabel}>
          {m.hero.facts.map((fact) => (
            <li key={fact.tag}>
              <span>{fact.tag}</span>
              {fact.text}
            </li>
          ))}
        </ul>
      </section>

      <section className="privacy-workspace" aria-label={m.workspaceLabel}>
        <div
          className={`privacy-dropzone${isDragging ? " is-dragging" : ""}${
            hasItems ? " is-compact" : ""
          }`}
          role="button"
          tabIndex={0}
          aria-label={m.dropZone.label}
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
          <span className="dropzone-title">{m.dropZone.title}</span>
          <span className="dropzone-hint">{m.dropZone.hint}</span>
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
                <span>{m.summary.images(items.length)}</span>
              </div>
              <div className="summary-metric">
                <b className={summary.gpsCount > 0 ? "is-alert" : undefined}>
                  {summary.gpsCount}
                </b>
                <span>{m.summary.gps}</span>
              </div>
              <div className="summary-metric">
                <b className={summary.doneCount > 0 ? "is-ok" : undefined}>
                  {summary.doneCount}
                </b>
                <span>{m.summary.cleaned}</span>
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
                          {m.risk[pill.key]}
                        </span>
                      </div>

                      {report?.readable && (
                        <div className="meta-chips">
                          {report.gps && (
                            <span className="meta-chip is-gps">
                              <svg
                                viewBox="0 0 24 24"
                                fill="none"
                                aria-hidden="true"
                              >
                                <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10Z" />
                                <circle cx="12" cy="11" r="2" />
                              </svg>
                              {report.gps.lat.toFixed(4)},{" "}
                              {report.gps.lng.toFixed(4)}
                            </span>
                          )}
                          {report.camera && (
                            <span className="meta-chip">
                              {m.chips.camera(report.camera)}
                            </span>
                          )}
                          {report.takenAt && (
                            <span className="meta-chip">
                              {m.chips.takenAt(report.takenAt)}
                            </span>
                          )}
                          {report.software && (
                            <span className="meta-chip">
                              {m.chips.software(report.software)}
                            </span>
                          )}
                          {report.tagCount > 0 && (
                            <span className="meta-chip is-muted">
                              {m.chips.tagCount(report.tagCount)}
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
                            <summary>{m.viewAll}</summary>
                            <dl>
                              {Object.entries(report.raw).map(
                                ([key, value]) => (
                                  <div key={key}>
                                    <dt>{key}</dt>
                                    <dd>{formatRawValue(value)}</dd>
                                  </div>
                                ),
                              )}
                            </dl>
                          </details>
                        )}
                    </div>

                    <div className="privacy-action">
                      {item.status === "done" && item.result ? (
                        <>
                          <a
                            className="download-button"
                            href={item.result.url}
                            download={buildOutputName(item.file.name)}
                          >
                            {m.download}
                          </a>
                          <span className="clean-size">
                            {formatBytes(item.result.size)}
                          </span>
                        </>
                      ) : (
                        <span className={`status-chip ${status.cls}`}>
                          {m.status[status.key]}
                        </span>
                      )}
                      <button
                        type="button"
                        className="row-remove"
                        aria-label={m.removeLabel(item.file.name)}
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
                {m.clearList}
              </button>
              <div className="actionbar-primary">
                {summary.doneCount > 1 && (
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={downloadAll}
                  >
                    {m.downloadZip}
                  </button>
                )}
                <button
                  type="button"
                  className="clean-button"
                  onClick={() => void cleanAll()}
                  disabled={isProcessing || summary.readyCount === 0}
                >
                  {isProcessing ? m.cleaning : m.cleanAll(summary.readyCount)}
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
