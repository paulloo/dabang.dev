import type { RunContext } from "./capability";
import { codeOf, failure, type WorkflowErrorCode } from "./errors";
import type { AnyValue } from "./kinds";
import type { ResolvedStep } from "./workflow";

export type FileInput = {
  name: string;
  mime: string;
  data: Uint8Array<ArrayBuffer>;
};

export type FileResult = {
  name: string;
  mime: string;
  bytes: Uint8Array<ArrayBuffer>;
  width: number;
  height: number;
  upscaleSkipped: boolean;
};

export type ItemStatus =
  | "pending"
  | "running"
  | "done"
  | "failed"
  | "cancelled";

export type BatchEvent = {
  index: number;
  status: ItemStatus;
  result?: FileResult;
  error?: WorkflowErrorCode;
};

export async function runFile(
  steps: readonly ResolvedStep[],
  file: FileInput,
  ctx: RunContext,
  onStep?: (index: number, count: number) => void,
): Promise<FileResult> {
  let value: AnyValue = { kind: "bytes", ...file };
  let size = { width: 0, height: 0 };
  let upscaleSkipped = false;
  for (const [index, step] of steps.entries()) {
    if (ctx.signal.aborted) throw failure("cancelled");
    onStep?.(index, steps.length);
    value = await step.capability.run(value, step.options, ctx);
    if (value.kind === "image") {
      size = { width: value.pixels.width, height: value.pixels.height };
      upscaleSkipped = value.upscaleSkipped;
    }
  }
  if (value.kind !== "bytes") throw failure("invalid_workflow");
  return {
    name: value.name,
    mime: value.mime,
    bytes: value.data,
    ...size,
    upscaleSkipped,
  };
}

/** One file at a time keeps peak memory at a single decoded image. */
export async function runBatch<F>(
  files: readonly F[],
  execute: (file: F, index: number) => Promise<FileResult>,
  options: { signal: AbortSignal; onItem(event: BatchEvent): void },
): Promise<void> {
  for (const [index, file] of files.entries()) {
    if (options.signal.aborted) return;
    options.onItem({ index, status: "running" });
    try {
      const result = await execute(file, index);
      options.onItem({ index, status: "done", result });
    } catch (error) {
      const code = codeOf(error);
      options.onItem({
        index,
        status: code === "cancelled" ? "cancelled" : "failed",
        error: code,
      });
    }
  }
}
