import type { CapabilityRuntime, EngineId } from "../capability";
import type { Workflow } from "../workflow";

export type Localized = { en: string; zh: string };

export type WorkflowTemplate = {
  id: string;
  slug: string;
  name: Localized;
  description: Localized;
  platformNote: Localized;
  /** Where the platform spec came from; re-verify against official docs before launch (spec FR-016). */
  sourceUrl: string;
  supportsBackgroundRemoval: boolean;
  runtime?: CapabilityRuntime;
  requiredEngines?: readonly EngineId[];
  acceptedExtensions?: readonly string[];
  summary: { aspect: string; size: string; format: string };
  workflow: Workflow;
};
