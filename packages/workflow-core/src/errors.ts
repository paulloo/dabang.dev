export const WORKFLOW_ERROR_CODES = [
  "decode_failed",
  "model_not_ready",
  "size_limit_unreachable",
  "invalid_workflow",
  "unknown_capability",
  "cancelled",
  "engine_missing",
  "ollama_unreachable",
  "path_outside_workspace",
  "process_failed",
  "checksum_mismatch",
  "unsupported_runtime",
  "dag_cycle",
  "unknown_step_ref",
  "kind_mismatch",
  "invalid_options",
  "adapter_untrusted",
  "adapter_hash_mismatch",
  "approval_required",
  "external_mcp_failed",
  "forbidden_network",
  "pro_required",
  "license_required",
  "invalid_cron",
  "recipe_limit_reached",
  "automation_paused_untrusted",
  "internal_error",
] as const;

export type WorkflowErrorCode = (typeof WORKFLOW_ERROR_CODES)[number];

/**
 * Standardized CLI & Envelope exit codes:
 * - 0: success
 * - 1: execution / runtime failure
 * - 2: parameter / recipe / validation error
 * - 3: missing local engine / external dependency
 * - 4: authorization / trust / destructive approval / license required
 */
export const CLI_EXIT_CODES = {
  SUCCESS: 0,
  EXECUTION_ERROR: 1,
  VALIDATION_ERROR: 2,
  DEPENDENCY_MISSING: 3,
  AUTH_OR_LICENSE_REQUIRED: 4,
} as const;

export type CliExitCode = (typeof CLI_EXIT_CODES)[keyof typeof CLI_EXIT_CODES];

const VALIDATION_ERROR_CODES = new Set<WorkflowErrorCode>([
  "invalid_workflow",
  "unknown_capability",
  "dag_cycle",
  "unknown_step_ref",
  "kind_mismatch",
  "invalid_options",
  "invalid_cron",
  "unsupported_runtime",
  "path_outside_workspace",
]);

const DEPENDENCY_MISSING_CODES = new Set<WorkflowErrorCode>([
  "engine_missing",
  "ollama_unreachable",
]);

const AUTH_OR_LICENSE_CODES = new Set<WorkflowErrorCode>([
  "adapter_untrusted",
  "adapter_hash_mismatch",
  "approval_required",
  "pro_required",
  "license_required",
  "recipe_limit_reached",
  "automation_paused_untrusted",
  "forbidden_network",
]);

export function exitCodeForError(code: WorkflowErrorCode): CliExitCode {
  if (VALIDATION_ERROR_CODES.has(code)) return CLI_EXIT_CODES.VALIDATION_ERROR;
  if (DEPENDENCY_MISSING_CODES.has(code)) {
    return CLI_EXIT_CODES.DEPENDENCY_MISSING;
  }
  if (AUTH_OR_LICENSE_CODES.has(code)) {
    return CLI_EXIT_CODES.AUTH_OR_LICENSE_REQUIRED;
  }
  return CLI_EXIT_CODES.EXECUTION_ERROR;
}

// Only the message string survives postMessage, so codes travel as a prefixed message.
const PREFIX = "wf:";

export function failure(code: WorkflowErrorCode): Error {
  return new Error(`${PREFIX}${code}`);
}

export function codeOf(error: unknown): WorkflowErrorCode {
  if (error instanceof DOMException && error.name === "AbortError") {
    return "cancelled";
  }
  const message = error instanceof Error ? error.message : String(error);
  const code = message.startsWith(PREFIX) ? message.slice(PREFIX.length) : "";
  return (WORKFLOW_ERROR_CODES as readonly string[]).includes(code)
    ? (code as WorkflowErrorCode)
    : "internal_error";
}
