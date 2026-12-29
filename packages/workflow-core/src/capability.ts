import type { ZodType } from "zod";
import type { Pixels } from "@repo/image-core/pixels";
import type { AnyValue, Kind, KindValue, NamedInputMap } from "./kinds";

export type ImageFormat = "jpeg" | "png" | "webp";
export type Rect = { x: number; y: number; width: number; height: number };

/** Pixel compositing, injected so capabilities stay testable without a canvas. */
export type Raster = {
  compose(input: {
    source: Pixels;
    sourceRect: Rect;
    width: number;
    height: number;
    drawRect: Rect;
    /** "#rrggbb" fill painted first, or null for a transparent canvas. */
    background: string | null;
  }): Promise<Pixels>;
};

export type Codecs = {
  decode(
    data: Uint8Array<ArrayBuffer>,
    mime: string,
  ): Promise<{ pixels: Pixels; clamped: boolean }>;
  encode(
    pixels: Pixels,
    format: ImageFormat,
    options: { quality: number; background: string },
  ): Promise<Uint8Array<ArrayBuffer>>;
};

export type Segmenter = {
  cutout(pixels: Pixels): Promise<Pixels>;
};

export type Resources = {
  raster: Raster;
  codecs: Codecs;
  segmenter: Segmenter | null;
};

export type RunContext = {
  signal: AbortSignal;
  resources: Resources;
};

export type CapabilityRuntime = "any" | "browser-only" | "native-only";

export const BUILTIN_ENGINE_IDS = [
  "ffmpeg",
  "whisper-cpp",
  "ollama-compat",
] as const;

export type BuiltinEngineId = (typeof BUILTIN_ENGINE_IDS)[number];

/** Open namespaced engine identifier (e.g. "ffmpeg", "pandoc", "mcp:local-notes"). */
export type EngineId = string;

export type CapabilityInputMode = "per-file" | "file-set" | "named-map";

export type CapabilityEntitlement =
  | "free"
  | "pdf-pro"
  | "image-pro"
  | "video-pro"
  | "qa-pro"
  | "automation-pro";

export type CapabilityPermissions = {
  filesystem: "none" | "read-only" | "workspace-write";
  network: "none" | "localhost-only" | "outbound";
};

/** Lightweight capability metadata usable for static DAG validation without runtime bindings. */
export type CapabilitySpec = {
  id: string;
  kit?: string;
  cliAlias?: string;
  title?: string;
  description?: string;
  runtime?: CapabilityRuntime;
  entitlement?: CapabilityEntitlement;
  inputMode?: CapabilityInputMode;
  requiredEngines?: readonly EngineId[];
  permissions?: CapabilityPermissions;
  /** Primary single-input kind (used when step `in` is a single reference). */
  input?: Kind;
  /** Named multi-input slots (used when step `in` is a map, e.g. { video: "file-ref", subtitles: "subtitles" }). */
  inputs?: Readonly<Record<string, Kind>>;
  output: Kind;
  /** Optional Zod schema or JSON-Schema-like validator for options. */
  optionsSchema?: ZodType<unknown>;
};

/** Runtime execution context supplied by the Core Runtime to Kit capabilities. */
export type KitExecutionContext = {
  jobId: string;
  stepId: string;
  rootId: string;
  outputDirRel: string;
  outputDirAbs: string;
  signal: AbortSignal;
  /** Resolves a workspace-relative read path through WorkspaceGuard. */
  resolveRead(relPath: string, rootId?: string): Promise<string>;
  /** Resolves a workspace-relative write path through WorkspaceGuard (creates parent dirs). */
  resolveWrite(
    relPath: string,
    rootId?: string,
  ): Promise<{ absPath: string; relPath: string }>;
  /** Computes a workspace-relative output path under the job's isolated output directory. */
  outputPath(fileName: string): Promise<{ absPath: string; relPath: string }>;
  onProgress?: (pct: number, detail?: string) => void;
  onLog?: (level: "info" | "warn" | "error", message: string) => void;
};

/** Standard return value from a Kit capability execution. */
export type KitCapabilityExecutionOutput = {
  value: AnyValue;
  summary?: string;
  warnings?: string[];
  metadata?: Record<string, unknown>;
};

/** Self-contained capability definition exported by a Dabang Kit package (builtin or external SPI). */
export type KitCapabilityDefinition = {
  id: string;
  kit: string;
  cliAlias?: string;
  title: string;
  description: string;
  runtime?: CapabilityRuntime;
  entitlement: CapabilityEntitlement;
  inputMode: CapabilityInputMode;
  input?: Kind;
  inputs?: Readonly<Record<string, Kind>>;
  output: Kind;
  requiredEngines: readonly EngineId[];
  permissions: CapabilityPermissions;
  optionsSchema: ZodType<unknown>;
  execute(args: {
    input: AnyValue | NamedInputMap;
    options: Record<string, unknown>;
    ctx: KitExecutionContext;
  }): Promise<KitCapabilityExecutionOutput>;
};

/** Manifest exported by a Dabang Capability Kit (e.g. @repo/kit-pdf, @dabang/kit-pdf-pro). */
export type KitManifest = {
  schemaVersion: 1;
  id: string;
  name: string;
  version: string;
  description: string;
  license: string;
  capabilities: readonly KitCapabilityDefinition[];
};

export type Capability<I extends Kind, O extends Kind, Opt> = {
  id: string;
  description?: string;
  runtime?: CapabilityRuntime;
  requiredEngines?: readonly EngineId[];
  input: I;
  inputs?: Readonly<Record<string, Kind>>;
  output: O;
  optionsSchema: ZodType<Opt>;
  run(
    value: KindValue<I>,
    options: Opt,
    ctx: RunContext,
  ): Promise<KindValue<O>>;
};

export type AnyCapability = {
  id: string;
  description?: string;
  runtime?: CapabilityRuntime;
  requiredEngines?: readonly EngineId[];
  input: Kind;
  inputs?: Readonly<Record<string, Kind>>;
  output: Kind;
  optionsSchema: ZodType<unknown>;
  run(value: AnyValue, options: unknown, ctx: RunContext): Promise<AnyValue>;
};

// Erases the generics for the registry. Sound because validateWorkflow only ever
// passes a capability values of its declared input kind and options its schema accepted.
export function defineCapability<I extends Kind, O extends Kind, Opt>(
  capability: Capability<I, O, Opt>,
): AnyCapability {
  return capability as unknown as AnyCapability;
}
