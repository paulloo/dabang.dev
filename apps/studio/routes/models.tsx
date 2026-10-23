import { useCallback, useEffect, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMessages } from "@repo/i18n";
import { formatBytes } from "@repo/image-core";
import {
  clearModel,
  listCachedModels,
  type CachedModel,
} from "@repo/model-core";
import { modelRegistry, totalCachedBytes } from "../lib/model-registry";
import { modelsMessages } from "../lib/messages";

export const Route = createFileRoute("/models")({
  component: ModelsPage,
});

type LoadState = "loading" | "ready" | "unavailable";

export function ModelsPage() {
  const m = useMessages(modelsMessages);
  const [state, setState] = useState<LoadState>("loading");
  const [cached, setCached] = useState<CachedModel[]>([]);
  const [clearError, setClearError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    setState("loading");
    return listCachedModels(modelRegistry)
      .then((models) => {
        setCached(models);
        setState("ready");
      })
      .catch(() => {
        setState("unavailable");
      });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleClear = useCallback(
    async (model: CachedModel) => {
      setClearError(null);
      try {
        await clearModel(model.asset);
      } catch {
        setClearError(model.asset.label);
      } finally {
        await refresh();
      }
    },
    [refresh],
  );

  return (
    <main className="studio-models" id="studio-content">
      <h1>{m.title}</h1>
      <p>{m.intro}</p>

      {state === "loading" && <p>{m.loading}</p>}
      {state === "unavailable" && <p role="status">{m.unavailable}</p>}

      {clearError !== null && (
        <p role="alert">{m.clearFailed(clearError)}</p>
      )}

      {state === "ready" && cached.length === 0 && <p>{m.empty}</p>}

      {state === "ready" && cached.length > 0 && (
        <>
          <p>{m.total(formatBytes(totalCachedBytes(cached)))}</p>
          <ul className="studio-model-list">
            {cached.map((model) => (
              <li key={model.asset.id}>
                <span>{model.asset.label}</span>
                <span>{formatBytes(model.bytes)}</span>
                <button
                  type="button"
                  aria-label={m.clearLabel(model.asset.label)}
                  onClick={() => void handleClear(model)}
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
