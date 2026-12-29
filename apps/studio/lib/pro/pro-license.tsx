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
  startCheckout(locale: string, product?: string): Promise<ProErrorCode | null>;
  claim(checkoutId: string): Promise<ProErrorCode | null>;
  activate(key: string): Promise<ProErrorCode | null>;
  revalidate(options?: { silent?: boolean }): Promise<ProErrorCode | null>;
  deactivate(): Promise<ProErrorCode | null>;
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
}: {
  children: ReactNode;
  config?: ProClientConfig | null;
  api?: ProApi;
  now?: () => number;
}) {
  const stored = useSyncExternalStore(
    subscribeStoredPro,
    readStoredPro,
    getServerSnapshot,
  );
  const verification = useVerification(stored?.token ?? null, config);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ProErrorCode | null>(null);

  const tier: Tier = config && stored && verification?.valid ? "pro" : "free";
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
    [api, config, now],
  );

  // Background revalidation at most once per mount per token.
  const revalidatedFor = useRef<string | null>(null);
  useEffect(() => {
    if (tier !== "pro" || !stored || revalidatedFor.current === stored.token)
      return;
    if (!shouldRevalidate(stored, now(), navigator.onLine)) return;
    revalidatedFor.current = stored.token;
    void revalidate({ silent: true });
  }, [tier, stored, now, revalidate]);

  const value = useMemo<ProLicense>(
    () => ({
      available: config !== null,
      tier,
      entitlements: tier === "pro" ? (verification?.entitlements ?? []) : [],
      verifying: Boolean(config && stored && !verification),
      unverified: Boolean(
        config && stored && verification && !verification.valid,
      ),
      info: stored,
      busy,
      error,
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
    }),
    [config, tier, stored, verification, busy, error, run, api, revalidate],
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
