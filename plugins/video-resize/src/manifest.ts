import { parsePluginManifest } from "@repo/plugin-sdk";
import rawManifest from "../manifest.json";

export const videoResizeManifest = parsePluginManifest(rawManifest);
