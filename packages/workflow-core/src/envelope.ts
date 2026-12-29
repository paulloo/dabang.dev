import { z } from "zod";
import {
  CLI_EXIT_CODES,
  exitCodeForError,
  WORKFLOW_ERROR_CODES,
  type CliExitCode,
  type WorkflowErrorCode,
} from "./errors";
import { ALL_KINDS } from "./kinds";

export const executionArtifactSchema = z.object({
  name: z.string().min(1),
  relPath: z.string(),
  kind: z.enum(ALL_KINDS),
  mime: z.string().min(1),
  size: z.number().int().nonnegative(),
  sha256: z.string().optional(),
  role: z.enum(["review-primary", "artifact"]).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export const executionStatsSchema = z.object({
  durationMs: z.number().int().nonnegative(),
  localComputeMs: z.number().int().nonnegative(),
  inputCount: z.number().int().nonnegative(),
  inputBytes: z.number().int().nonnegative(),
  outputCount: z.number().int().nonnegative(),
  outputBytes: z.number().int().nonnegative(),
});

export const executionErrorSchema = z.object({
  code: z.enum(WORKFLOW_ERROR_CODES),
  message: z.string(),
  hint: z.string().optional(),
  requiredEntitlement: z.string().optional(),
  installHint: z.string().optional(),
  upgradeUrl: z.string().optional(),
});

export const executionResultEnvelopeSchema = z.object({
  schemaVersion: z.literal("1.0"),
  ok: z.boolean(),
  capability: z.string().min(1),
  jobId: z.string().min(1).optional(),
  status: z.enum(["queued", "running", "done", "cancelled", "error"]),
  exitCode: z.union([
    z.literal(0),
    z.literal(1),
    z.literal(2),
    z.literal(3),
    z.literal(4),
  ]),
  summary: z.string(),
  stats: executionStatsSchema,
  artifacts: z.array(executionArtifactSchema),
  data: z.unknown().optional(),
  warnings: z.array(z.string()),
  error: executionErrorSchema.nullable(),
  reviewUrl: z.string().optional(),
});

export type ExecutionArtifact = z.infer<typeof executionArtifactSchema>;
export type ExecutionStats = z.infer<typeof executionStatsSchema>;
export type ExecutionError = z.infer<typeof executionErrorSchema>;
export type ExecutionResultEnvelope = z.infer<
  typeof executionResultEnvelopeSchema
>;

export function createSuccessEnvelope(args: {
  capability: string;
  jobId?: string;
  status?: "queued" | "done";
  summary: string;
  stats: ExecutionStats;
  artifacts: ExecutionArtifact[];
  data?: unknown;
  warnings?: string[];
  reviewUrl?: string;
}): ExecutionResultEnvelope {
  return {
    schemaVersion: "1.0",
    ok: true,
    capability: args.capability,
    ...(args.jobId ? { jobId: args.jobId } : {}),
    status: args.status ?? "done",
    exitCode: CLI_EXIT_CODES.SUCCESS,
    summary: args.summary,
    stats: args.stats,
    artifacts: args.artifacts,
    ...(args.data !== undefined ? { data: args.data } : {}),
    warnings: args.warnings ?? [],
    error: null,
    ...(args.reviewUrl ? { reviewUrl: args.reviewUrl } : {}),
  };
}

export function createErrorEnvelope(args: {
  capability: string;
  jobId?: string;
  code: WorkflowErrorCode;
  message: string;
  hint?: string;
  requiredEntitlement?: string;
  installHint?: string;
  upgradeUrl?: string;
  exitCode?: CliExitCode;
  stats?: Partial<ExecutionStats>;
  artifacts?: ExecutionArtifact[];
  warnings?: string[];
  reviewUrl?: string;
}): ExecutionResultEnvelope {
  return {
    schemaVersion: "1.0",
    ok: false,
    capability: args.capability,
    ...(args.jobId ? { jobId: args.jobId } : {}),
    status: args.code === "cancelled" ? "cancelled" : "error",
    exitCode: args.exitCode ?? exitCodeForError(args.code),
    summary: args.message,
    stats: {
      durationMs: args.stats?.durationMs ?? 0,
      localComputeMs: args.stats?.localComputeMs ?? 0,
      inputCount: args.stats?.inputCount ?? 0,
      inputBytes: args.stats?.inputBytes ?? 0,
      outputCount: args.stats?.outputCount ?? 0,
      outputBytes: args.stats?.outputBytes ?? 0,
    },
    artifacts: args.artifacts ?? [],
    warnings: args.warnings ?? [],
    error: {
      code: args.code,
      message: args.message,
      ...(args.hint ? { hint: args.hint } : {}),
      ...(args.requiredEntitlement
        ? { requiredEntitlement: args.requiredEntitlement }
        : {}),
      ...(args.installHint ? { installHint: args.installHint } : {}),
      ...(args.upgradeUrl ? { upgradeUrl: args.upgradeUrl } : {}),
    },
    ...(args.reviewUrl ? { reviewUrl: args.reviewUrl } : {}),
  };
}
