import { getLocale, useLocale } from "./locale";
import type { Locale } from "./locale";

export type Catalog<T> = Readonly<Record<Locale, T>>;

/**
 * Declares a message catalog. `en` defines the shape; `zh` must match it
 * exactly, so a missing or misspelled key is a type error.
 */
export function defineMessages<T extends object>(catalog: {
  en: T;
  zh: NoInfer<T>;
}): Catalog<T> {
  return catalog;
}

// Non-reactive lookup for plain functions; React components should use `useMessages`.
export function getMessages<T>(
  catalog: Catalog<T>,
  locale: Locale = getLocale(),
): T {
  return catalog[locale];
}

export function useMessages<T>(catalog: Catalog<T>): T {
  return catalog[useLocale()];
}

const listFormatters = new Map<Locale, Intl.ListFormat>();

export function formatList(
  items: readonly string[],
  locale: Locale = getLocale(),
): string {
  let formatter = listFormatters.get(locale);
  if (!formatter) {
    formatter = new Intl.ListFormat(locale, {
      style: "narrow",
      type: "conjunction",
    });
    listFormatters.set(locale, formatter);
  }
  return formatter.format(items);
}
