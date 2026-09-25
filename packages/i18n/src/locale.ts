import { useSyncExternalStore } from "react";

export const LOCALES = ["en", "zh"] as const;
export type Locale = (typeof LOCALES)[number];

// English is the default regardless of browser language; Chinese is opt-in.
export const DEFAULT_LOCALE: Locale = "en";
export const LOCALE_STORAGE_KEY = "dabang.locale";

export const HTML_LANG: Readonly<Record<Locale, string>> = {
  en: "en",
  zh: "zh-CN",
};

// Each label is written in its own language so the switcher is readable either way.
export const LOCALE_LABELS: Readonly<Record<Locale, string>> = {
  en: "English",
  zh: "中文",
};

export function isLocale(value: unknown): value is Locale {
  return (
    typeof value === "string" && (LOCALES as readonly string[]).includes(value)
  );
}

// Storage can be missing (workers, SSR) or throw (privacy mode) — treat both as "no preference".
export function readStoredLocale(): Locale {
  try {
    const stored = globalThis.localStorage?.getItem(LOCALE_STORAGE_KEY);
    return isLocale(stored) ? stored : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

function writeStoredLocale(locale: Locale): void {
  try {
    globalThis.localStorage?.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {
    // Not persisting is acceptable; the choice still applies for this session.
  }
}

function applyDocumentLang(locale: Locale): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = HTML_LANG[locale];
  }
}

let current: Locale = readStoredLocale();
const listeners = new Set<() => void>();
applyDocumentLang(current);

export function getLocale(): Locale {
  return current;
}

export function setLocale(locale: Locale): void {
  writeStoredLocale(locale);
  applyDocumentLang(locale);
  if (locale === current) return;
  current = locale;
  listeners.forEach((listener) => listener());
}

export function subscribeLocale(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLocale(): Locale {
  return useSyncExternalStore(subscribeLocale, getLocale, () => DEFAULT_LOCALE);
}
