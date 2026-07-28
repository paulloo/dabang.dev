export type LogPanelProps = {
  logs: readonly string[];
  defaultOpen: boolean;
};

export function LogPanel({ logs, defaultOpen }: LogPanelProps) {
  if (logs.length === 0) return null;
  return (
    <details className="log-panel" open={defaultOpen}>
      <summary>转换详情（{logs.length} 条）</summary>
      <pre>{logs.join("\n")}</pre>
    </details>
  );
}
