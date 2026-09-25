// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  defineMessages,
  formatList,
  getLocale,
  getMessages,
  isLocale,
  readStoredLocale,
  setLocale,
  useLocale,
  useMessages,
} from "../index";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

const catalog = defineMessages({
  en: { title: "Hello", count: (n: number) => `${n} files` },
  zh: { title: "你好", count: (n: number) => `${n} 个文件` },
});

beforeEach(() => {
  localStorage.clear();
  setLocale(DEFAULT_LOCALE);
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("locale store", () => {
  it("defaults to English", () => {
    expect(DEFAULT_LOCALE).toBe("en");
    expect(getLocale()).toBe("en");
  });

  it("persists the chosen locale and updates <html lang>", () => {
    setLocale("zh");
    expect(getLocale()).toBe("zh");
    expect(localStorage.getItem(LOCALE_STORAGE_KEY)).toBe("zh");
    expect(document.documentElement.lang).toBe("zh-CN");

    setLocale("en");
    expect(document.documentElement.lang).toBe("en");
  });

  it("ignores unknown stored values and falls back to English", () => {
    localStorage.setItem(LOCALE_STORAGE_KEY, "fr");
    expect(readStoredLocale()).toBe("en");
    localStorage.setItem(LOCALE_STORAGE_KEY, "zh");
    expect(readStoredLocale()).toBe("zh");
  });

  it("validates locale values", () => {
    expect(isLocale("en")).toBe(true);
    expect(isLocale("zh")).toBe(true);
    expect(isLocale("zh-CN")).toBe(false);
    expect(isLocale(null)).toBe(false);
  });
});

describe("messages", () => {
  it("resolves the catalog for a locale", () => {
    expect(getMessages(catalog).title).toBe("Hello");
    expect(getMessages(catalog, "zh").count(3)).toBe("3 个文件");
  });

  it("re-renders components when the locale changes", () => {
    const host = document.createElement("div");
    document.body.append(host);

    function Probe() {
      const m = useMessages(catalog);
      return (
        <p>
          {useLocale()}:{m.title}
        </p>
      );
    }

    const root = createRoot(host);
    act(() => root.render(<Probe />));
    expect(host.textContent).toBe("en:Hello");

    act(() => setLocale("zh"));
    expect(host.textContent).toBe("zh:你好");

    act(() => root.unmount());
  });
});

describe("formatList", () => {
  it("joins with locale-appropriate separators", () => {
    expect(formatList(["a", "b", "c"], "en")).toBe("a, b, c");
    expect(formatList(["a", "b", "c"], "zh")).toBe("a、b、c");
  });
});
