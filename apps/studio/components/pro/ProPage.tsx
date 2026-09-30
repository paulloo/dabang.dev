import { useState } from "react";
import { useLocale, useMessages } from "@repo/i18n";
import { proMessages } from "../../lib/pro/messages";
import { PRO_DEVICE_LIMIT, PRO_PRICE } from "../../lib/pro/pro-config";
import { useProLicense } from "../../lib/pro/pro-license";

export function ProPage() {
  const m = useMessages(proMessages);
  const locale = useLocale();
  const pro = useProLicense();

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
      <h1>{m.title}</h1>
      <p className="pro-lead">{m.lead}</p>
      {pro.error && <p className="pro-error" role="alert">{m.errors[pro.error]}</p>}
      {pro.unverified && <p className="pro-error" role="alert">{m.unverified}</p>}
      {pro.tier === "pro" && pro.info ? <ActiveCard /> : (
        <>
          <section className="pro-card">
            <p className="pro-price">{m.price(PRO_PRICE.amount, PRO_PRICE.currency)} <span>{m.lifetime}</span></p>
            <ul>{m.perks.map((perk) => <li key={perk}>{perk}</li>)}</ul>
            <button type="button" className="process-button" disabled={pro.busy} onClick={() => void pro.startCheckout(locale)}>{m.buy}</button>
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
    <form className="pro-card" onSubmit={(event) => { event.preventDefault(); void pro.activate(key); }}>
      <h2>{m.haveKey}</h2>
      <label className="field-label" htmlFor="pro-key">{m.keyLabel}</label>
      <input id="pro-key" type="text" autoComplete="off" spellCheck={false} maxLength={200} placeholder={m.keyPlaceholder} value={key} onChange={(e) => setKey(e.target.value)} />
      <button type="submit" disabled={pro.busy || !key.trim()}>{m.activate}</button>
    </form>
  );
}

function ActiveCard() {
  const m = useMessages(proMessages);
  const pro = useProLicense();
  if (!pro.info) return null;
  return (
    <section className="pro-card">
      <h2>{m.activeTitle}</h2>
      <dl>
        <dt>{m.keyRow}</dt><dd>{pro.info.maskedKey}</dd>
        <dt>{m.deviceRow}</dt><dd>{pro.info.instanceName}</dd>
      </dl>
      <p className="field-help">{m.deviceLimit(PRO_DEVICE_LIMIT)}</p>
      <div className="pro-actions">
        <button type="button" disabled={pro.busy} onClick={() => void pro.revalidate()}>{m.revalidate}</button>
        <button type="button" disabled={pro.busy} onClick={() => { if (window.confirm(m.confirmDeactivate)) void pro.deactivate(); }}>{m.deactivate}</button>
      </div>
    </section>
  );
}
