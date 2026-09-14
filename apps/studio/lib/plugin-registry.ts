import { parsePluginManifest, type PluginManifest } from "@repo/plugin-sdk";
import aiChatManifestRaw from "@repo/plugin-ai-chat/manifest.json";
import backgroundRemoverManifestRaw from "@repo/plugin-background-remover/manifest.json";
import imageAdjustManifestRaw from "@repo/plugin-image-adjust/manifest.json";
import imageMosaicManifestRaw from "@repo/plugin-image-mosaic/manifest.json";
import imageOptimizeManifestRaw from "@repo/plugin-image-optimize/manifest.json";
import imagePrivacyManifestRaw from "@repo/plugin-image-privacy/manifest.json";
import imageWatermarkManifestRaw from "@repo/plugin-image-watermark/manifest.json";
import pdfToolkitManifestRaw from "@repo/plugin-pdf-toolkit/manifest.json";
import videoCompressManifestRaw from "@repo/plugin-video-compress/manifest.json";
import videoResizeManifestRaw from "@repo/plugin-video-resize/manifest.json";

export function buildRegistry(rawManifests: unknown[]): PluginManifest[] {
  const manifests = rawManifests.map((entry) => parsePluginManifest(entry));
  const seen = new Set<string>();
  for (const manifest of manifests) {
    if (seen.has(manifest.id)) {
      throw new Error(`Duplicate plugin manifest id: ${manifest.id}`);
    }
    seen.add(manifest.id);
  }
  return manifests;
}

export const pluginRegistry: PluginManifest[] = buildRegistry([
  imageOptimizeManifestRaw,
  imagePrivacyManifestRaw,
  imageMosaicManifestRaw,
  imageAdjustManifestRaw,
  imageWatermarkManifestRaw,
  backgroundRemoverManifestRaw,
  pdfToolkitManifestRaw,
  videoCompressManifestRaw,
  videoResizeManifestRaw,
  aiChatManifestRaw,
]);

export const pluginRoutes: Record<string, string> = {
  "dev.dabang.image.optimize": "/image-optimize",
  "dev.dabang.image.privacy": "/image-privacy",
  "dev.dabang.image.mosaic": "/image-mosaic",
  "dev.dabang.image.adjust": "/image-adjust",
  "dev.dabang.image.watermark": "/image-watermark",
  "dev.dabang.image.background-remover": "/background-remover",
  "dev.dabang.pdf.toolkit": "/pdf-toolkit",
  "dev.dabang.video.compress": "/video-compress",
  "dev.dabang.video.resize": "/video-resize",
  "dev.dabang.ai.chat": "/ai-chat",
};

export function describeNetwork(network: PluginManifest["network"]): string {
  if (network === false)
    return "No network access — files never leave this device.";
  if (network === "model-download-only")
    return "One-time model download, then fully on-device.";
  if (network === "optional-model-download")
    return "Local-first — optional one-time model download only if you use it.";
  return "Requires network access.";
}
