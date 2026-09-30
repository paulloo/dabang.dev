import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useMessages } from "@repo/i18n";
import { proMessages } from "../../lib/pro/messages";
import { useProLicense } from "../../lib/pro/pro-license";
import type { ProErrorCode } from "../../lib/pro/protocol";

// Spec OQ-001: license keys may appear on the checkout shortly after
// completion; retry only these two codes.
const RETRYABLE: ReadonlySet<ProErrorCode> = new Set(["no_license_on_checkout", "checkout_not_completed"]);
const MAX_ATTEMPTS = 3;

type Phase = { kind: "claiming" } | { kind: "done" } | { kind: "failed"; code: ProErrorCode | null };

export function ProSuccessPage({ checkoutId, retryDelayMs = 2000 }: { checkoutId: string | undefined; retryDelayMs?: number }) {
  const m = useMessages(proMessages);
  const pro = useProLicense();
  const [phase, setPhase] = useState<Phase>(() =>
    pro.info ? { kind: "done" } : checkoutId ? { kind: "claiming" } : { kind: "failed", code: null },
  );
  // Each claim activates a new Creem instance (a device slot): never run twice.
  const started = useRef(false);

  useEffect(() => {
    if (started.current || !checkoutId || pro.info) return;
    started.current = true;
    void (async () => {
      let code: ProErrorCode | null = null;
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
        code = await pro.claim(checkoutId);
        if (code === null || !RETRYABLE.has(code) || attempt === MAX_ATTEMPTS) break;
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      }
      if (code === null) {
        window.history.replaceState(null, "", window.location.pathname);
        setPhase({ kind: "done" });
      } else {
        setPhase({ kind: "failed", code });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkoutId]);

  return (
    <main className="pro-page">
      {phase.kind === "claiming" && <p role="status">{m.claiming}</p>}
      {phase.kind === "done" && (
        <>
          <h1>{m.successTitle}</h1>
          <p>{m.successBody}</p>
        </>
      )}
      {phase.kind === "failed" && (
        <>
          {phase.code && <p className="pro-error" role="alert">{m.errors[phase.code]}</p>}
          <p>{phase.code ? m.claimFailedHint : m.missingCheckout}</p>
          <Link to="/pro">{m.title}</Link>
        </>
      )}
      <Link to="/">{m.backToTools}</Link>
    </main>
  );
}
