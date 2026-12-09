import { useCallback, useMemo, useState } from "react";
import { useLocale, useMessages } from "@repo/i18n";
import {
  ImageDropZone,
  WEB_RASTER,
  createFileValidator,
} from "@repo/image-core";
import "@repo/image-core/styles.css";
import { useEntitlement } from "@repo/plugin-sdk";
import {
  codeOf,
  effectiveWorkflow,
  findAnyTemplate,
  type WorkflowErrorCode,
  type WorkflowTemplate,
} from "@repo/workflow-core";
import { Link } from "@tanstack/react-router";
import { isLocalRuntimeHosted } from "../../lib/runtime-client";
import { workflowMessages } from "../../lib/workflows/messages";
import { NativeOnlyBanner } from "../local-runtime/NativeOnlyBanner";
import { NativeWorkflowRunner } from "../local-runtime/NativeWorkflowRunner";
import { useWorkflowModel } from "../../lib/workflows/use-workflow-model";
import {
  useWorkflowRun,
  type StartOptions,
} from "../../lib/workflows/use-workflow-run";
import { BackgroundToggle } from "./BackgroundToggle";
import { StepList } from "./StepList";
import { WorkflowQueue } from "./WorkflowQueue";

const ACCEPT_RASTER = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";
const validateImageFile = createFileValidator(WEB_RASTER);

function ProDuplicateAction({
  tier,
  upgradeHref,
}: {
  tier: "free" | "pro";
  upgradeHref: string | null;
}) {
  const m = useMessages(workflowMessages);

  if (tier === "pro") {
    return (
      <section className="wf-panel wf-pro-panel">
        <span className="wf-pro-label">{m.duplicateEdit}</span>
        <button type="button" className="wf-duplicate-btn" disabled>
          {m.comingIn019}
        </button>
      </section>
    );
  }

  if (!upgradeHref) return null;

  return (
    <section className="wf-panel wf-pro-panel">
      <a
        className="wf-duplicate-link"
        href={upgradeHref}
        target="_blank"
        rel="noopener"
      >
        {m.duplicateEdit} · {m.proSuffix}
      </a>
    </section>
  );
}

function WorkflowRunView({ template }: { template: WorkflowTemplate }) {
  const locale = useLocale();
  const m = useMessages(workflowMessages);
  const entitlement = useEntitlement();
  const model = useWorkflowModel();
  const run = useWorkflowRun({ template });

  const [dropError, setDropError] = useState<string | null>(null);
  const [runError, setRunError] = useState<WorkflowErrorCode | null>(null);

  const removeBackground =
    template.supportsBackgroundRemoval &&
    model.enabled &&
    model.status !== "unsupported" &&
    model.status !== "error";

  const workflow = useMemo(
    () => effectiveWorkflow(template, { removeBackground }),
    [template, removeBackground],
  );

  const hasStartable = run.items.some(
    (item) =>
      item.status === "pending" ||
      (item.status === "failed" && item.error === "internal_error"),
  );
  const doneCount = run.items.filter((item) => item.status === "done").length;
  const modelReady = !removeBackground || model.status === "ready";
  const canStart = !run.running && hasStartable && modelReady;
  const canRetry = !run.running && modelReady;

  const handleFiles = useCallback(
    (fileList: FileList | File[] | undefined) => {
      const incoming = fileList ? Array.from(fileList) : [];
      if (incoming.length === 0) return;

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

      if (accepted.length > 0) {
        run.addFiles(accepted);
        setRunError(null);
      }
      setDropError(
        rejected.length > 0 ? m.skippedFiles(rejected.join(" · ")) : null,
      );
    },
    [m, run],
  );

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

  return (
    <div className="wf-run-shell image-tool">
      <main className="wf-page wf-run-page">
        <div className="wf-run-top">
          <Link className="wf-back-link" to="/workflows">
            ← {m.back}
          </Link>
        </div>

        <header className="wf-header">
          <h1>{template.name[locale]}</h1>
          <p className="wf-lead">{template.description[locale]}</p>
          <div className="wf-meta-row">
            <p className="wf-platform-note">{template.platformNote[locale]}</p>
            <ul className="wf-param-chips">
              <li>{template.summary.aspect}</li>
              <li>{template.summary.size}</li>
              <li>{template.summary.format}</li>
            </ul>
          </div>
        </header>

        <div className="wf-run-layout">
          <section className="wf-run-main">
            <ImageDropZone
              itemCount={run.items.length}
              accept={ACCEPT_RASTER}
              title={m.dropTitle}
              hint={m.dropHint}
              chooseLabel={m.choose}
              moreTitle={m.addMore}
              onFiles={handleFiles}
            />

            {dropError && (
              <div className="error-message" role="alert">
                {dropError}
              </div>
            )}

            {runError && (
              <div className="error-message" role="alert">
                {m.errors[runError]}
              </div>
            )}

            <WorkflowQueue
              items={run.items}
              running={run.running}
              canStart={canStart}
              canRetry={canRetry}
              doneCount={doneCount}
              onStart={() => void runWithModel((opts) => run.start(opts))}
              onCancel={() => void run.cancel()}
              onDownloadAll={() => run.downloadAll()}
              onDownloadOne={(id) => run.downloadOne(id)}
              onRetry={(id) => void runWithModel((opts) => run.retry(id, opts))}
              onRemove={(id) => run.remove(id)}
              onClear={() => {
                setDropError(null);
                setRunError(null);
                run.clear();
              }}
            />
          </section>

          <aside className="wf-run-aside">
            <StepList steps={workflow.steps} />
            {template.supportsBackgroundRemoval && (
              <BackgroundToggle model={model} disabled={run.running} />
            )}
            <ProDuplicateAction
              tier={entitlement.tier}
              upgradeHref={entitlement.upgradeHref}
            />
          </aside>
        </div>
      </main>
    </div>
  );
}

/**
 * Renders the workflow execution view for a built-in template id, or a
 * localized not-found state with a back link when the id is unknown.
 */
export function WorkflowRunPage({ templateId }: { templateId: string }) {
  const locale = useLocale();
  const m = useMessages(workflowMessages);
  const template = findAnyTemplate(templateId);

  if (!template) {
    return (
      <main className="wf-page wf-not-found">
        <h1>{m.notFound}</h1>
        <Link className="wf-back-link" to="/workflows">
          {m.back}
        </Link>
      </main>
    );
  }

  if (template.runtime === "native-only") {
    return (
      <main className="wf-page" style={{ display: "grid", gap: "1rem" }}>
        <div>
          <Link className="wf-back-link" to="/workflows">
            ← {m.back}
          </Link>
          <h1 style={{ marginTop: "0.5rem" }}>{template.name[locale]}</h1>
          <p className="wf-lead">{template.description[locale]}</p>
        </div>
        {isLocalRuntimeHosted() ? (
          <NativeWorkflowRunner key={template.id} template={template} />
        ) : (
          <NativeOnlyBanner title={template.name[locale]} />
        )}
      </main>
    );
  }

  return <WorkflowRunView key={template.id} template={template} />;
}
