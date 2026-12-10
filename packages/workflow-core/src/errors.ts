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
  "invalid_cron",
  "recipe_limit_reached",
  "automation_paused_untrusted",
  "internal_error",
] as const;

export type WorkflowErrorCode = (typeof WORKFLOW_ERROR_CODES)[number];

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
