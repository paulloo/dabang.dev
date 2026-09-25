import {
  LOCALES,
  LOCALE_LABELS,
  setLocale,
  useLocale,
  useMessages,
} from "@repo/i18n";
import { shellMessages } from "@/lib/messages";

const SHORT_LABELS = { en: "EN", zh: "中" } as const;

export function LocaleSwitcher() {
  const locale = useLocale();
  const m = useMessages(shellMessages);

  return (
    <div className="studio-locale" role="group" aria-label={m.language}>
      {LOCALES.map((option) => (
        <button
          key={option}
          type="button"
          lang={option === "zh" ? "zh-CN" : "en"}
          aria-pressed={locale === option}
          aria-label={LOCALE_LABELS[option]}
          title={LOCALE_LABELS[option]}
          onClick={() => setLocale(option)}
        >
          {SHORT_LABELS[option]}
        </button>
      ))}
    </div>
  );
}
