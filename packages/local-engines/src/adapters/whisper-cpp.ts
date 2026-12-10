import { readdir, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { failure } from "@repo/workflow-core";
import {
  findWhisperModelSpec,
  platformInstallHint,
  WHISPER_MODEL_MANIFEST,
} from "../manifest";
import { downloadVerifiedAsset } from "../downloader";
import {
  findInPath,
  isExecutableFile,
  spawnSafe,
  type SpawnSafeOptions,
  type SpawnSafeResult,
} from "../process";
import type {
  DownloadProgress,
  EngineAccelerator,
  EngineStatus,
  LocalEngineConfig,
} from "../types";

export type WhisperDeps = {
  spawn?: (
    executable: string,
    argv: readonly string[],
    options?: SpawnSafeOptions,
  ) => Promise<SpawnSafeResult>;
  findInPath?: typeof findInPath;
  isExecutable?: typeof isExecutableFile;
  fetchImpl?: typeof fetch;
};

export function whisperModelsDir(config: LocalEngineConfig): string {
  return path.join(config.modelsDir, "whisper");
}

export async function listInstalledWhisperModels(
  config: LocalEngineConfig,
): Promise<string[]> {
  try {
    const entries = await readdir(whisperModelsDir(config));
    return entries
      .filter((name) => name.startsWith("ggml-") && name.endsWith(".bin"))
      .map((name) => name.replace(/\.bin$/, ""))
      .sort();
  } catch {
    return [];
  }
}

export function parseWhisperProgress(line: string): number | null {
  const match = /progress\s*=\s*(\d{1,3})%/i.exec(line);
  if (!match) return null;
  return Math.max(0, Math.min(100, Number(match[1])));
}

export function detectAcceleratorFromOutput(output: string): EngineAccelerator {
  if (/metal/i.test(output)) return "metal";
  if (/cuda/i.test(output)) return "cuda";
  if (/vulkan/i.test(output)) return "vulkan";
  if (/cpu/i.test(output)) return "cpu";
  return "unknown";
}

export async function resolveWhisperExecutable(
  config: LocalEngineConfig,
  deps: WhisperDeps = {},
): Promise<{ path: string; source: EngineStatus["source"] } | null> {
  const checkExec = deps.isExecutable ?? isExecutableFile;
  const searchPath = deps.findInPath ?? findInPath;

  const override = config.binaryOverrides?.["whisper-cpp"];
  if (override && (await checkExec(override))) {
    return { path: override, source: "env-override" };
  }

  const fromPath = await searchPath(["whisper-cli", "whisper-cpp"]);
  if (fromPath) {
    return { path: fromPath, source: "system-path" };
  }

  const exeNames =
    process.platform === "win32"
      ? ["whisper-cli.exe", "whisper-cpp.exe"]
      : ["whisper-cli", "whisper-cpp"];
  for (const exe of exeNames) {
    const managed = path.join(config.enginesDir, "whisper-cpp", exe);
    if (await checkExec(managed)) {
      return { path: managed, source: "managed-cache" };
    }
  }
  return null;
}

export async function detectWhisperCpp(
  config: LocalEngineConfig,
  deps: WhisperDeps = {},
): Promise<EngineStatus> {
  const run = deps.spawn ?? spawnSafe;
  const [resolved, models] = await Promise.all([
    resolveWhisperExecutable(config, deps),
    listInstalledWhisperModels(config),
  ]);

  if (!resolved) {
    return {
      id: "whisper-cpp",
      kind: "binary",
      available: false,
      source: "missing",
      models,
      installable: true,
      installHint: platformInstallHint("whisper-cpp"),
      license: "MIT",
      errorCode: "engine_missing",
    };
  }

  try {
    const res = await run(resolved.path, ["--help"]);
    const combined = `${res.stdout}\n${res.stderr}`;
    return {
      id: "whisper-cpp",
      kind: "binary",
      available: res.exitCode === 0,
      source: resolved.source,
      executablePath: resolved.path,
      accelerator: detectAcceleratorFromOutput(combined),
      models,
      installable: true,
      license: "MIT",
      ...(res.exitCode === 0 ? {} : { errorCode: "process_failed" }),
    };
  } catch {
    return {
      id: "whisper-cpp",
      kind: "binary",
      available: false,
      source: resolved.source,
      executablePath: resolved.path,
      models,
      installable: true,
      installHint: platformInstallHint("whisper-cpp"),
      license: "MIT",
      errorCode: "process_failed",
    };
  }
}

export async function installWhisperModel(
  config: LocalEngineConfig,
  modelId: string,
  options: {
    signal?: AbortSignal;
    onProgress?: (progress: DownloadProgress) => void;
    fetchImpl?: typeof fetch;
  } = {},
): Promise<string> {
  const spec = findWhisperModelSpec(modelId);
  if (!spec) {
    throw failure("invalid_workflow");
  }
  return downloadVerifiedAsset(spec, {
    destDir: whisperModelsDir(config),
    signal: options.signal,
    fetchImpl: options.fetchImpl,
    onProgress: options.onProgress,
  });
}

export function listAvailableWhisperCatalog() {
  return WHISPER_MODEL_MANIFEST;
}

export type TranscribeOptions = {
  audioPath: string;
  outputPrefix: string;
  model: string;
  language?: string;
  format: "srt" | "vtt";
  signal?: AbortSignal;
  onProgress?: (pct: number) => void;
};

export async function transcribeWithWhisper(
  config: LocalEngineConfig,
  options: TranscribeOptions,
  deps: WhisperDeps = {},
): Promise<{ content: string; outputPath: string }> {
  if (
    !/^[a-zA-Z0-9._-]+$/.test(options.model) ||
    options.model.includes("..")
  ) {
    throw failure("path_outside_workspace");
  }

  const modelsDir = path.resolve(whisperModelsDir(config));
  const canonicalOrMissing = async (filePath: string): Promise<string> => {
    try {
      return await realpath(filePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return filePath;
      throw failure("path_outside_workspace");
    }
  };
  const isInsideModels = (root: string, target: string): boolean => {
    const relative = path.relative(
      process.platform === "win32" ? root.toLowerCase() : root,
      process.platform === "win32" ? target.toLowerCase() : target,
    );
    return (
      relative !== "" &&
      relative !== ".." &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative)
    );
  };
  const modelFile = options.model.endsWith(".bin")
    ? options.model
    : `${options.model}.bin`;
  const modelPath = path.resolve(modelsDir, modelFile);
  if (
    !isInsideModels(modelsDir, modelPath) ||
    !isInsideModels(
      await canonicalOrMissing(modelsDir),
      await canonicalOrMissing(modelPath),
    )
  ) {
    throw failure("path_outside_workspace");
  }

  const resolved = await resolveWhisperExecutable(config, deps);
  if (!resolved) throw failure("engine_missing");

  if (!(await (deps.isExecutable ?? isExecutableFile)(modelPath))) {
    // Models are regular readable files; re-check with readFile-style existence check via listInstalled.
    const installed = await listInstalledWhisperModels(config);
    const bare = modelFile.replace(/\.bin$/, "");
    if (!installed.includes(bare)) {
      throw failure("model_not_ready");
    }
  }

  const run = deps.spawn ?? spawnSafe;
  const formatFlag = options.format === "vtt" ? "--output-vtt" : "--output-srt";
  const argv = [
    "-m",
    modelPath,
    "-f",
    options.audioPath,
    "-of",
    options.outputPrefix,
    formatFlag,
    "-pp",
  ];
  if (options.language && options.language !== "auto") {
    argv.push("-l", options.language);
  }

  const res = await run(resolved.path, argv, {
    signal: options.signal,
    onStderrLine: (line) => {
      const pct = parseWhisperProgress(line);
      if (pct !== null) options.onProgress?.(pct);
    },
  });
  if (res.exitCode !== 0) throw failure("process_failed");

  const outputPath = `${options.outputPrefix}.${options.format}`;
  const content = await readFile(outputPath, "utf8");
  options.onProgress?.(100);
  return { content, outputPath };
}
