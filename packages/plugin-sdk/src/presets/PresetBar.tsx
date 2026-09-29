// packages/plugin-sdk/src/presets/PresetBar.tsx
import { useRef, useState } from "react";
import { useMessages } from "@repo/i18n";
import { useEntitlement } from "../entitlement";
import { downloadText } from "./download";
import { MAX_IMPORT_BYTES } from "./export-format";
import { presetMessages } from "./messages";
import { PresetNameForm } from "./PresetNameForm";
import type { PresetsApi } from "./use-presets";

export type PresetBarProps<T> = {
  api: PresetsApi<T>;
  current: T;
  onApply(options: T): void;
  /** Fires after a successful save-as or overwrite (e.g. to sync a legacy key). */
  onSaved?(options: T): void;
  exportFileName: string;
};

type Naming = { mode: "create" | "rename"; initial: string } | null;

export function PresetBar<T>({ api, current, onApply, onSaved, exportFileName }: PresetBarProps<T>) {
  const m = useMessages(presetMessages);
  const { upgradeHref } = useEntitlement();
  const [selectedId, setSelectedId] = useState("");
  const [naming, setNaming] = useState<Naming>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const selected = api.presets.find((preset) => preset.id === selectedId) ?? null;
  const isPro = api.tier === "pro";

  function choose(id: string) {
    setSelectedId(id);
    const preset = api.presets.find((candidate) => candidate.id === id);
    if (preset) onApply(preset.options);
  }

  async function submitName(name: string) {
    const mode = naming?.mode;
    setNaming(null);
    if (mode === "rename" && selected) {
      setNotice((await api.rename(selected.id, name)) ? null : m.failed);
      return;
    }
    const created = await api.saveAs(name, current);
    if (!created) return setNotice(m.failed);
    setSelectedId(created.id);
    setNotice(m.saved);
    onSaved?.(current);
  }

  async function overwrite() {
    if (!selected) return;
    const ok = await api.overwrite(selected.id, current);
    setNotice(ok ? m.saved : m.failed);
    if (ok) onSaved?.(current);
  }

  async function removeSelected() {
    if (!selected || !window.confirm(m.confirmDelete(selected.name))) return;
    if (await api.remove(selected.id)) setSelectedId("");
  }

  async function importFile(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) return setNotice(m.importErrors.too_large);
    const summary = await api.importJson(await file.text());
    if (!summary) return;
    setNotice("error" in summary ? m.importErrors[summary.error] : m.imported(summary.imported, summary.skipped));
  }

  const proOnly = (label: string) =>
    upgradeHref ? (
      <a className="preset-pro-link" href={upgradeHref}>
        {label} · {m.proSuffix}
      </a>
    ) : null;

  return (
    <div className="preset-bar" role="group" aria-label={m.label}>
      <label className="field-label" htmlFor="preset-select">{m.label}</label>
      <select id="preset-select" className="select-control" value={selectedId} disabled={!api.ready} onChange={(e) => choose(e.target.value)}>
        <option value="">{m.placeholder}</option>
        {api.presets.map((preset) => (
          <option key={preset.id} value={preset.id}>{preset.name}</option>
        ))}
      </select>

      {naming ? (
        <PresetNameForm
          initial={naming.initial}
          placeholder={m.namePlaceholder}
          confirmLabel={m.confirm}
          cancelLabel={m.cancel}
          onSubmit={(name) => void submitName(name)}
          onCancel={() => setNaming(null)}
        />
      ) : (
        <div className="preset-actions">
          {api.canCreate ? (
            <button type="button" onClick={() => setNaming({ mode: "create", initial: "" })}>{m.saveAs}</button>
          ) : upgradeHref ? (
            <a className="preset-upgrade" href={upgradeHref}>{m.upgrade(api.limit ?? 0)}</a>
          ) : null}
          <button type="button" disabled={!selected} onClick={() => void overwrite()}>{m.save}</button>
          <button type="button" disabled={!selected} onClick={() => selected && setNaming({ mode: "rename", initial: selected.name })}>{m.rename}</button>
          <button type="button" disabled={!selected} onClick={() => void removeSelected()}>{m.remove}</button>
          {isPro ? (
            <>
              <button type="button" onClick={() => { const json = api.exportJson(); if (json) downloadText(json, exportFileName); }}>{m.exportLabel}</button>
              <button type="button" onClick={() => fileInput.current?.click()}>{m.importLabel}</button>
              <input ref={fileInput} type="file" accept="application/json,.json" hidden onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ""; }} />
            </>
          ) : (
            <>
              {proOnly(m.exportLabel)}
              {proOnly(m.importLabel)}
            </>
          )}
        </div>
      )}

      {!api.persistent && <p className="field-help">{m.notPersistent}</p>}
      {api.skipped > 0 && <p className="field-help">{m.skippedNotice(api.skipped)}</p>}
      {notice && <p className="field-help" role="status">{notice}</p>}
    </div>
  );
}
