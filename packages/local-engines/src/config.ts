import { readFile, mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import type { LocalEngineConfig } from "./types";

export const DEFAULT_LLM_ENDPOINTS = [
  "http://127.0.0.1:11434",
  "http://127.0.0.1:1234",
  "http://127.0.0.1:8080",
] as const;

const persistedConfigSchema = z
  .object({
    llmEndpoints: z.array(z.string().url()).optional(),
    binaryOverrides: z
      .object({
        ffmpeg: z.string().min(1).optional(),
        "whisper-cpp": z.string().min(1).optional(),
      })
      .optional(),
  })
  .strict();

export type PersistedLocalConfig = z.infer<typeof persistedConfigSchema>;

export function defaultHomeDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.DABANG_HOME?.trim() || path.join(os.homedir(), ".dabang");
}

export async function loadLocalEngineConfig(
  overrides?: Partial<LocalEngineConfig>,
  env: NodeJS.ProcessEnv = process.env,
): Promise<LocalEngineConfig> {
  const homeDir = overrides?.homeDir ?? defaultHomeDir(env);
  const enginesDir =
    overrides?.enginesDir ??
    env.DABANG_ENGINES_DIR?.trim() ??
    path.join(homeDir, "engines");
  const modelsDir =
    overrides?.modelsDir ??
    env.DABANG_MODELS_DIR?.trim() ??
    path.join(homeDir, "models");

  let persisted: PersistedLocalConfig = {};
  try {
    const raw = await readFile(path.join(homeDir, "config.json"), "utf8");
    const parsed = persistedConfigSchema.safeParse(JSON.parse(raw));
    if (parsed.success) persisted = parsed.data;
  } catch {
    // Missing or unreadable config falls back to safe defaults.
  }

  const envEndpoints = env.DABANG_LLM_ENDPOINTS?.split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  const mergedEndpoints = Array.from(
    new Set([
      ...(overrides?.llmEndpoints ?? []),
      ...(envEndpoints ?? []),
      ...(persisted.llmEndpoints ?? []),
      ...DEFAULT_LLM_ENDPOINTS,
    ]),
  );

  const binaryOverrides: Partial<Record<"ffmpeg" | "whisper-cpp", string>> = {
    ...persisted.binaryOverrides,
    ...(env.DABANG_FFMPEG_PATH ? { ffmpeg: env.DABANG_FFMPEG_PATH } : {}),
    ...(env.DABANG_WHISPER_PATH
      ? { "whisper-cpp": env.DABANG_WHISPER_PATH }
      : {}),
    ...overrides?.binaryOverrides,
  };

  return {
    homeDir,
    enginesDir,
    modelsDir,
    llmEndpoints: mergedEndpoints,
    binaryOverrides,
  };
}

export async function savePersistedConfig(
  homeDir: string,
  config: PersistedLocalConfig,
): Promise<void> {
  const validated = persistedConfigSchema.parse(config);
  await mkdir(homeDir, { recursive: true });
  await writeFile(
    path.join(homeDir, "config.json"),
    `${JSON.stringify(validated, null, 2)}\n`,
    "utf8",
  );
}
