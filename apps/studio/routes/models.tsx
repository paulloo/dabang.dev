import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import {
  clearModel,
  listCachedModels,
  type CachedModel,
} from "@repo/model-core";
import { formatBytes } from "@repo/image-core";
import { defineMessages, useMessages } from "@repo/i18n";
import { modelRegistry, totalCachedBytes } from "../lib/model-registry";

export const Route = createFileRoute("/models")({
  component: ModelsPage,
});

type LoadState = "loading" | "ready" | "unavailable";

const messages = defineMessages({
  en: {
    title: "Downloaded models",
    description:
      "Models stay in this device's browser cache and are never uploaded. Clearing a model downloads it again the next time you use it.",
    loading: "Reading the local cache…",
    unavailable:
      "This browser doesn't allow cache access (common in private browsing), so downloaded models can't be listed.",
    empty: "No models have been downloaded on this device.",
    total: (size: string) => `${size} in total.`,
    clear: "Clear",
    clearLabel: (label: string) => `Clear ${label}`,
    clearError: (label: string) => `Couldn't clear ${label}. Please try again.`,
  },
  zh: {
    title: "已下载的模型",
    description:
      "模型只存在这台设备的浏览器缓存里，从不上传。清除后再次使用相关功能会重新下载。",
    loading: "正在读取本机缓存…",
    unavailable:
      "当前浏览器不允许读取缓存（无痕模式下常见），无法列出已下载的模型。",
    empty: "本机还没有下载过任何模型。",
    total: (size: string) => `共占用 ${size}。`,
    clear: "清除",
    clearLabel: (label: string) => `清除 ${label}`,
    clearError: (label: string) => `清除${label}失败，请重试。`,
  },
});

export function ModelsPage() {
  const m = useMessages(messages);
  const [state, setState] = useState<LoadState>("loading");
  const [cached, setCached] = useState<CachedModel[]>([]);
  const [clearError, setClearError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setState("loading");
    listCachedModels(modelRegistry)
      .then((models) => {
        setCached(models);
        setState("ready");
      })
      // 隐私模式或被策略禁用时 Cache API 会抛。这不是错误，只是无从得知。
      .catch(() => setState("unavailable"));
  }, []);

  useEffect(refresh, [refresh]);

  const handleClear = useCallback(
    (model: CachedModel) => {
      setClearError(null);
      clearModel(model.asset)
        // 清除同样可能被隐私模式或策略拒绝——和读取路径一样，把它当成
        // 已知的失败态而不是让异常裸奔，并如实告诉用户。
        .catch(() => {
          setClearError(model.asset.label);
        })
        // 无论成功还是失败都要重新读取一次：失败时这能确认列表没有撒谎
        // （模型其实还在），成功时这是原有行为。
        .finally(refresh);
    },
    [refresh],
  );

  return (
    <main className="studio-models">
      <h1>{m.title}</h1>
      <p>{m.description}</p>

      {clearError && <p role="alert">{m.clearError(clearError)}</p>}

      {state === "loading" && <p>{m.loading}</p>}
      {state === "unavailable" && <p>{m.unavailable}</p>}

      {state === "ready" && cached.length === 0 && <p>{m.empty}</p>}

      {state === "ready" && cached.length > 0 && (
        <>
          <p>{m.total(formatBytes(totalCachedBytes(cached)))}</p>
          <ul className="studio-model-list">
            {cached.map((model) => (
              <li key={model.asset.id}>
                <b>{model.asset.label}</b>
                <span>{formatBytes(model.bytes)}</span>
                <button
                  type="button"
                  className="studio-textbtn"
                  aria-label={m.clearLabel(model.asset.label)}
                  onClick={() => handleClear(model)}
                >
                  {m.clear}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
