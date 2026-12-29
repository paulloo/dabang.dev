import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import {
  failure,
  type KitCapabilityDefinition,
  type KitManifest,
} from "@repo/workflow-core";
import {
  optimizeImageToWebpNative,
  stripImageMetadataNative,
} from "./optimize";

export const imageStripExifOptionsSchema = z.object({});

export const imageOptimizeWasmOptionsSchema = z.object({
  targetWidth: z.number().int().min(16).max(8192).default(1600),
  quality: z.number().int().min(1).max(100).default(82),
});

function stemOf(filename: string): string {
  const base = path.basename(filename);
  const ext = path.extname(base);
  return ext ? base.slice(0, -ext.length) : base;
}

const stripExifCapability: KitCapabilityDefinition = {
  id: "image.strip-exif",
  kit: "image",
  cliAlias: "strip-exif",
  title: "Strip Image EXIF/XMP",
  description:
    "Losslessly remove EXIF/XMP/GPS metadata from JPEG, PNG, or WebP without re-encoding.",
  runtime: "any",
  entitlement: "free",
  inputMode: "per-file",
  input: "file-ref",
  output: "file-ref",
  requiredEngines: [],
  permissions: { filesystem: "workspace-write", network: "none" },
  optionsSchema: imageStripExifOptionsSchema,
  async execute({ input, options, ctx }) {
    if (!("kind" in input) || input.kind !== "file-ref") {
      throw failure("kind_mismatch");
    }
    imageStripExifOptionsSchema.parse(options);
    const absIn = await ctx.resolveRead(input.relPath, input.rootId);
    const raw = await readFile(absIn);
    const clean = stripImageMetadataNative(new Uint8Array(raw), input.mime);
    const ext = path.extname(input.name) || ".jpg";
    const out = await ctx.outputPath(`${stemOf(input.name)}.clean${ext}`);
    await writeFile(out.absPath, clean);
    return {
      value: {
        kind: "file-ref",
        rootId: ctx.rootId,
        relPath: out.relPath,
        name: path.basename(out.relPath),
        mime: input.mime,
        size: clean.byteLength,
      },
      summary: `Stripped metadata (${raw.byteLength} -> ${clean.byteLength} bytes) to ${out.relPath}`,
      metadata: {
        originalBytes: raw.byteLength,
        cleanBytes: clean.byteLength,
        bytesRemoved: Math.max(0, raw.byteLength - clean.byteLength),
      },
    };
  },
};

const optimizeWasmCapability: KitCapabilityDefinition = {
  id: "image.optimize-wasm",
  kit: "image",
  cliAlias: "optimize",
  title: "Optimize Image (Wasm -> WebP)",
  description:
    "Resize and convert JPEG/PNG/WebP to WebP using portable offline Rust Wasm (no native binaries required).",
  runtime: "any",
  entitlement: "free",
  inputMode: "per-file",
  input: "file-ref",
  output: "file-ref",
  requiredEngines: [],
  permissions: { filesystem: "workspace-write", network: "none" },
  optionsSchema: imageOptimizeWasmOptionsSchema,
  async execute({ input, options, ctx }) {
    if (!("kind" in input) || input.kind !== "file-ref") {
      throw failure("kind_mismatch");
    }
    const parsed = imageOptimizeWasmOptionsSchema.parse(options);
    const absIn = await ctx.resolveRead(input.relPath, input.rootId);
    const raw = await readFile(absIn);
    const opt = await optimizeImageToWebpNative(new Uint8Array(raw), {
      targetWidth: parsed.targetWidth,
      quality: parsed.quality,
    });
    const out = await ctx.outputPath(`${stemOf(input.name)}.webp`);
    await writeFile(out.absPath, opt.bytes);
    return {
      value: {
        kind: "file-ref",
        rootId: ctx.rootId,
        relPath: out.relPath,
        name: path.basename(out.relPath),
        mime: "image/webp",
        size: opt.bytes.byteLength,
      },
      summary: `Optimized image (${opt.width}x${opt.height}, ${opt.bytes.byteLength} bytes) to ${out.relPath}`,
      metadata: {
        width: opt.width,
        height: opt.height,
        originalBytes: raw.byteLength,
        outputBytes: opt.bytes.byteLength,
      },
    };
  },
};

export const imageKitManifest: KitManifest = {
  schemaVersion: 1,
  id: "image",
  name: "Dabang Image Kit (Free Core)",
  version: "0.1.0",
  description:
    "Zero-dependency lossless image EXIF stripping and portable Wasm WebP optimization.",
  license: "MIT",
  capabilities: [stripExifCapability, optimizeWasmCapability],
};
