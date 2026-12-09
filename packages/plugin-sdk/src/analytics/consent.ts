export const ANALYTICS_ENABLED_KEY = "dabang.analytics.enabled";
export const ANALYTICS_AID_KEY = "dabang.analytics.aid";
export const ANALYTICS_NOTICE_DISMISSED_KEY = "dabang.analytics.notice_dismissed";

type ConsentListener = (enabled: boolean) => void;
const listeners = new Set<ConsentListener>();

function getStorage(): Storage | null {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function isDntOrGpcEnabled(): boolean {
  try {
    if (typeof navigator === "undefined") return false;
    const nav = navigator as Navigator & { globalPrivacyControl?: boolean };
    return nav.doNotTrack === "1" || nav.globalPrivacyControl === true;
  } catch {
    return false;
  }
}

export function isAnalyticsEnabled(): boolean {
  const storage = getStorage();
  try {
    const stored = storage?.getItem(ANALYTICS_ENABLED_KEY);
    if (stored === "false") return false;
    if (stored === "true") return true;
  } catch {
    // Fall through to DNT/GPC default.
  }
  return !isDntOrGpcEnabled();
}

export function setAnalyticsEnabled(enabled: boolean): void {
  const storage = getStorage();
  try {
    storage?.setItem(ANALYTICS_ENABLED_KEY, enabled ? "true" : "false");
    if (!enabled) {
      storage?.removeItem(ANALYTICS_AID_KEY);
    }
  } catch {
    // Ignore storage errors (e.g. private browsing restrictions).
  }
  for (const listener of listeners) {
    try {
      listener(enabled);
    } catch {
      // Never let a listener failure affect app behavior.
    }
  }
}

export function getOrCreateAnonId(): string | null {
  if (!isAnalyticsEnabled()) return null;
  const storage = getStorage();
  try {
    const existing = storage?.getItem(ANALYTICS_AID_KEY);
    if (existing && /^[0-9a-f-]{36}$/i.test(existing)) {
      return existing;
    }
    const created = crypto.randomUUID();
    storage?.setItem(ANALYTICS_AID_KEY, created);
    return created;
  } catch {
    return null;
  }
}

export function isAnalyticsNoticeDismissed(): boolean {
  const storage = getStorage();
  try {
    return storage?.getItem(ANALYTICS_NOTICE_DISMISSED_KEY) === "true";
  } catch {
    return false;
  }
}

export function dismissAnalyticsNotice(): void {
  const storage = getStorage();
  try {
    storage?.setItem(ANALYTICS_NOTICE_DISMISSED_KEY, "true");
  } catch {
    // Ignore storage errors.
  }
}

export function subscribeAnalyticsConsent(listener: ConsentListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
