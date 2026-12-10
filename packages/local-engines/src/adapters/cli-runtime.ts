import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { failure, type AnyValue } from "@repo/workflow-core";
import { findInPath, isExecutableFile, spawnSafe } from "../process";
import type { EngineStatus } from "../types";
import {
  compileDeclarativeOptionsSchema,
  type CliAdapterManifest,
} from "./manifest-schema";
import { expandArgvTemplate } from "./template-argv";

export type CliRuntimeDeps = {
  spawn?: typeof spawnSafe;
  findInPathFn?: typeof findInPath;
  isExecutableFn?: typeof isExecutableFile;
  env?: NodeJS.ProcessEnv;
};

export async function resolveCliAdapterExecutable(
  manifest: CliAdapterManifest,
  deps: CliRuntimeDeps = {},
): Promise<{ path: string; source: "env-override" | "system-path" } | null> {
  const env = deps.env ?? process.env;
  const checkExec = deps.isExecutableFn ?? isExecutableFile;
  const findPath = deps.findInPathFn ?? findInPath;

  if (manifest.detect.envOverride) {
    const override = env[manifest.detect.envOverride]?.trim();
    if (override && (await checkExec(override))) {
      return { path: override, source: "env-override" };
    }
  }

  const fromPath = await findPath([manifest.detect.binary], env);
  if (fromPath) {
    return { path: fromPath, source: "system-path" };
  }
  return null;
}

export async function detectCliAdapter(
  manifest: CliAdapterManifest,
  deps: CliRuntimeDeps = {},
): Promise<EngineStatus> {
  const resolved = await resolveCliAdapterExecutable(manifest, deps);
  if (!resolved) {
    return {
      id: manifest.id,
      kind: "binary",
      available: false,
      source: "missing",
      installable: false,
      installHint:
        manifest.detect.installHint ??
        `Install '${manifest.detect.binary}' and ensure it is in PATH.`,
      license: manifest.license,
      errorCode: "engine_missing",
    };
  }

  let version: string | undefined;
  try {
    const run = deps.spawn ?? spawnSafe;
    const res = await run(resolved.path, manifest.detect.versionArgs, {
      timeoutMs: 5000,
    });
    const combined = `${res.stdout}\n${res.stderr}`;
    if (manifest.detect.versionRegex) {
      const m = new RegExp(manifest.detect.versionRegex, "i").exec(combined);
      version = m?.[1] ?? m?.[0];
    } else {
      version = combined.trim().split(/\r?\n/)[0]?.slice(0, 64);
    }
  } catch {
    // Version probe is best-effort.
  }

  return {
    id: manifest.id,
    kind: "binary",
    available: true,
    source: resolved.source,
    executablePath: resolved.path,
    version,
    installable: false,
    license: manifest.license,
  };
}

export type RunCliCapabilityArgs = {
  manifest: CliAdapterManifest;
  capabilityId: string;
  inputAbsPath?: string;
  inputName?: string;
  namedInputAbsPaths?: Readonly<Record<string, { path: string; name: string }>>;
  outputAbsPath: string;
  outputRelPath: string;
  rootId: string;
  workspaceRootAbs: string;
  rawOptions: Record<string, unknown>;
  signal: AbortSignal;
};

export async function runCliAdapterCapability(
  args: RunCliCapabilityArgs,
  deps: CliRuntimeDeps = {},
): Promise<AnyValue> {
  const cap = args.manifest.capabilities.find(
    (c) => c.id === args.capabilityId,
  );
  if (!cap) throw failure("unknown_capability");

  const resolved = await resolveCliAdapterExecutable(args.manifest, deps);
  if (!resolved) throw failure("engine_missing");

  const optSchema = compileDeclarativeOptionsSchema(cap.optionsSchema);
  const parsedOpts = optSchema.safeParse(args.rawOptions);
  if (!parsedOpts.success) throw failure("invalid_options");

  const argv = expandArgvTemplate(cap.exec.argv, {
    inputPath: args.inputAbsPath,
    inputName: args.inputName,
    namedInputs: args.namedInputAbsPaths,
    outputPath: args.outputAbsPath,
    workspaceRoot: args.workspaceRootAbs,
    options: parsedOpts.data,
  });

  const run = deps.spawn ?? spawnSafe;
  const proc = await run(resolved.path, argv, {
    signal: args.signal,
    timeoutMs: cap.exec.timeoutSec * 1000,
  });
  if (proc.exitCode !== 0) {
    throw failure("process_failed");
  }

  const outName = path.basename(args.outputAbsPath);
  if (cap.output === "text") {
    const content = cap.exec.readsStdout
      ? proc.stdout
      : await readFile(args.outputAbsPath, "utf8");
    const mime =
      cap.outputMime === "text/markdown" ? "text/markdown" : "text/plain";
    return {
      kind: "text",
      name: outName,
      mime,
      content,
    };
  }

  if (cap.output === "json") {
    const raw = cap.exec.readsStdout
      ? proc.stdout
      : await readFile(args.outputAbsPath, "utf8");
    return {
      kind: "json",
      name: outName,
      data: JSON.parse(raw) as unknown,
    };
  }

  if (cap.output === "subtitles") {
    const content = cap.exec.readsStdout
      ? proc.stdout
      : await readFile(args.outputAbsPath, "utf8");
    const format = outName.toLowerCase().endsWith(".vtt") ? "vtt" : "srt";
    return {
      kind: "subtitles",
      name: outName,
      format,
      content,
    };
  }

  const info = await stat(args.outputAbsPath);
  return {
    kind: "file-ref",
    rootId: args.rootId,
    relPath: args.outputRelPath,
    name: outName,
    mime: cap.outputMime ?? "application/octet-stream",
    size: info.size,
  };
}
