import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
} from "react";
import { defineMessages, useLocale, useMessages } from "@repo/i18n";
import {
  CloseIcon,
  DownloadIcon,
  ImageIcon,
  LockIcon,
  RetryIcon,
  SparkIcon,
  SpinnerIcon,
  WEB_RASTER,
  createFileValidator,
  formatBytes,
} from "@repo/image-core";
import {
  codeOf,
  effectiveWorkflow,
  findTemplate,
  type WorkflowErrorCode,
  type WorkflowTemplate,
} from "@repo/workflow-core";
import { describeStep } from "../../lib/workflows/describe-step";
import { workflowMessages } from "../../lib/workflows/messages";
import { useWorkflowModel } from "../../lib/workflows/use-workflow-model";
import {
  useWorkflowRun,
  type RunItem,
  type StartOptions,
} from "../../lib/workflows/use-workflow-run";
import { BackgroundToggle } from "./BackgroundToggle";

export interface InlineWorkflowCardProps {
  templateId: string;
  initialFiles?: readonly File[];
  initialRemoveBackground?: boolean;
  onOpenFullPage?: (templateId: string) => void;
}

const validateImageFile = createFileValidator(WEB_RASTER);

const inlineMessages = defineMessages<{
  localOnlyBadge: string;
  addImages: string;
  fileCount: (count: number) => string;
  emptyHint: string;
  runLocally: (count: number) => string;
  downloadZip: string;
  openInWorkflows: string;
  removeBgHintUncached: (sizeMb: number) => string;
}>({
  en: {
    localOnlyBadge: "Local only · 0 bytes uploaded",
    addImages: "Add images",
    fileCount: (count) => `${count} ${count === 1 ? "file" : "files"}`,
    emptyHint: "Add one or more images to run this workflow locally.",
    runLocally: (count) =>
      count > 0
        ? `Run ${count} ${count === 1 ? "File" : "Files"} Locally`
        : "Run Locally",
    downloadZip: "Download ZIP",
    openInWorkflows: "Open in Workflows →",
    removeBgHintUncached: (sizeMb) =>
      `Background removal requires a one-time ${sizeMb} MB model download — enable and download above to use it.`,
  },
  zh: {
    localOnlyBadge: "仅本机处理 · 0 字节上传",
    addImages: "添加图片",
    fileCount: (count) => `${count} 个文件`,
    emptyHint: "添加一张或多张图片，即可在本地运行此工作流。",
    runLocally: (count) =>
      count > 0 ? `本地处理 ${count} 个文件` : "本地运行",
    downloadZip: "下载 ZIP",
    openInWorkflows: "在工作流中打开 →",
    removeBgHintUncached: (sizeMb) =>
      `开启去背景需首次下载约 ${sizeMb} MB 模型到本机缓存，请在上方开启并确认下载。`,
  },
});

const styles: Record<string, CSSProperties> = {
  card: {
    border: "1px solid var(--studio-line, #e0dbcd)",
    borderRadius: "0.75rem",
    background: "var(--studio-surface, #ffffff)",
    color: "var(--studio-ink, #17201b)",
    boxShadow:
      "0 2px 10px -2px rgba(23, 32, 27, 0.04), 0 1px 3px 0 rgba(23, 32, 27, 0.03)",
    overflow: "hidden",
  },
  header: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "0.5rem",
    padding: "0.75rem 1rem",
    borderBottom: "1px solid var(--studio-line, #e0dbcd)",
    background: "var(--studio-paper, #faf7f0)",
  },
  title: {
    margin: 0,
    fontSize: "0.92rem",
    fontWeight: 700,
    letterSpacing: "-0.02em",
    color: "var(--studio-ink, #17201b)",
  },
  badge: {
    display: "inline-flex",
    alignItems: "center",
    gap: "0.35rem",
    padding: "0.2rem 0.55rem",
    borderRadius: "999px",
    background: "var(--studio-green-soft, #e4efe7)",
    color: "var(--studio-green, #1f6b45)",
    fontFamily: '"JetBrains Mono", ui-monospace, monospace',
    fontSize: "0.68rem",
    fontWeight: 600,
    whiteSpace: "nowrap",
  },
  stepsWrap: {
    padding: "0.65rem 1rem",
    borderBottom: "1px solid var(--studio-line, #e0dbcd)",
    background: "var(--studio-panel, #f2eee3)",
    overflowX: "auto",
  },
  stepsList: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "0.35rem",
    margin: 0,
    padding: 0,
    listStyle: "none",
    fontFamily: '"JetBrains Mono", ui-monospace, monospace',
    fontSize: "0.7rem",
  },
  stepPill: {
    display: "inline-flex",
    alignItems: "center",
    gap: "0.3rem",
    padding: "0.22rem 0.5rem",
    borderRadius: "0.4rem",
    border: "1px solid var(--studio-line, #e0dbcd)",
    background: "var(--studio-surface, #ffffff)",
    color: "var(--studio-ink, #17201b)",
    fontWeight: 550,
    whiteSpace: "nowrap",
  },
  stepPillHighlight: {
    display: "inline-flex",
    alignItems: "center",
    gap: "0.3rem",
    padding: "0.22rem 0.5rem",
    borderRadius: "0.4rem",
    border: "1px solid var(--studio-green, #1f6b45)",
    background: "var(--studio-green-soft, #e4efe7)",
    color: "var(--studio-green-deep, #134529)",
    fontWeight: 600,
    whiteSpace: "nowrap",
  },
  stepDetail: {
    color: "var(--studio-muted, #6c7269)",
    fontWeight: 400,
  },
  stepArrow: {
    color: "var(--studio-muted, #6c7269)",
  },
  bgSection: {
    padding: "0.75rem 1rem",
    borderBottom: "1px solid var(--studio-line, #e0dbcd)",
  },
  toolbar: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "0.75rem",
    padding: "0.6rem 1rem 0",
  },
  countText: {
    fontFamily: '"JetBrains Mono", ui-monospace, monospace',
    fontSize: "0.72rem",
    color: "var(--studio-muted, #6c7269)",
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(13.5rem, 1fr))",
    gap: "0.65rem",
    margin: 0,
    padding: "0.75rem 1rem",
    listStyle: "none",
  },
  item: {
    display: "flex",
    alignItems: "center",
    gap: "0.65rem",
    padding: "0.55rem",
    borderRadius: "0.55rem",
    border: "1px solid var(--studio-line, #e0dbcd)",
    background: "var(--studio-paper, #faf7f0)",
    minWidth: 0,
  },
  thumb: {
    width: "2.75rem",
    height: "2.75rem",
    flex: "0 0 auto",
    borderRadius: "0.4rem",
    border: "1px solid var(--studio-line, #e0dbcd)",
    background: "var(--studio-surface, #ffffff)",
    display: "grid",
    placeItems: "center",
    overflow: "hidden",
    color: "var(--studio-muted, #6c7269)",
  },
  thumbImg: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
    display: "block",
  },
  meta: {
    minWidth: 0,
    flex: "1 1 auto",
    display: "flex",
    flexDirection: "column",
    gap: "0.2rem",
  },
  filename: {
    fontFamily: '"JetBrains Mono", ui-monospace, monospace',
    fontSize: "0.72rem",
    fontWeight: 600,
    color: "var(--studio-ink, #17201b)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  subRow: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "0.35rem",
  },
  subText: {
    fontFamily: '"JetBrains Mono", ui-monospace, monospace',
    fontSize: "0.66rem",
    color: "var(--studio-muted, #6c7269)",
  },
  itemActions: {
    display: "flex",
    alignItems: "center",
    gap: "0.25rem",
    flex: "0 0 auto",
  },
  icon14: {
    width: "0.875rem",
    height: "0.875rem",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    flex: "0 0 auto",
  },
  empty: {
    margin: 0,
    padding: "0.75rem 1rem",
    fontSize: "0.78rem",
    color: "var(--studio-muted, #6c7269)",
  },
  alertWrap: {
    padding: "0.5rem 1rem 0",
  },
  footer: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    justifyContent: "space-between",
    gap: "0.65rem",
    padding: "0.75rem 1rem",
    borderTop: "1px solid var(--studio-line, #e0dbcd)",
    background: "var(--studio-paper, #faf7f0)",
  },
  footerLeft: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "0.5rem",
  },
  removeBtn: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    width: "1.65rem",
    height: "1.65rem",
    padding: 0,
    border: "1px solid transparent",
    borderRadius: "0.4rem",
    background: "transparent",
    color: "var(--studio-muted, #6c7269)",
    cursor: "pointer",
  },
};

function InlineItemThumb({ item }: { item: RunItem }) {
  const imgRef = useRef<HTMLImageElement>(null);
  const canCreateObjectUrl = typeof URL.createObjectURL === "function";

  useEffect(() => {
    if (!canCreateObjectUrl) return;
    const img = imgRef.current;
    if (!img) return;
    const source = item.result
      ? new Blob([item.result.bytes as Uint8Array<ArrayBuffer>], {
          type: item.result.mime,
        })
      : item.file;
    const url = URL.createObjectURL(source);
    img.hidden = false;
    img.src = url;
    return () => {
      if (typeof URL.revokeObjectURL === "function") {
        URL.revokeObjectURL(url);
      }
    };
  }, [canCreateObjectUrl, item.file, item.result]);

  if (!canCreateObjectUrl) {
    return (
      <div className="ai-inline-wf-thumb" style={styles.thumb}>
        <span style={styles.icon14}>
          <ImageIcon />
        </span>
      </div>
    );
  }

  return (
    <div className="ai-inline-wf-thumb" style={styles.thumb}>
      <img
        ref={imgRef}
        alt={item.result ? item.result.filename : item.file.name}
        style={styles.thumbImg}
        onError={(event) => {
          event.currentTarget.hidden = true;
        }}
      />
    </div>
  );
}

function partitionImageFiles(incoming: readonly File[]): {
  accepted: File[];
  rejected: string[];
} {
  const accepted: File[] = [];
  const rejected: string[] = [];
  for (const file of incoming) {
    const reason = validateImageFile(file);
    if (reason) {
      rejected.push(`${file.name}: ${reason}`);
    } else {
      accepted.push(file);
    }
  }
  return { accepted, rejected };
}

function InlineWorkflowCardView({
  template,
  initialFiles,
  initialRemoveBackground = false,
  onOpenFullPage,
}: {
  template: WorkflowTemplate;
  initialFiles?: readonly File[];
  initialRemoveBackground?: boolean;
  onOpenFullPage?: (templateId: string) => void;
}) {
  const locale = useLocale();
  const m = useMessages(workflowMessages);
  const im = useMessages(inlineMessages);
  const model = useWorkflowModel();
  const run = useWorkflowRun({ template });

  const [fileError, setFileError] = useState<string | null>(() => {
    if (!initialFiles || initialFiles.length === 0) return null;
    const { rejected } = partitionImageFiles(initialFiles);
    return rejected.length > 0 ? m.skippedFiles(rejected.join(" · ")) : null;
  });
  const [runError, setRunError] = useState<WorkflowErrorCode | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const seededRef = useRef(false);
  const modelRef = useRef(model);

  useEffect(() => {
    modelRef.current = model;
  });

  const addValidFiles = useCallback(
    (incoming: readonly File[]) => {
      if (incoming.length === 0) return;
      const { accepted, rejected } = partitionImageFiles(incoming);
      if (accepted.length > 0) {
        run.addFiles(accepted);
        setRunError(null);
      }
      setFileError(
        rejected.length > 0 ? m.skippedFiles(rejected.join(" · ")) : null,
      );
    },
    [m, run],
  );

  // Seed initialFiles once on mount so StrictMode double-invocations do not duplicate queue items.
  useEffect(() => {
    if (seededRef.current || !initialFiles || initialFiles.length === 0) {
      return;
    }
    seededRef.current = true;
    const { accepted } = partitionImageFiles(initialFiles);
    if (accepted.length > 0) {
      run.addFiles(accepted);
    }
  }, [initialFiles, run]);

  // Auto-enable background removal only if the 176 MB model is already cached; never silent-download.
  useEffect(() => {
    if (!template.supportsBackgroundRemoval || !initialRemoveBackground) {
      return;
    }
    const currentModel = modelRef.current;
    if (currentModel.status === "ready") {
      if (!currentModel.enabled) void currentModel.setEnabled(true);
      return;
    }
    if (currentModel.status !== "idle") return;
    let cancelled = false;
    void currentModel.check().then((nextStatus) => {
      if (cancelled) return;
      if (nextStatus === "ready") {
        void modelRef.current.setEnabled(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [template.supportsBackgroundRemoval, initialRemoveBackground]);

  const toggleModel = useMemo(
    () => ({
      ...model,
      download: async () => {
        const ok = await model.download();
        if (ok && !model.enabled) {
          await model.setEnabled(true);
        }
        return ok;
      },
    }),
    [model],
  );

  const removeBackground =
    template.supportsBackgroundRemoval &&
    model.enabled &&
    model.status !== "unsupported" &&
    model.status !== "error";

  const workflow = useMemo(
    () => effectiveWorkflow(template, { removeBackground }),
    [template, removeBackground],
  );

  const pendingCount = run.items.filter(
    (item) => item.status === "pending",
  ).length;
  const startableCount =
    pendingCount > 0
      ? pendingCount
      : run.items.filter(
          (item) => item.status === "failed" && item.error === "internal_error",
        ).length;
  const doneCount = run.items.filter((item) => item.status === "done").length;
  const modelReady = !removeBackground || model.status === "ready";
  const canStart = !run.running && startableCount > 0 && modelReady;
  const canRetry = !run.running && modelReady;

  const runWithModel = useCallback(
    async (
      action: (options: StartOptions) => Promise<WorkflowErrorCode | null>,
    ) => {
      setRunError(null);
      try {
        const loaded = removeBackground ? await model.load() : null;
        const code = await action({ removeBackground, model: loaded });
        if (code && code !== "cancelled") {
          setRunError(code);
        }
      } catch (error) {
        setRunError(codeOf(error));
      }
    },
    [model, removeBackground],
  );

  const handleFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = event.currentTarget.files
        ? Array.from(event.currentTarget.files)
        : [];
      addValidFiles(files);
      event.currentTarget.value = "";
    },
    [addValidFiles],
  );

  const showUncachedHint =
    template.supportsBackgroundRemoval &&
    initialRemoveBackground &&
    !model.enabled &&
    (model.status === "idle" || model.status === "checking");

  const seenSteps = new Map<string, number>();

  return (
    <section
      className="ai-inline-wf"
      style={styles.card}
      aria-label={template.name[locale]}
    >
      <header className="ai-inline-wf-header" style={styles.header}>
        <h3 className="ai-inline-wf-title" style={styles.title}>
          {template.name[locale]}
        </h3>
        <span className="ai-inline-wf-badge" style={styles.badge}>
          <span style={styles.icon14}>
            <LockIcon />
          </span>
          <span>{im.localOnlyBadge}</span>
        </span>
      </header>

      <div className="ai-inline-wf-steps-wrap" style={styles.stepsWrap}>
        <ol
          className="ai-inline-wf-steps"
          style={styles.stepsList}
          aria-label={m.steps}
        >
          {workflow.steps.map((step, index) => {
            const occurrence = (seenSteps.get(step.capability) ?? 0) + 1;
            seenSteps.set(step.capability, occurrence);
            const key = `${step.capability}:${occurrence}`;
            const { name, detail } = describeStep(step, locale);
            const isCutout = step.capability === "image.remove-background";

            return (
              <li
                key={key}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "0.35rem",
                }}
              >
                {index > 0 && (
                  <span
                    className="ai-inline-wf-arrow"
                    style={styles.stepArrow}
                    aria-hidden="true"
                  >
                    →
                  </span>
                )}
                <span
                  className={`ai-inline-wf-step${isCutout ? " is-highlight" : ""}`}
                  style={isCutout ? styles.stepPillHighlight : styles.stepPill}
                >
                  <span>{name}</span>
                  {detail && <span style={styles.stepDetail}>· {detail}</span>}
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      {template.supportsBackgroundRemoval && (
        <div className="ai-inline-wf-bg" style={styles.bgSection}>
          <BackgroundToggle model={toggleModel} disabled={run.running} />
          {showUncachedHint && (
            <p className="wf-model-note ai-inline-wf-bg-hint">
              {im.removeBgHintUncached(model.sizeMb)}
            </p>
          )}
        </div>
      )}

      <div className="ai-inline-wf-toolbar" style={styles.toolbar}>
        <span className="ai-inline-wf-count" style={styles.countText}>
          {im.fileCount(run.items.length)}
        </span>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={handleFileChange}
        />
        <button
          type="button"
          className="wf-btn-secondary ai-inline-wf-add"
          style={{
            minHeight: "2rem",
            padding: "0.3rem 0.7rem",
            fontSize: "0.76rem",
          }}
          disabled={run.running}
          onClick={() => fileInputRef.current?.click()}
        >
          <span style={styles.icon14}>
            <ImageIcon />
          </span>
          <span>{im.addImages}</span>
        </button>
      </div>

      {(fileError || runError) && (
        <div style={styles.alertWrap}>
          {fileError && (
            <div className="wf-model-alert" role="alert">
              {fileError}
            </div>
          )}
          {runError && (
            <div className="wf-model-alert" role="alert">
              {m.errors[runError]}
            </div>
          )}
        </div>
      )}

      {run.items.length === 0 ? (
        <p className="ai-inline-wf-empty" style={styles.empty}>
          {im.emptyHint}
        </p>
      ) : (
        <ul className="ai-inline-wf-grid" style={styles.grid}>
          {run.items.map((item) => {
            const displayName = item.result
              ? item.result.filename
              : item.file.name;
            const statusAttr = item.status === "failed" ? "error" : item.status;

            return (
              <li
                key={item.id}
                className={`ai-inline-wf-item status-${statusAttr}`}
                data-status={statusAttr}
                style={styles.item}
              >
                <InlineItemThumb item={item} />

                <div className="ai-inline-wf-meta" style={styles.meta}>
                  <span
                    className="ai-inline-wf-filename"
                    style={styles.filename}
                    title={item.file.name}
                  >
                    {displayName}
                  </span>

                  <div className="ai-inline-wf-sub" style={styles.subRow}>
                    <span className={`wf-item-status is-${item.status}`}>
                      {m.status[item.status]}
                    </span>
                    {item.status === "pending" && (
                      <span style={styles.subText}>
                        {formatBytes(item.file.size)}
                      </span>
                    )}
                    {item.status === "running" && item.stepCount > 0 && (
                      <span style={styles.subText}>
                        {m.stepProgress(
                          Math.min((item.step ?? 0) + 1, item.stepCount),
                          item.stepCount,
                        )}
                      </span>
                    )}
                    {item.status === "done" && item.result && (
                      <span style={styles.subText}>
                        {`${item.result.width}×${item.result.height} · ${formatBytes(item.result.bytes.byteLength)}`}
                      </span>
                    )}
                    {item.status === "failed" && item.error && (
                      <span style={{ ...styles.subText, color: "#85391b" }}>
                        {m.errors[item.error]}
                      </span>
                    )}
                  </div>
                </div>

                <div
                  className="ai-inline-wf-item-actions"
                  style={styles.itemActions}
                >
                  {item.status === "running" && (
                    <span style={styles.icon14} aria-hidden="true">
                      <SpinnerIcon />
                    </span>
                  )}
                  {item.status === "done" && item.result && (
                    <button
                      type="button"
                      className="wf-row-btn"
                      onClick={() => run.downloadOne(item.id)}
                      aria-label={`${m.download} ${item.result.filename}`}
                    >
                      <span style={styles.icon14}>
                        <DownloadIcon />
                      </span>
                      <span>{m.download}</span>
                    </button>
                  )}
                  {(item.status === "failed" ||
                    item.status === "cancelled") && (
                    <button
                      type="button"
                      className="wf-row-btn"
                      disabled={!canRetry}
                      onClick={() =>
                        void runWithModel((opts) => run.retry(item.id, opts))
                      }
                    >
                      <span style={styles.icon14}>
                        <RetryIcon />
                      </span>
                      <span>{m.retry}</span>
                    </button>
                  )}
                  {!run.running && (
                    <button
                      type="button"
                      style={styles.removeBtn}
                      onClick={() => run.remove(item.id)}
                      title={m.remove}
                      aria-label={`${m.remove} ${item.file.name}`}
                    >
                      <span style={styles.icon14}>
                        <CloseIcon />
                      </span>
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <footer className="ai-inline-wf-footer" style={styles.footer}>
        <div className="ai-inline-wf-footer-left" style={styles.footerLeft}>
          {run.running ? (
            <button
              type="button"
              className="wf-btn-secondary ai-inline-wf-cancel"
              onClick={() => void run.cancel()}
            >
              {m.cancel}
            </button>
          ) : (
            <button
              type="button"
              className="wf-btn-primary ai-inline-wf-run"
              disabled={!canStart}
              onClick={() => void runWithModel((opts) => run.start(opts))}
            >
              <span style={styles.icon14}>
                <SparkIcon />
              </span>
              <span>{im.runLocally(startableCount)}</span>
            </button>
          )}

          {doneCount > 0 && (
            <button
              type="button"
              className="wf-btn-secondary ai-inline-wf-zip"
              onClick={() => run.downloadAll()}
            >
              <span style={styles.icon14}>
                <DownloadIcon />
              </span>
              <span>{im.downloadZip}</span>
            </button>
          )}
        </div>

        <button
          type="button"
          className="wf-btn-ghost ai-inline-wf-open"
          onClick={() => onOpenFullPage?.(template.id)}
        >
          {im.openInWorkflows}
        </button>
      </footer>
    </section>
  );
}

/**
 * Compact, self-contained interactive workflow card embedded inside AI chat replies,
 * reusing the local workflow runner and explicit 176 MB model consent flow.
 */
export function InlineWorkflowCard(props: InlineWorkflowCardProps) {
  const template = findTemplate(props.templateId);
  if (!template) return null;

  return (
    <InlineWorkflowCardView
      key={template.id}
      template={template}
      initialFiles={props.initialFiles}
      initialRemoveBackground={props.initialRemoveBackground}
      onOpenFullPage={props.onOpenFullPage}
    />
  );
}
