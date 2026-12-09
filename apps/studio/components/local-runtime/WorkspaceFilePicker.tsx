import { defineMessages, useMessages } from "@repo/i18n";
import { useCallback, useEffect, useState } from "react";
import {
  fetchWorkspaceFiles,
  type WorkspaceFileItem,
} from "../../lib/runtime-client";

const pickerMessages = defineMessages({
  en: {
    heading: "Authorized workspace files",
    up: "Up one level",
    refresh: "Refresh",
    loading: "Loading directory…",
    empty: "No matching media files in this folder.",
    selectedCount: (n: number) => `${n} file(s) selected`,
    error: "Couldn't read workspace directory.",
  },
  zh: {
    heading: "已授权工作目录文件",
    up: "返回上级",
    refresh: "刷新",
    loading: "正在读取目录…",
    empty: "当前目录没有匹配的媒体文件。",
    selectedCount: (n: number) => `已选 ${n} 个文件`,
    error: "无法读取工作目录。",
  },
});

export function WorkspaceFilePicker({
  acceptedExtensions,
  selected,
  onChangeSelected,
  disabled,
}: {
  acceptedExtensions?: readonly string[];
  selected: readonly WorkspaceFileItem[];
  onChangeSelected: (items: WorkspaceFileItem[]) => void;
  disabled?: boolean;
}) {
  const m = useMessages(pickerMessages);
  const [rootId, setRootId] = useState("default");
  const [subdir, setSubdir] = useState("");
  const [roots, setRoots] = useState<{ id: string; label: string }[]>([]);
  const [files, setFiles] = useState<WorkspaceFileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchWorkspaceFiles({ rootId, subdir });
      setRoots(data.roots);
      setFiles(data.files);
    } catch {
      setError(m.error);
    } finally {
      setLoading(false);
    }
  }, [m.error, rootId, subdir]);

  useEffect(() => {
    void load();
  }, [load]);

  const matchesExt = (item: WorkspaceFileItem) => {
    if (item.isDirectory) return true;
    if (!acceptedExtensions || acceptedExtensions.length === 0) return true;
    const lower = item.name.toLowerCase();
    return acceptedExtensions.some((ext) => lower.endsWith(ext.toLowerCase()));
  };

  const visible = files.filter(matchesExt);
  const selectedKeys = new Set(selected.map((s) => `${s.rootId}:${s.relPath}`));

  const toggleFile = (item: WorkspaceFileItem) => {
    const key = `${item.rootId}:${item.relPath}`;
    if (selectedKeys.has(key)) {
      onChangeSelected(
        selected.filter((s) => `${s.rootId}:${s.relPath}` !== key),
      );
    } else {
      onChangeSelected([...selected, item]);
    }
  };

  const goUp = () => {
    const parts = subdir.split("/").filter(Boolean);
    parts.pop();
    setSubdir(parts.join("/"));
  };

  return (
    <section
      className="wf-panel"
      style={{ display: "grid", gap: "0.75rem", padding: "1rem" }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: "0.5rem",
          flexWrap: "wrap",
        }}
      >
        <strong>{m.heading}</strong>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
          {roots.length > 1 && (
            <select
              aria-label="Workspace root"
              value={rootId}
              disabled={disabled}
              onChange={(e) => {
                setRootId(e.target.value);
                setSubdir("");
              }}
            >
              {roots.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          )}
          {subdir && (
            <button
              type="button"
              className="wf-btn-secondary"
              onClick={goUp}
              disabled={disabled}
            >
              {m.up}
            </button>
          )}
          <button
            type="button"
            className="wf-btn-secondary"
            onClick={() => void load()}
            disabled={disabled}
          >
            {m.refresh}
          </button>
        </div>
      </div>

      {subdir && (
        <div style={{ fontSize: "0.85rem", opacity: 0.75 }}>/{subdir}</div>
      )}

      {loading && <p>{m.loading}</p>}
      {error && <p role="alert">{error}</p>}
      {!loading && !error && visible.length === 0 && <p>{m.empty}</p>}

      {!loading && visible.length > 0 && (
        <ul
          style={{
            listStyle: "none",
            padding: 0,
            margin: 0,
            display: "grid",
            gap: "0.35rem",
          }}
        >
          {visible.map((item) => {
            const key = `${item.rootId}:${item.relPath}`;
            if (item.isDirectory) {
              return (
                <li key={key}>
                  <button
                    type="button"
                    className="wf-btn-secondary"
                    disabled={disabled}
                    onClick={() => setSubdir(item.relPath)}
                    style={{ width: "100%", textAlign: "left" }}
                  >
                    📁 {item.name}
                  </button>
                </li>
              );
            }
            const checked = selectedKeys.has(key);
            return (
              <li key={key}>
                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.5rem",
                    padding: "0.4rem 0.5rem",
                    borderRadius: "6px",
                    background: checked
                      ? "rgba(0, 128, 96, 0.08)"
                      : "transparent",
                    cursor: disabled ? "not-allowed" : "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggleFile(item)}
                  />
                  <span style={{ flex: 1 }}>{item.name}</span>
                  <span style={{ fontSize: "0.8rem", opacity: 0.7 }}>
                    {(item.size / (1024 * 1024)).toFixed(1)} MB
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
      )}

      <div style={{ fontSize: "0.85rem", opacity: 0.8 }}>
        {m.selectedCount(selected.length)}
      </div>
    </section>
  );
}
