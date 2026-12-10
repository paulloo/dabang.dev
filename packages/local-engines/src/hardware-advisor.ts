import os from "node:os";
import type { EngineAccelerator, EngineStatus } from "./types";

export type HardwareProfile = {
  platform: NodeJS.Platform;
  arch: string;
  totalMemoryGb: number;
  cpuCount: number;
  accelerator: EngineAccelerator;
  recommendedWhisperModel: "ggml-tiny" | "ggml-base" | "ggml-small";
  recommendedLlmTier: string;
  reason: string;
};

export function adviseHardwareProfile(input?: {
  platform?: NodeJS.Platform;
  arch?: string;
  totalMemoryBytes?: number;
  cpuCount?: number;
  engines?: readonly EngineStatus[];
}): HardwareProfile {
  const platform = input?.platform ?? process.platform;
  const arch = input?.arch ?? process.arch;
  const totalMemoryBytes = input?.totalMemoryBytes ?? os.totalmem();
  const cpuCount = input?.cpuCount ?? os.cpus().length;
  const totalMemoryGb = Math.round((totalMemoryBytes / 1024 ** 3) * 10) / 10;

  let accelerator: EngineAccelerator = "cpu";
  const detectedAccel = input?.engines?.find(
    (e) =>
      e.accelerator && e.accelerator !== "unknown" && e.accelerator !== "cpu",
  )?.accelerator;
  if (detectedAccel) {
    accelerator = detectedAccel;
  } else if (platform === "darwin" && arch === "arm64") {
    accelerator = "metal";
  }

  if (
    totalMemoryGb >= 16 &&
    (accelerator === "metal" || accelerator === "cuda")
  ) {
    return {
      platform,
      arch,
      totalMemoryGb,
      cpuCount,
      accelerator,
      recommendedWhisperModel: "ggml-small",
      recommendedLlmTier: "7B-14B Q4_K_M (e.g. qwen2.5:7b / llama3.1:8b)",
      reason: `${totalMemoryGb} GB RAM with ${accelerator.toUpperCase()} acceleration handles small Whisper and 7B-14B local LLMs smoothly.`,
    };
  }

  if (totalMemoryGb >= 12) {
    return {
      platform,
      arch,
      totalMemoryGb,
      cpuCount,
      accelerator,
      recommendedWhisperModel: "ggml-base",
      recommendedLlmTier: "3B-7B Q4_K_M (e.g. qwen2.5:7b / phi4-mini)",
      reason: `${totalMemoryGb} GB RAM balances quality and latency best with ggml-base and 3B-7B quantized models.`,
    };
  }

  return {
    platform,
    arch,
    totalMemoryGb,
    cpuCount,
    accelerator,
    recommendedWhisperModel: "ggml-tiny",
    recommendedLlmTier: "1.5B-3B Q4_K_M (e.g. qwen2.5:3b / llama3.2:3b)",
    reason: `${totalMemoryGb} GB RAM fits lightweight ggml-tiny and 1.5B-3B local models without swapping.`,
  };
}
