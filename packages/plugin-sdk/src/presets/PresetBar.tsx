import { useId } from "react";
import { PresetActions } from "./PresetActions";
import { PresetNameForm } from "./PresetNameForm";
import { usePresetBarActions } from "./use-preset-bar-actions";
import type { PresetsApi } from "./use-presets";

export type PresetBarProps<T> = {
  api: PresetsApi<T>;
  current: T;
  onApply(options: T): void;
  /** Fires after a successful save-as or overwrite (e.g. to sync a legacy key). */
  onSaved?(options: T): void;
  exportFileName: string;
};

export function PresetBar<T>(props: PresetBarProps<T>) {
  const { api } = props;
  const selectId = useId();
  const a = usePresetBarActions(props);
  const { m } = a;

  return (
    <div className="preset-bar" role="group" aria-label={m.label}>
      <label className="field-label" htmlFor={selectId}>{m.label}</label>
      <select id={selectId} className="select-control" value={a.selectedId} disabled={!api.ready} onChange={(e) => a.choose(e.target.value)}>
        <option value="">{m.placeholder}</option>
        {api.presets.map((preset) => (
          <option key={preset.id} value={preset.id}>{preset.name}</option>
        ))}
      </select>

      {a.naming ? (
        <PresetNameForm
          initial={a.naming.initial}
          placeholder={m.namePlaceholder}
          confirmLabel={m.confirm}
          cancelLabel={m.cancel}
          onSubmit={(name) => void a.submitName(name)}
          onCancel={() => a.setNaming(null)}
        />
      ) : (
        <PresetActions
          m={m}
          isPro={api.tier === "pro"}
          ready={api.ready}
          canCreate={api.canCreate}
          limit={api.limit}
          hasSelection={a.selected !== null}
          selectedName={a.selected?.name ?? ""}
          fileInput={a.fileInput}
          onName={a.setNaming}
          onOverwrite={() => void a.overwrite()}
          onRemove={() => void a.removeSelected()}
          onExport={a.exportPresets}
          onImportFile={(file) => void a.importFile(file)}
        />
      )}

      {!api.persistent && <p className="field-help">{m.notPersistent}</p>}
      {api.skipped > 0 && <p className="field-help">{m.skippedNotice(api.skipped)}</p>}
      {a.notice && <p className="field-help" role="status">{a.notice}</p>}
    </div>
  );
}
