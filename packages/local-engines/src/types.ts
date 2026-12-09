import type { EngineId } from "@repo/workflow-core";

export type EngineSource =
  | "env-override"
  | "system-path"
  | "managed-cache"
  | "local-service"
  | "missing";

export type EngineAccelerator = "metal" | "cuda" | "vulkan" | "cpu" | "unknown";

export type ManagedAssetSpec = {
  id: string;
  label: string;
  kind: "binary" | "model";
  url: string;
  sha256: string;
  sizeBytes: number;
  filename: string;
  license: string;
  platform?: `${NodeJS.Platform}-${string}`;
};

export type EngineStatus = {
  id: EngineId;
  kind: "binary" | "service";
  available: boolean;
  source: EngineSource;
  executablePath?: string;
  version?: string;
  accelerator?: EngineAccelerator;
  endpoint?: string;
  models?: readonly string[];
  installable: boolean;
  installHint?: string;
  license: string;
  errorCode?: string;
};

export type DownloadProgress = {
  assetId: string;
  receivedBytes: number;
  totalBytes: number;
  pct: number;
  stage: "downloading" | "verifying" | "done";
};

export type LocalEngineConfig = {
  /** Base directory for Dabang local data (defaults to ~/.dabang). */
  homeDir: string;
  /** Directory for managed binaries (defaults to <homeDir>/engines). */
  enginesDir: string;
  /** Directory for managed models (defaults to <homeDir>/models). */
  modelsDir: string;
  /** Explicit allowlisted local/LAN LLM endpoints. */
  llmEndpoints: readonly string[];
  /** Optional explicit overrides for binary paths. */
  binaryOverrides?: Partial<Record<"ffmpeg" | "whisper-cpp", string>>;
};
