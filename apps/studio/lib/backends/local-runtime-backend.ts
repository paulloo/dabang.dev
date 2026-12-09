import {
  findAnyTemplate,
  type ExecutionBackend,
  type JobHandle,
  type JobProgressEvent,
  type RunTemplateRequest,
} from "@repo/workflow-core";
import {
  cancelLocalJob,
  streamLocalJobEvents,
  submitLocalJob,
} from "../runtime-client";

export function createLocalRuntimeBackend(
  fetchImpl: typeof fetch = fetch,
): ExecutionBackend {
  return {
    mode: "native-local",
    supportsTemplate(templateId: string): boolean {
      const tpl = findAnyTemplate(templateId);
      return tpl !== null && tpl.runtime === "native-only";
    },
    async runTemplate(
      input: RunTemplateRequest,
      onEvent: (event: JobProgressEvent) => void,
    ): Promise<JobHandle> {
      const inputs = input.inputs
        .filter(
          (item): item is { relPath: string; name: string; mime: string } =>
            typeof item.relPath === "string" && item.relPath.length > 0,
        )
        .map((item) => ({ relPath: item.relPath }));

      const { jobId } = await submitLocalJob(
        {
          targetType: "template",
          targetId: input.templateId,
          rootId: input.rootId ?? "default",
          inputs,
          options: input.options,
        },
        fetchImpl,
      );

      const done = streamLocalJobEvents(jobId, onEvent, fetchImpl);
      return {
        jobId,
        async cancel() {
          await cancelLocalJob(jobId, fetchImpl);
        },
        done,
      };
    },
  };
}
