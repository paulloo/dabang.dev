import { defineMessages, useLocale, useMessages } from "@repo/i18n";
import {
  dismissAnalyticsNotice,
  isAnalyticsEnabled,
  isAnalyticsNoticeDismissed,
  setAnalyticsEnabled,
  subscribeAnalyticsConsent,
} from "@repo/plugin-sdk";
import { useEffect, useState } from "react";

const analyticsMessages = defineMessages({
  en: {
    regionLabel: "Anonymous usage statistics notice",
    body: "Dabang Local collects anonymous tool-usage counts (never filenames, file contents, or IP addresses) to spot broken tools.",
    privacyLink: "Privacy policy",
    disable: "Turn off",
    dismiss: "Got it",
    toggleOn: "Stats: On",
    toggleOff: "Stats: Off",
    toggleLabel: "Toggle anonymous usage statistics",
  },
  zh: {
    regionLabel: "匿名使用统计提示",
    body: "Dabang Local 仅采集匿名工具使用计数（绝不采集文件名、文件内容或 IP 地址），用于发现坏掉的工具。",
    privacyLink: "隐私政策",
    disable: "关闭统计",
    dismiss: "知道了",
    toggleOn: "统计: 开",
    toggleOff: "统计: 关",
    toggleLabel: "切换匿名使用统计开关",
  },
});

export function AnalyticsToggle() {
  const m = useMessages(analyticsMessages);
  const [enabled, setEnabled] = useState<boolean>(() => isAnalyticsEnabled());

  useEffect(() => {
    return subscribeAnalyticsConsent(setEnabled);
  }, []);

  const handleToggle = (): void => {
    const next = !enabled;
    setAnalyticsEnabled(next);
    dismissAnalyticsNotice();
  };

  return (
    <button
      type="button"
      className="studio-analytics-toggle"
      aria-pressed={enabled}
      aria-label={m.toggleLabel}
      onClick={handleToggle}
    >
      <span
        className="studio-analytics-toggle-dot"
        data-active={enabled ? "true" : "false"}
        aria-hidden="true"
      />
      <span>{enabled ? m.toggleOn : m.toggleOff}</span>
    </button>
  );
}

export function AnalyticsNotice() {
  const m = useMessages(analyticsMessages);
  const [locale] = useLocale();
  const [enabled, setEnabled] = useState<boolean>(() => isAnalyticsEnabled());
  const [dismissed, setDismissed] = useState<boolean>(() =>
    isAnalyticsNoticeDismissed(),
  );

  useEffect(() => {
    return subscribeAnalyticsConsent(setEnabled);
  }, []);

  if (!enabled || dismissed) {
    return null;
  }

  const privacyHref =
    locale === "zh"
      ? "https://dabang.dev/zh/privacy"
      : "https://dabang.dev/privacy";

  const handleDismiss = (): void => {
    dismissAnalyticsNotice();
    setDismissed(true);
  };

  const handleDisable = (): void => {
    setAnalyticsEnabled(false);
    dismissAnalyticsNotice();
    setDismissed(true);
  };

  return (
    <aside
      className="studio-analytics-notice"
      role="region"
      aria-label={m.regionLabel}
    >
      <p className="studio-analytics-notice-text">
        {m.body}{" "}
        <a href={privacyHref} target="_blank" rel="noreferrer">
          {m.privacyLink}
        </a>
      </p>
      <div className="studio-analytics-notice-actions">
        <button
          type="button"
          className="studio-analytics-btn-muted"
          onClick={handleDisable}
        >
          {m.disable}
        </button>
        <button
          type="button"
          className="studio-analytics-btn-primary"
          onClick={handleDismiss}
        >
          {m.dismiss}
        </button>
      </div>
    </aside>
  );
}
