import { parsePluginManifest, type PluginManifest } from "@repo/plugin-sdk";
import manifestRaw from "../manifest.json";

export const manifest: PluginManifest = parsePluginManifest(manifestRaw);
