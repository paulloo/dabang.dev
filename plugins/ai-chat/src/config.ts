export type ModelRole =
  | "balanced"
  | "fast"
  | "strongest"
  | "direct"
  | "ultralight";

export type LocalModelOption = {
  readonly id: string;
  readonly label: string;
  readonly role: ModelRole;
  readonly vramGb: number;
  readonly contextLength: number;
  readonly quantization: string;
  readonly hasThinking: boolean;
  readonly recommended?: boolean;
};

/**
 * Curated prebuilt model IDs verified in `@mlc-ai/web-llm@0.2.84`.
 */
export const LOCAL_MODELS: readonly LocalModelOption[] = [
  {
    id: "Qwen3-1.7B-q4f16_1-MLC",
    label: "Qwen3 1.7B",
    role: "balanced",
    vramGb: 2.0,
    contextLength: 4096,
    quantization: "4-bit",
    hasThinking: true,
    recommended: true,
  },
  {
    id: "Qwen3-0.6B-q4f16_1-MLC",
    label: "Qwen3 0.6B",
    role: "fast",
    vramGb: 1.4,
    contextLength: 4096,
    quantization: "4-bit",
    hasThinking: true,
  },
  {
    id: "Qwen3-4B-q4f16_1-MLC",
    label: "Qwen3 4B",
    role: "strongest",
    vramGb: 3.4,
    contextLength: 4096,
    quantization: "4-bit",
    hasThinking: true,
  },
  {
    id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
    label: "Qwen2.5 1.5B",
    role: "direct",
    vramGb: 1.6,
    contextLength: 4096,
    quantization: "4-bit",
    hasThinking: false,
  },
  {
    id: "Llama-3.2-1B-Instruct-q4f16_1-MLC",
    label: "Llama 3.2 1B",
    role: "ultralight",
    vramGb: 0.9,
    contextLength: 4096,
    quantization: "4-bit",
    hasThinking: false,
  },
] as const;

export const DEFAULT_MODEL_ID = "Qwen3-1.7B-q4f16_1-MLC";

const DEFAULT_MODEL: LocalModelOption =
  LOCAL_MODELS.find((model) => model.id === DEFAULT_MODEL_ID) ??
  LOCAL_MODELS[0];

// Backwards-compatible aliases pointing to the default model.
export const MODEL_ID = DEFAULT_MODEL.id;
export const MODEL_LABEL = DEFAULT_MODEL.label;
export const MODEL_VRAM_GB = DEFAULT_MODEL.vramGb;

const MODEL_STORAGE_KEY = "dabang:ai-chat:model-id";

export function getModelById(id: string): LocalModelOption {
  return LOCAL_MODELS.find((model) => model.id === id) ?? DEFAULT_MODEL;
}

export function loadSavedModelId(): string {
  try {
    const saved = globalThis.localStorage?.getItem(MODEL_STORAGE_KEY);
    if (!saved) return DEFAULT_MODEL_ID;
    return LOCAL_MODELS.some((model) => model.id === saved)
      ? saved
      : DEFAULT_MODEL_ID;
  } catch {
    return DEFAULT_MODEL_ID;
  }
}

export function saveSelectedModelId(id: string): void {
  try {
    globalThis.localStorage?.setItem(MODEL_STORAGE_KEY, getModelById(id).id);
  } catch {
    // Ignore storage failures in restricted or worker contexts.
  }
}
