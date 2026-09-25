/**
 * @file 「通用」分组——不透明度与旋转角。
 *
 * 旋转角在 tile 模式下不生效（角度由 `placement.angle` 接管，见
 * `watermark-settings.ts` 顶部注释），滑杆仍然显示但禁用，并给出提示，而不是
 * 直接隐藏——用户切换回其他模式时应该看到自己上次设的值还在。
 */

import { useMessages } from "@repo/i18n";
import { SliderField } from "./fields";
import { watermarkMessages } from "../messages";

export type GeneralGroupProps = {
  opacity: number;
  rotation: number;
  rotationDisabled: boolean;
  onOpacityChange: (opacity: number) => void;
  onRotationChange: (rotation: number) => void;
};

export function GeneralGroup({
  opacity,
  rotation,
  rotationDisabled,
  onOpacityChange,
  onRotationChange,
}: GeneralGroupProps) {
  const m = useMessages(watermarkMessages).general;
  return (
    <fieldset className="control-group">
      <legend>{m.legend}</legend>
      <SliderField
        id="wm-opacity"
        label={m.opacity}
        unit="%"
        min={0}
        max={100}
        step={5}
        value={Math.round(opacity * 100)}
        onChange={(pct) => onOpacityChange(pct / 100)}
      />
      <SliderField
        id="wm-rotation"
        label={m.rotation}
        unit="°"
        min={-180}
        max={180}
        value={rotation}
        disabled={rotationDisabled}
        onChange={onRotationChange}
      />
      {rotationDisabled && <p className="field-hint">{m.rotationTileHint}</p>}
    </fieldset>
  );
}
