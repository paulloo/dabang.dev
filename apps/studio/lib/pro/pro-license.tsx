// apps/studio/lib/pro/pro-license.tsx
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { Tier } from "@repo/plugin-sdk";
import {
  activateKey,
  claimCheckout,
  deactivateToken,
  requestCheckout,
  validateToken,
} from "./api";
import { buildInstanceName } from "./instance-name";
import {
  isRevalidateRevocation,
  isRevocation,
  shouldRevalidate,
} from "./license-policy";
import { readProClientConfig, type ProClientConfig } from "./pro-config";
import type { Outcome, ProActivation, ProErrorCode } from "./protocol";
import {
  clearStoredPro,
  readStoredPro,
  subscribeStoredPro,
  writeStoredPro,
  type StoredPro,
} from "./storage";
import {
  clearLocalLicenseToken,
  fetchLocalLicense,
  isLocalAuthError,
  isLocalRuntimeHosted,
  subscribeLocalLicenseChanged,
  subscribeLocalSessionToken,
  syncLocalLicenseToken,
  type LocalProLicense,
} from "../runtime-client";
import { verifyProToken } from "./token-core";

export type ProApi = {
  requestCheckout: typeof requestCheckout;
  claimCheckout: typeof claimCheckout;
  activateKey: typeof activateKey;
  validateToken: typeof validateToken;
  deactivateToken: typeof deactivateToken;
};

export type ProLicense = {
  available: boolean;
  tier: Tier;
  entitlements: readonly string[];
  verifying: boolean;
  unverified: boolean;
  info: StoredPro | null;
  busy: boolean;
  error: ProErrorCode | null;
  localHosted?: boolean;
  localAuthRequired?: boolean;
  localLicense?: LocalProLicense | null;
  startCheckout(locale: string, product?: string): Promise<ProErrorCode | null>;
  claim(checkoutId: string): Promise<ProErrorCode | null>;
  activate(key: string): Promise<ProErrorCode | null>;
  revalidate(options?: { silent?: boolean }): Promise<ProErrorCode | null>;
  deactivate(): Promise<ProErrorCode | null>;
  importOfflineToken?(token: string): Promise<ProErrorCode | null>;
  clearLocalLicense?(): Promise<ProErrorCode | null>;
  refreshLocalLicense?(): Promise<void>;
};

// Module-level so the object identity is stable across renders.
const BUILD_CONFIG = readProClientConfig(import.meta.env);
const DEFAULT_API: ProApi = {
  requestCheckout,
  claimCheckout,
  activateKey,
  validateToken,
  deactivateToken,
};
const ProLicenseContext = createContext<ProLicense | null>(null);

const LEGACY_V1_ENTITLEMENTS: readonly string[] = [
  "pdf-pro",
  "image-pro",
  "video-pro",
  "qa-pro",
  "automation-pro",
];

function useVerification(token: string | null, config: ProClientConfig | null) {
  const [result, setResult] = useState<{
    token: string;
    valid: boolean;
    entitlements: readonly string[];
  } | null>(null);
  useEffect(() => {
    if (!token || !config) return;
    let cancelled = false;
    void verifyProToken(token, config.publicKeys, config.mode).then(
      (payload) => {
        if (!cancelled) {
          const entitlements =
            payload === null
              ? []
              : payload.v === 2
                ? payload.entitlements
                : LEGACY_V1_ENTITLEMENTS;
          setResult({ token, valid: payload !== null, entitlements });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [token, config]);
  return result?.token === token ? result : null;
}

const getServerSnapshot = () => null;

// A rejected API promise is treated like any other network failure.
async function settle<T>(task: () => Promise<Outcome<T>>): Promise<Outcome<T>> {
  try {
    return await task();
  } catch {
    return { ok: false, code: "upstream_unavailable" };
  }
}

export function ProLicenseProvider({
  children,
  config = BUILD_CONFIG,
  api = DEFAULT_API,
  now = Date.now,
  localHosted: forceLocalHosted,
  fetchImpl = fetch,
}: {
  children: ReactNode;
  config?: ProClientConfig | null;
  api?: ProApi;
  now?: () => number;
  localHosted?: boolean;
  fetchImpl?: typeof fetch;
}) {
  const localHosted = forceLocalHosted ?? isLocalRuntimeHosted();
  const stored = useSyncExternalStore(
    subscribeStoredPro,
    readStoredPro,
    getServerSnapshot,
  );
  const verification = useVerification(
    localHosted ? null : (stored?.token ?? null),
    config,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ProErrorCode | null>(null);
  const [localLicense, setLocalLicense] = useState<LocalProLicense | null>(
    null,
  );
  const [localLoading, setLocalLoading] = useState(localHosted);
  const [localAuthRequired, setLocalAuthRequired] = useState(false);

  const refreshLocalLicense = useCallback(async () => {
    if (!localHosted) return;
    setLocalLoading(true);
    try {
      const res = await fetchLocalLicense(fetchImpl);
      setLocalLicense(res.license);
      setLocalAuthRequired(false);
      setError(null);
    } catch (err) {
      if (isLocalAuthError(err)) {
        setLocalAuthRequired(true);
        setLocalLicense(null);
      } else {
        setLocalLicense({ tier: "free" });
      }
    } finally {
      setLocalLoading(false);
    }
  }, [fetchImpl, localHosted]);

  useEffect(() => {
    if (!localHosted) return;
    void refreshLocalLicense();
    const unsubToken = subscribeLocalSessionToken(() => {
      void refreshLocalLicense();
    });
    const unsubLicense = subscribeLocalLicenseChanged(() => {
      void refreshLocalLicense();
    });
    return () => {
      unsubToken();
      unsubLicense();
    };
  }, [localHosted, refreshLocalLicense]);

  const localProActive = localHosted && localLicense?.tier === "pro";
  const localInfo = useMemo<StoredPro | null>(() => {
    if (!localProActive || !localLicense) return null;
    const activatedAt = localLicense.iat ? localLicense.iat * 1000 : now();
    const instanceSuffix = localLicense.instanceId
      ? ` · ${localLicense.instanceId}`
      : "";
    return {
      token: "",
      maskedKey: localLicense.maskedKey ?? "••••",
      instanceName: `Local Runtime${instanceSuffix}`,
      activatedAt,
      lastValidatedAt: now(),
    };
  }, [localProActive, localLicense, now]);

  const tier: Tier = localHosted
    ? localProActive
      ? "pro"
      : "free"
    : config && stored && verification?.valid
      ? "pro"
      : "free";
  const instanceName = () =>
    buildInstanceName(navigator.userAgent, new Date(now()));

  const run = useCallback(
    async <T,>(
      task: () => Promise<Outcome<T>>,
      onOk: (data: T) => void,
    ): Promise<ProErrorCode | null> => {
      setBusy(true);
      setError(null);
      let result: Outcome<T>;
      try {
        result = await settle(task);
      } finally {
        setBusy(false);
      }
      if (result.ok) {
        onOk(result.data);
        return null;
      }
      setError(result.code);
      return result.code;
    },
    [],
  );

  const store = (activation: ProActivation) =>
    writeStoredPro({ ...activation, lastValidatedAt: activation.activatedAt });

  const revalidate = useCallback(
    async (
      options: { silent?: boolean } = {},
    ): Promise<ProErrorCode | null> => {
      if (localHosted) {
        setBusy(true);
        try {
          await refreshLocalLicense();
          return null;
        } finally {
          setBusy(false);
        }
      }
      const current = readStoredPro();
      if (!config || !current) return null;
      const result = await settle(() => api.validateToken(current.token));
      // The license may have been cleared or replaced (deactivation, another tab) while in flight.
      if (readStoredPro()?.token !== current.token) return null;
      if (result.ok) {
        writeStoredPro({
          ...current,
          token: result.data.token,
          lastValidatedAt: now(),
        });
        if (!options.silent) setError(null);
        return null;
      }
      const revoked = isRevalidateRevocation(result.code);
      if (revoked) clearStoredPro();
      if (!options.silent || revoked) setError(result.code);
      return result.code;
    },
    [api, config, localHosted, now, refreshLocalLicense],
  );

  const importOfflineToken = useCallback(
    async (rawToken: string): Promise<ProErrorCode | null> => {
      const trimmed = rawToken.trim();
      if (!trimmed) return "invalid_token";
      setBusy(true);
      setError(null);
      try {
        const saved = await syncLocalLicenseToken(trimmed, fetchImpl);
        setLocalLicense(saved);
        setLocalAuthRequired(false);
        return null;
      } catch (err) {
        if (isLocalAuthError(err)) {
          setLocalAuthRequired(true);
          return "upstream_unavailable";
        }
        const msg = err instanceof Error ? err.message : "";
        const code: ProErrorCode =
          msg === "invalid_token"
            ? "invalid_token"
            : msg === "verifier_unconfigured"
              ? "server_misconfigured"
              : "upstream_unavailable";
        setError(code);
        return code;
      } finally {
        setBusy(false);
      }
    },
    [fetchImpl],
  );

  const clearLocalLicense =
    useCallback(async (): Promise<ProErrorCode | null> => {
      setBusy(true);
      setError(null);
      try {
        await clearLocalLicenseToken(fetchImpl);
        setLocalLicense({ tier: "free" });
        setLocalAuthRequired(false);
        return null;
      } catch (err) {
        if (isLocalAuthError(err)) {
          setLocalAuthRequired(true);
        }
        setError("upstream_unavailable");
        return "upstream_unavailable";
      } finally {
        setBusy(false);
      }
    }, [fetchImpl]);

  // Background revalidation at most once per mount per token (Browser Mode only).
  const revalidatedFor = useRef<string | null>(null);
  useEffect(() => {
    if (localHosted) return;
    if (tier !== "pro" || !stored || revalidatedFor.current === stored.token)
      return;
    if (!shouldRevalidate(stored, now(), navigator.onLine)) return;
    revalidatedFor.current = stored.token;
    void revalidate({ silent: true });
  }, [localHosted, tier, stored, now, revalidate]);

  const value = useMemo<ProLicense>(
    () => ({
      available: localHosted || config !== null,
      tier,
      entitlements:
        tier !== "pro"
          ? []
          : localHosted
            ? localLicense?.entitlements?.length
              ? localLicense.entitlements
              : LEGACY_V1_ENTITLEMENTS
            : (verification?.entitlements ?? []),
      verifying: localHosted
        ? localLoading
        : Boolean(config && stored && !verification),
      unverified: localHosted
        ? false
        : Boolean(config && stored && verification && !verification.valid),
      info: localHosted ? localInfo : stored,
      busy,
      error,
      localHosted,
      localAuthRequired,
      localLicense,
      startCheckout: (locale, product) =>
        run(
          () =>
            product
              ? api.requestCheckout(locale, undefined, product)
              : api.requestCheckout(locale),
          (data) => window.location.assign(data.checkoutUrl),
        ),
      claim: (checkoutId) =>
        run(() => api.claimCheckout(checkoutId, instanceName()), store),
      activate: (key) =>
        run(() => api.activateKey(key.trim(), instanceName()), store),
      revalidate,
      deactivate: async () => {
        if (localHosted) {
          return clearLocalLicense();
        }
        const current = readStoredPro();
        if (!current) return null;
        setBusy(true);
        let result: Outcome<unknown>;
        try {
          result = await settle(() => api.deactivateToken(current.token));
        } finally {
          setBusy(false);
        }
        // Only clear when Creem confirms the slot is free (or the license is gone);
        // an offline failure must not pretend the slot was released.
        if (result.ok || isRevocation(result.code)) {
          // Another tab may have stored a different license while the request was in flight.
          if (readStoredPro()?.token === current.token) clearStoredPro();
          setError(null);
          return null;
        }
        setError(result.code);
        return result.code;
      },
      importOfflineToken,
      clearLocalLicense,
      refreshLocalLicense,
    }),
    [
      config,
      tier,
      stored,
      verification,
      busy,
      error,
      localHosted,
      localAuthRequired,
      localLicense,
      localLoading,
      localInfo,
      run,
      api,
      revalidate,
      importOfflineToken,
      clearLocalLicense,
      refreshLocalLicense,
    ],
  );

  return (
    <ProLicenseContext.Provider value={value}>
      {children}
    </ProLicenseContext.Provider>
  );
}

export function useProLicense(): ProLicense {
  const value = useContext(ProLicenseContext);
  if (!value)
    throw new Error("useProLicense must be used inside <ProLicenseProvider>");
  return value;
}
