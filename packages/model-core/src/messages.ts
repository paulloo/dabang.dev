import { defineMessages, getLocale, getMessages } from "@repo/i18n";
import type { Locale } from "@repo/i18n";

/**
 * Stable English prefix of the error `downloadModel` throws when every mirror
 * fails. It survives a worker `postMessage` (only the message string crosses),
 * so the main thread can still recognise and translate it.
 */
export const MODEL_DOWNLOAD_FAILED_PREFIX = "Model download failed:";

export const modelCoreMessages = defineMessages({
  en: {
    downloadFailed:
      "Model download failed: no download source is reachable. Check your connection and try again.",
    cpuFallback:
      "WebGPU isn't available on this device, so processing falls back to the CPU and will be noticeably slower.",
    unsupported:
      "This browser can't run local inference. Update your browser and try again.",
  },
  zh: {
    downloadFailed: "模型下载失败：所有下载源均不可用，请检查网络后重试。",
    cpuFallback: "当前设备不支持 WebGPU，已回退到 CPU 模式，处理会明显变慢。",
    unsupported: "当前浏览器不支持本地推理，请升级浏览器后重试。",
  },
});

export function isModelDownloadFailure(value: unknown): boolean {
  const message = value instanceof Error ? value.message : value;
  return (
    typeof message === "string" &&
    message.startsWith(MODEL_DOWNLOAD_FAILED_PREFIX)
  );
}

/**
 * Re-renders a model-core error message in the given locale. Unknown messages
 * are returned unchanged. The per-mirror diagnostic in parentheses is kept.
 */
export function localizeModelError(
  message: string,
  locale: Locale = getLocale(),
): string {
  if (!isModelDownloadFailure(message)) return message;
  const summary = / \((.*)\)$/.exec(message)?.[1];
  const text = getMessages(modelCoreMessages, locale).downloadFailed;
  if (!summary) return text;
  return locale === "zh" ? `${text}（${summary}）` : `${text} (${summary})`;
}
