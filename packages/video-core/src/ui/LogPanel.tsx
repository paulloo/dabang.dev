import { useMessages } from "@repo/i18n";
import { videoCoreMessages } from "../messages";

export type LogPanelProps = {
  logs: readonly string[];
  defaultOpen: boolean;
};

export function LogPanel({ logs, defaultOpen }: LogPanelProps) {
  const m = useMessages(videoCoreMessages).log;
  if (logs.length === 0) return null;
  return (
    <details className="log-panel" open={defaultOpen}>
      <summary>{m.title(logs.length)}</summary>
      <pre>{logs.join("\n")}</pre>
    </details>
  );
}
