import type { ManagedAssetSpec } from "./types";

/**
 * Curated official Whisper GGML models (MIT) that users can opt-in download
 * into ~/.dabang/models/whisper/ with SHA-256 verification.
 * Checksums correspond to official ggerganov/whisper.cpp HuggingFace releases.
 */
export const WHISPER_MODEL_MANIFEST: readonly ManagedAssetSpec[] = [
  {
    id: "ggml-tiny",
    label: "Whisper Tiny (~75 MB, fastest)",
    kind: "model",
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin",
    sha256: "be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21",
    sizeBytes: 77_691_713,
    filename: "ggml-tiny.bin",
    license: "MIT",
  },
  {
    id: "ggml-base",
    label: "Whisper Base (~142 MB, balanced)",
    kind: "model",
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin",
    sha256: "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe",
    sizeBytes: 147_951_465,
    filename: "ggml-base.bin",
    license: "MIT",
  },
  {
    id: "ggml-small",
    label: "Whisper Small (~466 MB, recommended)",
    kind: "model",
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin",
    sha256: "1be3a9b2063867b937e64e2ec7483364a79917e157fa98c5d94b5c1fffea987b",
    sizeBytes: 487_601_967,
    filename: "ggml-small.bin",
    license: "MIT",
  },
];

export function findWhisperModelSpec(id: string): ManagedAssetSpec | null {
  return WHISPER_MODEL_MANIFEST.find((item) => item.id === id) ?? null;
}

export function platformInstallHint(engine: "ffmpeg" | "whisper-cpp"): string {
  if (engine === "ffmpeg") {
    if (process.platform === "darwin") return "brew install ffmpeg";
    if (process.platform === "win32") return "winget install Gyan.FFmpeg";
    return "sudo apt-get install -y ffmpeg";
  }
  if (process.platform === "darwin") return "brew install whisper-cpp";
  if (process.platform === "win32") {
    return "Download whisper-cli from https://github.com/ggml-org/whisper.cpp/releases";
  }
  return "Build whisper-cli from https://github.com/ggml-org/whisper.cpp or use the Dabang media-ai Docker image";
}
