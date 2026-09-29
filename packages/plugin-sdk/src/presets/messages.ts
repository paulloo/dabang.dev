// packages/plugin-sdk/src/presets/messages.ts
import { defineMessages } from "@repo/i18n";

export const presetMessages = defineMessages<{
  label: string;
  placeholder: string;
  saveAs: string;
  save: string;
  rename: string;
  remove: string;
  exportLabel: string;
  importLabel: string;
  proSuffix: string;
  namePlaceholder: string;
  confirm: string;
  cancel: string;
  confirmDelete: (name: string) => string;
  upgrade: (limit: number) => string;
  notPersistent: string;
  saved: string;
  failed: string;
  imported: (imported: number, skipped: number) => string;
  importErrors: Record<"invalid_file" | "wrong_namespace" | "too_large", string>;
  skippedNotice: (count: number) => string;
}>({
  en: {
    label: "Presets",
    placeholder: "Choose a preset…",
    saveAs: "Save as new",
    save: "Save",
    rename: "Rename",
    remove: "Delete",
    exportLabel: "Export",
    importLabel: "Import",
    proSuffix: "Pro",
    namePlaceholder: "Preset name",
    confirm: "OK",
    cancel: "Cancel",
    confirmDelete: (name) => `Delete preset “${name}”?`,
    upgrade: (limit) => `Free includes ${limit} preset. Upgrade to Pro for unlimited presets.`,
    notPersistent: "This browser mode can't store presets; they will be lost when you close the tab.",
    saved: "Preset saved",
    failed: "Couldn't save the preset. Storage may be full.",
    imported: (imported, skipped) => `Imported ${imported}, skipped ${skipped}.`,
    importErrors: {
      invalid_file: "That file isn't a Dabang preset export.",
      wrong_namespace: "Those presets belong to a different tool.",
      too_large: "That file is too large (max 1 MB).",
    },
    skippedNotice: (count) => `${count} saved preset(s) couldn't be read by this version and are hidden.`,
  },
  zh: {
    label: "预设",
    placeholder: "选择预设…",
    saveAs: "另存为新预设",
    save: "保存",
    rename: "重命名",
    remove: "删除",
    exportLabel: "导出",
    importLabel: "导入",
    proSuffix: "Pro",
    namePlaceholder: "预设名称",
    confirm: "确定",
    cancel: "取消",
    confirmDelete: (name) => `删除预设「${name}」？`,
    upgrade: (limit) => `免费版可保存 ${limit} 个预设，升级 Pro 可无限保存。`,
    notPersistent: "当前浏览器模式无法保存预设，关闭标签页后会丢失。",
    saved: "预设已保存",
    failed: "预设保存失败，存储空间可能已满。",
    imported: (imported, skipped) => `已导入 ${imported} 个，跳过 ${skipped} 个。`,
    importErrors: {
      invalid_file: "这不是 Dabang 预设导出文件。",
      wrong_namespace: "这些预设属于其他工具。",
      too_large: "文件过大（上限 1 MB）。",
    },
    skippedNotice: (count) => `有 ${count} 个已保存的预设无法被当前版本读取，已隐藏。`,
  },
});
