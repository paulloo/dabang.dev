import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { clearModel, listCachedModels, type CachedModel } from "@repo/model-core";
import { formatBytes } from "@repo/image-core";
import { modelRegistry, totalCachedBytes } from "../lib/model-registry";

export const Route = createFileRoute("/models")({
  component: ModelsPage,
});

type LoadState = "loading" | "ready" | "unavailable";

export function ModelsPage() {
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
          setClearError(`清除${model.asset.label}失败，请重试。`);
        })
        // 无论成功还是失败都要重新读取一次：失败时这能确认列表没有撒谎
        // （模型其实还在），成功时这是原有行为。
        .finally(refresh);
    },
    [refresh],
  );

  return (
    <main className="studio-models">
      <h1>已下载的模型</h1>
      <p>
        模型只存在这台设备的浏览器缓存里，从不上传。清除后再次使用相关功能会重新下载。
      </p>

      {clearError && <p>{clearError}</p>}

      {state === "loading" && <p>正在读取本机缓存…</p>}
      {state === "unavailable" && (
        <p>当前浏览器不允许读取缓存（无痕模式下常见），无法列出已下载的模型。</p>
      )}

      {state === "ready" && cached.length === 0 && (
        <p>本机还没有下载过任何模型。</p>
      )}

      {state === "ready" && cached.length > 0 && (
        <>
          <p>共占用 {formatBytes(totalCachedBytes(cached))}。</p>
          <ul className="studio-model-list">
            {cached.map((model) => (
              <li key={model.asset.id}>
                <b>{model.asset.label}</b>
                <span>{formatBytes(model.bytes)}</span>
                <button
                  type="button"
                  className="studio-textbtn"
                  aria-label={`清除 ${model.asset.label}`}
                  onClick={() => handleClear(model)}
                >
                  清除
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  );
}
