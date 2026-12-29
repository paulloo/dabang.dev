import { defineMessages, useMessages } from "@repo/i18n";
import { Link, type ErrorComponentProps } from "@tanstack/react-router";

const routeErrorMessages = defineMessages({
  en: {
    errorTitle: "Something went wrong in this tool",
    errorBody:
      "Your files never left this device. Try again, or go back to the tool list.",
    retry: "Try again",
    home: "Back to tools",
    notFoundTitle: "Page not found",
    notFoundBody: "This tool or page doesn't exist (or has moved).",
  },
  zh: {
    errorTitle: "这个工具出错了",
    errorBody: "你的文件始终没有离开这台设备。可以重试，或返回工具列表。",
    retry: "重试",
    home: "返回工具列表",
    notFoundTitle: "页面不存在",
    notFoundBody: "该工具或页面不存在（或已移动）。",
  },
});

/** Root-level boundary so a crash in one plugin never blanks the whole Studio shell. */
export function RouteErrorView({ reset }: ErrorComponentProps) {
  const m = useMessages(routeErrorMessages);
  return (
    <main className="wf-page" role="alert">
      <h1>{m.errorTitle}</h1>
      <p className="wf-lead">{m.errorBody}</p>
      <div className="pro-actions">
        <button type="button" className="pro-btn-primary" onClick={reset}>
          {m.retry}
        </button>
        <Link className="pro-btn-secondary" to="/">
          {m.home}
        </Link>
      </div>
    </main>
  );
}

export function RouteNotFoundView() {
  const m = useMessages(routeErrorMessages);
  return (
    <main className="wf-page">
      <h1>{m.notFoundTitle}</h1>
      <p className="wf-lead">{m.notFoundBody}</p>
      <Link className="pro-btn-secondary" to="/">
        {m.home}
      </Link>
    </main>
  );
}
