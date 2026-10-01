import { useRef, useState } from "react";
import { useMessages } from "@repo/i18n";
import { downloadText } from "./download";
import { MAX_IMPORT_BYTES } from "./export-format";
import { presetMessages } from "./messages";
import type { PresetsApi } from "./use-presets";

export type Naming = { mode: "create" | "rename"; initial: string } | null;

type Params<T> = {
  api: PresetsApi<T>;
  current: T;
  onApply(options: T): void;
  onSaved?(options: T): void;
  exportFileName: string;
};

export function usePresetBarActions<T>({ api, current, onApply, onSaved, exportFileName }: Params<T>) {
  const m = useMessages(presetMessages);
  const [selectedId, setSelectedId] = useState("");
  const [naming, setNaming] = useState<Naming>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const selected = api.presets.find((preset) => preset.id === selectedId) ?? null;

  function choose(id: string) {
    setSelectedId(id);
    const preset = api.presets.find((candidate) => candidate.id === id);
    if (preset) onApply(preset.options);
  }

  async function submitName(name: string) {
    const mode = naming?.mode;
    setNaming(null);
    if (mode === "rename") {
      // A vanished selection must never fall through to creating a new preset.
      if (selected) setNotice((await api.rename(selected.id, name)) ? null : m.failed);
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

  function exportPresets() {
    const json = api.exportJson();
    if (json) downloadText(json, exportFileName);
  }

  return {
    m, selectedId, selected, naming, setNaming, notice, fileInput,
    choose, submitName, overwrite, removeSelected, importFile, exportPresets,
  };
}
