import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useMessages } from "@repo/i18n";
import { proMessages } from "../../lib/pro/messages";
import { useProLicense } from "../../lib/pro/pro-license";
import type { ProErrorCode } from "../../lib/pro/protocol";
import {
  clearClaimMarker,
  hasFreshClaimMarker,
  markClaiming,
} from "./claim-marker";

// Spec OQ-001: license keys may appear on the checkout shortly after
// completion; retry only these two codes.
const RETRYABLE: ReadonlySet<ProErrorCode> = new Set([
  "no_license_on_checkout",
  "checkout_not_completed",
]);
const MAX_ATTEMPTS = 3;

type Phase =
  | { kind: "claiming" }
  | { kind: "inflight" }
  | { kind: "done" }
  | { kind: "failed"; code: ProErrorCode | null };

export function ProSuccessPage({
  checkoutId,
  retryDelayMs = 2000,
}: {
  checkoutId: string | undefined;
  retryDelayMs?: number;
}) {
  const m = useMessages(proMessages);
  const pro = useProLicense();
  const navigate = useNavigate();
  const [phase, setPhase] = useState<Phase>(() => {
    if (pro.info || !pro.available) return { kind: "done" };
    if (!checkoutId) return { kind: "failed", code: null };
    // A recent claim for this id may still be running in a previous page load.
    return hasFreshClaimMarker(checkoutId)
      ? { kind: "inflight" }
      : { kind: "claiming" };
  });
  // Each claim activates a new Creem instance (a device slot): never run twice.
  const started = useRef(false);
  // Shared across StrictMode's simulated remount so the single in-flight claim
  // is only abandoned on a real unmount; `started` is deliberately never reset.
  const cancelled = useRef(false);

  useEffect(() => {
    cancelled.current = false;
    if (
      started.current ||
      !checkoutId ||
      !pro.available ||
      pro.info ||
      phase.kind === "inflight"
    ) {
      return () => {
        cancelled.current = true;
      };
    }
    started.current = true;
    markClaiming(checkoutId);
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    void (async () => {
      let code: ProErrorCode | null = null;
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        code = await pro.claim(checkoutId);
        if (cancelled.current) return;
        if (code === null || !RETRYABLE.has(code) || attempt === MAX_ATTEMPTS)
          break;
        await new Promise<void>((resolve) => {
          retryTimer = setTimeout(resolve, retryDelayMs);
        });
        if (cancelled.current) return;
      }
      clearClaimMarker(checkoutId);
      if (code === null) {
        // Drop the checkout id from the address bar without adding a history entry.
        void navigate({
          to: "/pro/success",
          search: { checkout_id: undefined },
          replace: true,
        });
        setPhase({ kind: "done" });
      } else {
        setPhase({ kind: "failed", code });
      }
    })();
    return () => {
      cancelled.current = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
    // eslint-disable-next-line @eslint-react/exhaustive-deps
  }, [checkoutId]);

  // A stored license only counts as done once its signature verifies locally.
  const view: Phase | { kind: "unavailable" } | { kind: "unverified" } =
    !pro.available
      ? { kind: "unavailable" }
      : pro.info
        ? pro.verifying
          ? { kind: "claiming" }
          : pro.unverified
            ? { kind: "unverified" }
            : { kind: "done" }
        : phase;

  return (
    <main className="pro-page">
      <section className="pro-card pro-card-featured pro-success-card">
        {view.kind === "unavailable" && <p>{m.unavailable}</p>}
        {view.kind === "unverified" && (
          <>
            <p className="pro-error" role="alert">
              {m.unverified}
            </p>
            <div className="pro-actions">
              <Link className="pro-btn-secondary" to="/pro">
                {m.title}
              </Link>
            </div>
          </>
        )}
        {view.kind === "claiming" && (
          <div className="pro-status-head">
            <span className="pro-status-badge" aria-hidden="true">
              …
            </span>
            <p role="status">{m.claiming}</p>
          </div>
        )}
        {view.kind === "inflight" && (
          <>
            <p>{m.claimFailedHint}</p>
            <div className="pro-actions">
              <Link className="pro-btn-secondary" to="/pro">
                {m.title}
              </Link>
            </div>
          </>
        )}
        {view.kind === "done" && (
          <>
            <div className="pro-status-head">
              <span className="pro-status-badge" aria-hidden="true">
                ✓
              </span>
              <h1>{m.successTitle}</h1>
            </div>
            <p>{m.successBody}</p>
          </>
        )}
        {view.kind === "failed" && (
          <>
            {view.code && (
              <p className="pro-error" role="alert">
                {m.errors[view.code]}
              </p>
            )}
            <p>{view.code ? m.claimFailedHint : m.missingCheckout}</p>
            <div className="pro-actions">
              <Link className="pro-btn-secondary" to="/pro">
                {m.title}
              </Link>
            </div>
          </>
        )}
        <div className="pro-actions">
          <Link className="pro-btn-primary" to="/">
            {m.backToTools}
          </Link>
          {view.kind === "done" && (
            <Link className="pro-btn-secondary" to="/pro">
              {m.title}
            </Link>
          )}
        </div>
      </section>
    </main>
  );
}
