/**
 * @file 「预设」分组——把当前参数保存为下次打开时的默认值。
 *
 * 只有「保存」,没有「加载」按钮：加载发生在插件挂载时（见
 * `ImageWatermarkPlugin.tsx`），不需要用户手动触发。
 */

import { useMessages } from "@repo/i18n";
import { watermarkMessages } from "../messages";

export type PresetGroupProps = {
  onSave: () => void;
  saved: boolean;
};

export function PresetGroup({ onSave, saved }: PresetGroupProps) {
  const m = useMessages(watermarkMessages).preset;
  return (
    <fieldset className="control-group">
      <legend>{m.legend}</legend>
      <button type="button" className="ghost-button" onClick={onSave}>
        {m.save}
      </button>
      {saved && <p className="field-hint is-success">{m.saved}</p>}
    </fieldset>
  );
}
