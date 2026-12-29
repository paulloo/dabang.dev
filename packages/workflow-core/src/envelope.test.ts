import { describe, expect, it } from "vitest";
import {
  CLI_EXIT_CODES,
  createErrorEnvelope,
  createSuccessEnvelope,
  executionResultEnvelopeSchema,
  exitCodeForError,
} from "../index";

describe("ExecutionResultEnvelope v1", () => {
  it("creates and validates a compliant success envelope", () => {
    const env = createSuccessEnvelope({
      capability: "pdf.merge",
      jobId: "job_abc123",
      summary: "Merged 2 PDFs into merged.pdf (6 pages).",
      stats: {
        durationMs: 120,
        localComputeMs: 118,
        inputCount: 2,
        inputBytes: 4096,
        outputCount: 1,
        outputBytes: 3900,
      },
      artifacts: [
        {
          name: "merged.pdf",
          relPath: "dabang-output/job_abc123/merged.pdf",
          kind: "file-ref",
          mime: "application/pdf",
          size: 3900,
          sha256: "e3b0c44298fc1c149afbf4c8996fb924",
          metadata: { pages: 6 },
        },
      ],
    });
    const parsed = executionResultEnvelopeSchema.safeParse(env);
    expect(parsed.success).toBe(true);
    expect(env.exitCode).toBe(0);
    expect(env.error).toBeNull();
  });

  it("maps error codes to standardized exit codes 1-4", () => {
    expect(exitCodeForError("process_failed")).toBe(
      CLI_EXIT_CODES.EXECUTION_ERROR,
    );
    expect(exitCodeForError("invalid_options")).toBe(
      CLI_EXIT_CODES.VALIDATION_ERROR,
    );
    expect(exitCodeForError("engine_missing")).toBe(
      CLI_EXIT_CODES.DEPENDENCY_MISSING,
    );
    expect(exitCodeForError("license_required")).toBe(
      CLI_EXIT_CODES.AUTH_OR_LICENSE_REQUIRED,
    );
    expect(exitCodeForError("adapter_untrusted")).toBe(
      CLI_EXIT_CODES.AUTH_OR_LICENSE_REQUIRED,
    );

    const err = createErrorEnvelope({
      capability: "pdf.redact",
      code: "license_required",
      message: "Capability 'pdf.redact' requires a Dabang PDF Pro license.",
      requiredEntitlement: "pdf-pro",
      upgradeUrl: "https://app.dabang.dev/pro?kit=pdf-pro",
    });
    expect(executionResultEnvelopeSchema.safeParse(err).success).toBe(true);
    expect(err.exitCode).toBe(4);
    expect(err.ok).toBe(false);
  });
});
