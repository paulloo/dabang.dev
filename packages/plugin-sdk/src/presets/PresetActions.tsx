import type { RefObject } from "react";
import { useEntitlement } from "../entitlement";
import type { presetMessages } from "./messages";
import type { Naming } from "./use-preset-bar-actions";

type Messages = (typeof presetMessages)["en"];

export type PresetActionsProps = {
  m: Messages;
  isPro: boolean;
  ready: boolean;
  canCreate: boolean;
  limit: number | null;
  hasSelection: boolean;
  fileInput: RefObject<HTMLInputElement | null>;
  onName(naming: NonNullable<Naming>): void;
  selectedName: string;
  onOverwrite(): void;
  onRemove(): void;
  onExport(): void;
  onImportFile(file: File | undefined): void;
};

export function PresetActions(p: PresetActionsProps) {
  const { upgradeHref } = useEntitlement();
  const { m } = p;
  const proOnly = (label: string) =>
    upgradeHref ? (
      <a className="preset-pro-link" href={upgradeHref} target="_blank" rel="noopener">
        {label} · {m.proSuffix}
      </a>
    ) : null;

  return (
    <div className="preset-actions">
      {p.canCreate ? (
        <button type="button" disabled={!p.ready} onClick={() => p.onName({ mode: "create", initial: "" })}>{m.saveAs}</button>
      ) : upgradeHref ? (
        <a className="preset-upgrade" href={upgradeHref} target="_blank" rel="noopener">{m.upgrade(p.limit ?? 0)}</a>
      ) : null}
      <button type="button" disabled={!p.hasSelection} onClick={p.onOverwrite}>{m.save}</button>
      <button type="button" disabled={!p.hasSelection} onClick={() => p.onName({ mode: "rename", initial: p.selectedName })}>{m.rename}</button>
      <button type="button" disabled={!p.hasSelection} onClick={p.onRemove}>{m.remove}</button>
      {p.isPro ? (
        <>
          <button type="button" onClick={p.onExport}>{m.exportLabel}</button>
          <button type="button" onClick={() => p.fileInput.current?.click()}>{m.importLabel}</button>
          <input
            ref={p.fileInput}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              p.onImportFile(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </>
      ) : (
        <>
          {proOnly(m.exportLabel)}
          {proOnly(m.importLabel)}
        </>
      )}
    </div>
  );
}
