import { useState } from "react";
import { useLocale, useMessages } from "@repo/i18n";
import { proMessages } from "../../lib/pro/messages";
import {
  PDF_PRO_PRICE,
  PRO_DEVICE_LIMIT,
  PRO_PRICE,
} from "../../lib/pro/pro-config";
import { useProLicense } from "../../lib/pro/pro-license";

export function ProPage() {
  const m = useMessages(proMessages);
  const locale = useLocale();
  const pro = useProLicense();
  const requestedKit =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("kit")
      : null;
  const focusPdfPro = requestedKit === "pdf-pro";

  if (!pro.available) {
    return (
      <main className="pro-page">
        <h1>{m.title}</h1>
        <p>{m.unavailable}</p>
      </main>
    );
  }

  return (
    <main className="pro-page">
      <header className="pro-header">
        <p className="pro-eyebrow">{m.eyebrow}</p>
        <h1>{m.title}</h1>
        <p className="pro-lead">{m.lead}</p>
      </header>
      {pro.error && (
        <p className="pro-error" role="alert">
          {m.errors[pro.error]}
        </p>
      )}
      {pro.unverified && (
        <p className="pro-error" role="alert">
          {m.unverified}
        </p>
      )}
      {pro.tier === "pro" && pro.info ? (
        <ActiveCard />
      ) : (
        <>
          <section
            className={focusPdfPro ? "pro-card pro-card-featured" : "pro-card"}
          >
            <p className="pro-eyebrow">{m.pdfProBadge}</p>
            <h2>{m.pdfProTitle}</h2>
            <p className="field-help">{m.pdfProLead}</p>
            <p className="pro-price">
              {m.price(PDF_PRO_PRICE.amount, PDF_PRO_PRICE.currency)}{" "}
              <span>{m.pdfProLifetime}</span>
            </p>
            <ul className="pro-perks">
              {m.pdfProPerks.map((perk) => (
                <li key={perk}>{perk}</li>
              ))}
            </ul>
            <div className="pro-actions">
              <button
                type="button"
                className="process-button"
                disabled={pro.busy}
                onClick={() => void pro.startCheckout(locale, "pdf-pro")}
              >
                {m.pdfProBuy}
              </button>
            </div>
          </section>

          <section
            className={focusPdfPro ? "pro-card" : "pro-card pro-card-featured"}
          >
            <p className="pro-eyebrow">{m.bundleBadge}</p>
            <h2>{m.bundleTitle}</h2>
            <p className="pro-price">
              {m.price(PRO_PRICE.amount, PRO_PRICE.currency)}{" "}
              <span>{m.lifetime}</span>
            </p>
            <ul className="pro-perks">
              {m.perks.map((perk) => (
                <li key={perk}>{perk}</li>
              ))}
            </ul>
            <div className="pro-actions">
              <button
                type="button"
                className="process-button"
                disabled={pro.busy}
                onClick={() => void pro.startCheckout(locale)}
              >
                {m.buy}
              </button>
            </div>
            <p className="field-help">{m.freeNote}</p>
          </section>
          <ActivateForm />
        </>
      )}
    </main>
  );
}

function ActivateForm() {
  const m = useMessages(proMessages);
  const pro = useProLicense();
  const [key, setKey] = useState("");
  return (
    <form
      className="pro-card"
      onSubmit={(event) => {
        event.preventDefault();
        void pro.activate(key);
      }}
    >
      <h2>{m.haveKey}</h2>
      <label className="field-label" htmlFor="pro-key">
        {m.keyLabel}
      </label>
      <div className="pro-input-row">
        <input
          id="pro-key"
          type="text"
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          placeholder={m.keyPlaceholder}
          value={key}
          onChange={(e) => setKey(e.target.value)}
        />
        <button
          type="submit"
          className="pro-btn-secondary"
          disabled={pro.busy || !key.trim()}
        >
          {m.activate}
        </button>
      </div>
    </form>
  );
}

function ActiveCard() {
  const m = useMessages(proMessages);
  const pro = useProLicense();
  const [copiedKind, setCopiedKind] = useState<"token" | "cli" | "kit" | null>(
    null,
  );
  if (!pro.info) return null;

  const copyText = async (kind: "token" | "cli" | "kit", value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKind(kind);
      window.setTimeout(() => setCopiedKind(null), 1800);
    } catch {
      // Clipboard may be unavailable in non-secure contexts.
    }
  };
  const hasPdfPro = pro.entitlements.includes("pdf-pro");

  return (
    <>
      <section className="pro-card pro-card-featured">
        <div className="pro-status-head">
          <span className="pro-status-badge" aria-hidden="true">
            ✓
          </span>
          <h2>{m.activeTitle}</h2>
        </div>
        <dl>
          <dt>{m.keyRow}</dt>
          <dd>{pro.info.maskedKey}</dd>
          <dt>{m.deviceRow}</dt>
          <dd>{pro.info.instanceName}</dd>
          {pro.entitlements.length > 0 && (
            <>
              <dt>{m.entitlementsRow}</dt>
              <dd>{pro.entitlements.join(", ")}</dd>
            </>
          )}
        </dl>
        <p className="field-help">{m.deviceLimit(PRO_DEVICE_LIMIT)}</p>
        <div className="pro-actions">
          <button
            type="button"
            className="pro-btn-secondary"
            disabled={pro.busy}
            onClick={() => void pro.revalidate()}
          >
            {m.revalidate}
          </button>
          <button
            type="button"
            className="pro-btn-danger"
            disabled={pro.busy}
            onClick={() => {
              if (window.confirm(m.confirmDeactivate)) void pro.deactivate();
            }}
          >
            {m.deactivate}
          </button>
        </div>
      </section>

      <section className="pro-card">
        <h2>{m.localRuntimeTitle}</h2>
        <p className="field-help">{m.localRuntimeHint}</p>
        <div className="pro-actions">
          <button
            type="button"
            className="pro-btn-primary"
            onClick={() => void copyText("token", pro.info!.token)}
          >
            {copiedKind === "token" ? m.copied : m.copyToken}
          </button>
          <button
            type="button"
            className="pro-btn-secondary"
            onClick={() =>
              void copyText(
                "cli",
                `dabang license import --token "${pro.info!.token}"`,
              )
            }
          >
            {copiedKind === "cli" ? m.copied : m.copyCliCmd}
          </button>
          {hasPdfPro && (
            <button
              type="button"
              className="pro-btn-secondary"
              onClick={() => void copyText("kit", "dabang kit install pdf-pro")}
            >
              {copiedKind === "kit" ? m.copied : m.copyKitInstallCmd}
            </button>
          )}
        </div>
      </section>
    </>
  );
}
