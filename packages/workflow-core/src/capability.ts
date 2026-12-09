import type { ZodType } from "zod";
import type { Pixels } from "@repo/image-core/pixels";
import type { AnyValue, Kind, KindValue } from "./kinds";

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
export type EngineId = "ffmpeg" | "whisper-cpp" | "ollama-compat";

export type Capability<I extends Kind, O extends Kind, Opt> = {
  id: string;
  description?: string;
  runtime?: CapabilityRuntime;
  requiredEngines?: readonly EngineId[];
  input: I;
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
