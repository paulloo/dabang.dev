/**
 * @file 「预设」分组——把当前参数保存为下次打开时的默认值。
 *
 * 只有「保存」,没有「加载」按钮：加载发生在插件挂载时（见
 * `ImageWatermarkPlugin.tsx`），不需要用户手动触发。
 */

export type PresetGroupProps = {
  onSave: () => void;
  saved: boolean;
};

export function PresetGroup({ onSave, saved }: PresetGroupProps) {
  return (
    <fieldset className="control-group">
      <legend>预设</legend>
      <button type="button" className="ghost-button" onClick={onSave}>
        保存为默认
      </button>
      {saved && (
        <p className="field-hint is-success">已保存，下次打开将自动应用。</p>
      )}
    </fieldset>
  );
}
