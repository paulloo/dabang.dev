import { z } from "zod";
import { kindSchema } from "@repo/workflow-core";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export function isLoopbackUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    return LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

const jsonSchemaPropSchema = z.object({
  type: z.enum(["string", "number", "integer", "boolean"]),
  enum: z.array(z.union([z.string(), z.number()])).optional(),
  default: z.union([z.string(), z.number(), z.boolean()]).optional(),
  description: z.string().optional(),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
  /** Anchored ECMAScript regex the whole string must match (strings only). */
  pattern: z.string().max(256).optional(),
  maxLength: z.number().int().min(0).max(100_000).optional(),
});

// Hard ceiling for any declarative string option passed into argv.
const DEFAULT_STRING_MAX_LENGTH = 4096;

export const declarativeOptionsSchema = z.object({
  type: z.literal("object").default("object"),
  properties: z.record(z.string().min(1), jsonSchemaPropSchema).default({}),
  required: z.array(z.string().min(1)).optional(),
});

export type DeclarativeOptionsSchema = z.infer<typeof declarativeOptionsSchema>;

/** Compiles a declarative JSON-Schema subset into a runtime Zod validator. */
export function compileDeclarativeOptionsSchema(
  schema?: DeclarativeOptionsSchema,
): z.ZodObject<Record<string, z.ZodType>> {
  const shape: Record<string, z.ZodType> = {};
  if (!schema) return z.object(shape);
  const req = new Set(schema.required ?? []);
  for (const [key, prop] of Object.entries(schema.properties)) {
    let field: z.ZodType;
    if (prop.enum && prop.enum.length > 0) {
      field = z.union(
        prop.enum.map((v) => z.literal(v)) as [
          z.ZodLiteral<string | number>,
          ...z.ZodLiteral<string | number>[],
        ],
      );
    } else if (prop.type === "string") {
      let str = z.string().max(prop.maxLength ?? DEFAULT_STRING_MAX_LENGTH);
      if (prop.pattern) {
        let re: RegExp;
        try {
          re = new RegExp(`^(?:${prop.pattern})$`, "u");
        } catch {
          // An invalid pattern must never silently allow everything.
          re = /^(?!)$/;
        }
        str = str.regex(re);
      }
      field = str;
    } else if (prop.type === "integer") {
      let num = z.number().int();
      if (prop.minimum !== undefined) num = num.min(prop.minimum);
      if (prop.maximum !== undefined) num = num.max(prop.maximum);
      field = num;
    } else if (prop.type === "number") {
      let num = z.number();
      if (prop.minimum !== undefined) num = num.min(prop.minimum);
      if (prop.maximum !== undefined) num = num.max(prop.maximum);
      field = num;
    } else {
      field = z.boolean();
    }
    if (prop.description) {
      field = field.describe(prop.description);
    }
    if (prop.default !== undefined) {
      field = field.default(prop.default as never);
    } else if (!req.has(key)) {
      field = field.optional();
    }
    shape[key] = field;
  }
  return z.object(shape);
}

const permissionsSchema = z.object({
  filesystem: z
    .enum(["none", "workspace-only", "declared-by-server"])
    .default("workspace-only"),
  network: z.enum(["none", "localhost-only", "outbound"]).default("none"),
});

const baseAdapterFields = {
  apiVersion: z.literal("dabang.dev/adapter/v1"),
  id: z
    .string()
    .regex(
      /^[a-zA-Z0-9][a-zA-Z0-9:._-]{0,63}$/,
      "Adapter id must be alphanumeric/namespaced (e.g. 'pandoc' or 'mcp:local-notes').",
    ),
  name: z.string().min(1).max(120),
  description: z.string().max(500).optional(),
  license: z.string().min(1).default("External"),
  permissions: permissionsSchema.default({
    filesystem: "workspace-only",
    network: "none",
  }),
};

export const cliCapabilitySchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  input: kindSchema.optional(),
  inputs: z.record(z.string().min(1), kindSchema).optional(),
  output: kindSchema,
  outputMime: z.string().optional(),
  optionsSchema: declarativeOptionsSchema.optional(),
  exec: z.object({
    argv: z.array(z.string().min(1)).min(1),
    outputExt: z.string().startsWith(".").optional(),
    timeoutSec: z.number().int().min(1).max(3600).default(120),
    readsStdout: z.boolean().optional(),
  }),
});

export const cliAdapterManifestSchema = z.object({
  ...baseAdapterFields,
  transport: z.literal("cli"),
  detect: z.object({
    envOverride: z.string().min(1).optional(),
    binary: z.string().min(1),
    versionArgs: z.array(z.string()).default(["--version"]),
    versionRegex: z.string().optional(),
    installHint: z.string().optional(),
  }),
  capabilities: z.array(cliCapabilitySchema).min(1),
});

export const localHttpCapabilitySchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  input: kindSchema.optional(),
  inputs: z.record(z.string().min(1), kindSchema).optional(),
  output: kindSchema,
  outputMime: z.string().optional(),
  optionsSchema: declarativeOptionsSchema.optional(),
  http: z.object({
    method: z.enum(["GET", "POST"]).default("POST"),
    path: z.string().startsWith("/"),
    bodyTemplate: z.record(z.string(), z.unknown()).optional(),
    responsePath: z.string().optional(),
    timeoutSec: z.number().int().min(1).max(600).default(120),
  }),
});

export const localHttpAdapterManifestSchema = z.object({
  ...baseAdapterFields,
  transport: z.literal("local-http"),
  detect: z.object({
    probes: z
      .array(
        z.object({
          name: z.string().min(1),
          url: z.string().url(),
        }),
      )
      .min(1),
  }),
  capabilities: z.array(localHttpCapabilitySchema).default([]),
});

export const externalMcpCapabilitySchema = z.object({
  id: z.string().min(1),
  mcpTool: z.string().min(1),
  description: z.string().min(1),
  input: kindSchema.optional(),
  inputs: z.record(z.string().min(1), kindSchema).optional(),
  output: kindSchema,
  outputMime: z.string().optional(),
  optionsSchema: declarativeOptionsSchema.optional(),
  argMapping: z.record(z.string().min(1), z.string()).default({}),
  timeoutSec: z.number().int().min(1).max(600).default(60),
});

export const externalMcpAdapterManifestSchema = z.object({
  ...baseAdapterFields,
  transport: z.literal("external-mcp"),
  server: z.discriminatedUnion("mode", [
    z.object({
      mode: z.literal("stdio"),
      command: z.string().min(1),
      args: z.array(z.string()).default([]),
    }),
    z.object({
      mode: z.literal("streamable-http"),
      url: z.string().url(),
    }),
  ]),
  capabilities: z.array(externalMcpCapabilitySchema).min(1),
});

export const adapterManifestSchema = z.discriminatedUnion("transport", [
  cliAdapterManifestSchema,
  localHttpAdapterManifestSchema,
  externalMcpAdapterManifestSchema,
]);

export type CliAdapterManifest = z.infer<typeof cliAdapterManifestSchema>;
export type LocalHttpAdapterManifest = z.infer<
  typeof localHttpAdapterManifestSchema
>;
export type ExternalMcpAdapterManifest = z.infer<
  typeof externalMcpAdapterManifestSchema
>;
export type AdapterManifest = z.infer<typeof adapterManifestSchema>;

export type AdapterTrustSource = "builtin" | "workspace" | "user";

export type LoadedAdapter = {
  manifest: AdapterManifest;
  source: AdapterTrustSource;
  filePath: string;
  sha256: string;
};
