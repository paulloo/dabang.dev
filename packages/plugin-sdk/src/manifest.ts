import { z } from "zod";

// Localised overrides for user-facing manifest text. `name`/`description` stay
// the English source of truth; other locales are optional and fall back to it.
const manifestTranslationSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
});

export const pluginManifestSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  version: z.string().min(1),
  description: z.string().min(1),
  entry: z.string().min(1),
  wasm: z.string().min(1).optional(),
  permissions: z.array(z.enum(["file:read", "file:write"])),
  network: z.union([
    z.boolean(),
    z.literal("model-download-only"),
    // 核心功能运行期零网络请求；仅当用户主动触发某个可选功能时才一次性下载模型。
    z.literal("optional-model-download"),
  ]),
  inputs: z.array(z.string()),
  outputs: z.array(z.string()),
  capabilities: z.array(z.enum(["batch", "offline", "chat", "streaming"])),
  translations: z
    .object({ zh: manifestTranslationSchema })
    .partial()
    .optional(),
});

export type PluginManifest = z.infer<typeof pluginManifestSchema>;

export function parsePluginManifest(data: unknown): PluginManifest {
  return pluginManifestSchema.parse(data);
}
