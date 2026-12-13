import { DEFAULT_LOCALE, getMessages, type Locale } from "@repo/i18n";
import { parsePluginManifest, type PluginManifest } from "@repo/plugin-sdk";
import backgroundRemoverManifestRaw from "@repo/plugin-background-remover/manifest.json";
import imageAdjustManifestRaw from "@repo/plugin-image-adjust/manifest.json";
import imageConvertManifestRaw from "@repo/plugin-image-convert/manifest.json";
import imageMosaicManifestRaw from "@repo/plugin-image-mosaic/manifest.json";
import imageOptimizeManifestRaw from "@repo/plugin-image-optimize/manifest.json";
import imagePrivacyManifestRaw from "@repo/plugin-image-privacy/manifest.json";
import imageResizeManifestRaw from "@repo/plugin-image-resize/manifest.json";
import imageWatermarkManifestRaw from "@repo/plugin-image-watermark/manifest.json";
import pdfToolkitManifestRaw from "@repo/plugin-pdf-toolkit/manifest.json";
import videoCompressManifestRaw from "@repo/plugin-video-compress/manifest.json";
import videoResizeManifestRaw from "@repo/plugin-video-resize/manifest.json";
import { catalogMessages, networkKey } from "./messages";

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
  imageConvertManifestRaw,
  imageResizeManifestRaw,
  imagePrivacyManifestRaw,
  imageMosaicManifestRaw,
  imageAdjustManifestRaw,
  imageWatermarkManifestRaw,
  backgroundRemoverManifestRaw,
  pdfToolkitManifestRaw,
  videoCompressManifestRaw,
  videoResizeManifestRaw,
]);

export const pluginRoutes: Record<string, string> = {
  "dev.dabang.image.optimize": "/image-optimize",
  "dev.dabang.image.convert": "/image-convert",
  "dev.dabang.image.resize": "/image-resize",
  "dev.dabang.image.privacy": "/image-privacy",
  "dev.dabang.image.mosaic": "/image-mosaic",
  "dev.dabang.image.adjust": "/image-adjust",
  "dev.dabang.image.watermark": "/image-watermark",
  "dev.dabang.image.background-remover": "/background-remover",
  "dev.dabang.pdf.toolkit": "/pdf-toolkit",
  "dev.dabang.video.compress": "/video-compress",
  "dev.dabang.video.resize": "/video-resize",
};

export function describeNetwork(
  network: PluginManifest["network"],
  locale: Locale = DEFAULT_LOCALE,
): string {
  return getMessages(catalogMessages, locale).network[networkKey(network)];
}
