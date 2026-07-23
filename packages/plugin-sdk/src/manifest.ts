import { z } from "zod";

export const pluginManifestSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().min(1),
  description: z.string().min(1),
  entry: z.string().min(1),
  wasm: z.string().min(1).optional(),
  permissions: z.array(z.enum(["file:read", "file:write"])),
  network: z.union([z.boolean(), z.literal("model-download-only")]),
  inputs: z.array(z.string()),
  outputs: z.array(z.string()),
  capabilities: z.array(
    z.enum(["batch", "offline", "chat", "streaming"]),
  ),
});

export type PluginManifest = z.infer<typeof pluginManifestSchema>;

export function parsePluginManifest(data: unknown): PluginManifest {
  return pluginManifestSchema.parse(data);
}
