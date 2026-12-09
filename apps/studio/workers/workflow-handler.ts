import type { Backend } from "@repo/model-core";
import {
  capabilityRegistry,
  failure,
  runFile,
  validateWorkflow,
  type FileResult,
  type ResolvedStep,
  type Resources,
  type Segmenter,
} from "@repo/workflow-core";

export type PreparePayload = {
  workflow: unknown;
  model: { bytes: ArrayBuffer; backend: Backend } | null;
};

export type PrepareResult = {
  stepCount: number;
  backend: Backend | null;
  fallbackReason: string | null;
};

export type RunPayload = {
  name: string;
  mime: string;
  data: ArrayBuffer;
};

export type LoadedSegmenter = {
  segmenter: Segmenter;
  backend: Backend;
  fallbackReason: string | null;
};

export type WorkflowHandlerDeps = {
  createBase(): Pick<Resources, "raster" | "codecs">;
  loadSegmenter(bytes: ArrayBuffer, backend: Backend): Promise<LoadedSegmenter>;
};

const CUTOUT = "image.remove-background";

/**
 * Pure message handler for the workflow worker (`prepare`, `run`, `cancel`).
 * Separated from `self.onmessage` so it can be unit-tested without browser globals.
 */
export function createWorkflowHandler(deps: WorkflowHandlerDeps) {
  let steps: ResolvedStep[] | null = null;
  let segmenter: LoadedSegmenter | null = null;
  let controller: AbortController | null = null;
  const base = deps.createBase();

  async function prepare(payload: PreparePayload): Promise<PrepareResult> {
    // Drop previously prepared steps so a failed re-prepare cannot run stale steps.
    steps = null;
    const result = validateWorkflow(payload.workflow, capabilityRegistry);
    if (!result.ok) throw failure(result.code);

    const needsModel = result.steps.some(
      (step) => step.capability.id === CUTOUT,
    );
    if (needsModel && !segmenter) {
      if (!payload.model) throw failure("model_not_ready");
      segmenter = await deps.loadSegmenter(
        payload.model.bytes,
        payload.model.backend,
      );
    }

    steps = result.steps;
    return {
      stepCount: result.steps.length,
      backend: needsModel ? (segmenter?.backend ?? null) : null,
      fallbackReason: needsModel ? (segmenter?.fallbackReason ?? null) : null,
    };
  }

  async function run(
    payload: RunPayload,
    onStep: (index: number, count: number) => void,
  ): Promise<FileResult> {
    if (!steps) throw failure("invalid_workflow");
    controller = new AbortController();
    const resources: Resources = {
      ...base,
      segmenter: segmenter?.segmenter ?? null,
    };
    try {
      return await runFile(
        steps,
        {
          name: payload.name,
          mime: payload.mime,
          data: new Uint8Array(payload.data),
        },
        { signal: controller.signal, resources },
        onStep,
      );
    } finally {
      controller = null;
    }
  }

  return {
    prepare,
    run,
    cancel: () => {
      controller?.abort();
    },
  };
}
