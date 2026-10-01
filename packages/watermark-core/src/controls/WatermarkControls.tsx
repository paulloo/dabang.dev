/**
 * @file 参数面板外壳——组合四个控件分组，把每一次字段修改整理成一份完整的
 * 新 `WatermarkSettings`。
 *
 * 分组本身（内容 / 定位 / 通用 / 预设）拆到 `./controls/*`：每组的字段数量、
 * 切换逻辑都不小，塞进一个文件会让这里变成一堆平铺的 JSX。这个文件只做
 * 一件事——把子组件的局部更新（一个 Source、一个 Placement、一个数字）
 * 落回顶层设置对象，不在这里重复任何字段级 UI。
 */

import { ContentGroup } from "./ContentGroup";
import { GeneralGroup } from "./GeneralGroup";
import { PositionGroup } from "./PositionGroup";
import { PresetGroup } from "./PresetGroup";
import type {
  Placement,
  Source,
  WatermarkSettings,
} from "../lib/watermark-settings";

export type WatermarkControlsProps = {
  settings: WatermarkSettings;
  onSettingsChange: (next: WatermarkSettings) => void;
  logoFileName: string | null;
  onLogoFileChange: (file: File | null) => void;
  onSavePreset?: () => void;
  presetSaved?: boolean;
  /** 默认 true；没有可拖拽预览的宿主传 false，隐藏「自由」定位。 */
  allowFreePlacement?: boolean;
};

export function WatermarkControls({
  settings,
  onSettingsChange,
  logoFileName,
  onLogoFileChange,
  onSavePreset,
  presetSaved,
  allowFreePlacement = true,
}: WatermarkControlsProps) {
  function updateSource(source: Source) {
    onSettingsChange({ ...settings, source });
  }

  function updatePlacement(placement: Placement) {
    onSettingsChange({ ...settings, placement });
  }

  function updateOpacity(opacity: number) {
    onSettingsChange({ ...settings, opacity });
  }

  function updateRotation(rotation: number) {
    onSettingsChange({ ...settings, rotation });
  }

  return (
    <div className="watermark-controls">
      <ContentGroup
        source={settings.source}
        onChange={updateSource}
        logoFileName={logoFileName}
        onLogoFileChange={onLogoFileChange}
      />
      <PositionGroup
        placement={settings.placement}
        onChange={updatePlacement}
        allowFreePlacement={allowFreePlacement}
      />
      <GeneralGroup
        opacity={settings.opacity}
        rotation={settings.rotation}
        rotationDisabled={settings.placement.mode === "tile"}
        onOpacityChange={updateOpacity}
        onRotationChange={updateRotation}
      />
      {onSavePreset && (
        <PresetGroup onSave={onSavePreset} saved={presetSaved ?? false} />
      )}
    </div>
  );
}
