import { getMessages, type Locale } from "@repo/i18n";
import { modelCoreMessages } from "../messages";

export type Backend = "webgpu" | "wasm";
export type CapabilityNoteCode = "cpu-fallback";
export type CapabilityReasonCode = "unsupported";
/**
 * `note` / `reason` are resolved in the locale active at detection time and kept
 * for backward compatibility. UIs that must follow later locale switches should
 * render from `noteCode` / `reasonCode` via `capabilityText`.
 */
export type CapabilityReport =
  | {
      ok: true;
      backend: Backend;
      note: string | null;
      noteCode?: CapabilityNoteCode | null;
    }
  | { ok: false; reason: string; reasonCode?: CapabilityReasonCode };

const CODE_KEYS = {
  "cpu-fallback": "cpuFallback",
  unsupported: "unsupported",
} as const satisfies Record<CapabilityNoteCode | CapabilityReasonCode, string>;

export function capabilityText(
  code: CapabilityNoteCode | CapabilityReasonCode,
  locale?: Locale,
): string {
  return getMessages(modelCoreMessages, locale)[CODE_KEYS[code]];
}

export async function detectBackend(): Promise<CapabilityReport> {
  try {
    if (navigator.gpu && (await navigator.gpu.requestAdapter())) {
      return { ok: true, backend: "webgpu", note: null, noteCode: null };
    }
  } catch {
    // A rejected adapter request is equivalent to an unavailable adapter.
  }
  if (typeof WebAssembly !== "undefined") {
    return {
      ok: true,
      backend: "wasm",
      note: capabilityText("cpu-fallback"),
      noteCode: "cpu-fallback",
    };
  }
  return {
    ok: false,
    reason: capabilityText("unsupported"),
    reasonCode: "unsupported",
  };
}
