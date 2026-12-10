import type { WorkflowErrorCode } from "./errors";

export type BackendMode = "browser" | "native-local";

export type JobOutputRef = {
  name: string;
  mime: string;
  /** Relative path inside the authorized workspace when running on native-local backend. */
  relPath?: string;
  size: number;
};

export type JobProgressEvent =
  | { type: "item-start"; index: number; itemId: string }
  | {
      type: "step-start";
      index: number;
      stepIndex: number;
      stepCount: number;
      capabilityId: string;
    }
  | {
      type: "step-progress";
      index: number;
      stepIndex: number;
      pct: number;
      detail?: string;
    }
  | {
      type: "log";
      index: number;
      stepIndex?: number;
      level: "info" | "warn" | "error";
      message: string;
      ts: number;
    }
  | { type: "item-done"; index: number; outputs: readonly JobOutputRef[] }
  | {
      type: "item-error";
      index: number;
      errorCode: WorkflowErrorCode;
      message?: string;
    }
  | { type: "job-done"; cancelled: boolean };

export type RunTemplateRequest = {
  templateId: string;
  rootId?: string;
  inputs: readonly { relPath?: string; name: string; mime: string }[];
  options?: Record<string, unknown>;
};

export type JobHandle = {
  readonly jobId: string;
  cancel(): Promise<void>;
  readonly done: Promise<void>;
};

export type ExecutionBackend = {
  readonly mode: BackendMode;
  supportsTemplate(templateId: string): boolean;
  runTemplate(
    input: RunTemplateRequest,
    onEvent: (event: JobProgressEvent) => void,
  ): Promise<JobHandle>;
};
