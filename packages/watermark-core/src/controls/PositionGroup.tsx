/**
 * @file 「定位」分组——锚点 / 自由 / 平铺三种模式各自的字段。
 *
 * 自由模式没有任何数值输入：位置由 `WatermarkPreview` 上的拖拽或方向键决定，
 * 这里只放一句提示文字。
 */

import { ANCHORS, type Placement } from "../lib/watermark-settings";
import { useMessages } from "@repo/i18n";
import { SegmentedControl, SliderField } from "./fields";
import { watermarkMessages } from "../messages";

type PlacementMode = Placement["mode"];

const MODES: readonly PlacementMode[] = ["anchor", "free", "tile"];

// 切换到某个模式时的起点值——与 ContentGroup 同样的道理：三种 Placement
// 没有可共享字段，切换时用一套顺眼的默认值，而不是搬运旧字段。
const DEFAULT_ANCHOR_PLACEMENT: Extract<Placement, { mode: "anchor" }> = {
  mode: "anchor",
  anchor: "br",
  offsetX: 3,
  offsetY: 3,
};
const DEFAULT_FREE_PLACEMENT: Extract<Placement, { mode: "free" }> = {
  mode: "free",
  x: 0.5,
  y: 0.5,
};
const DEFAULT_TILE_PLACEMENT: Extract<Placement, { mode: "tile" }> = {
  mode: "tile",
  angle: -30,
  gapX: 32,
  gapY: 32,
  stagger: true,
};

export type PositionGroupProps = {
  placement: Placement;
  onChange: (placement: Placement) => void;
  /** 宿主没有可拖拽的预览时（如 PDF）应关闭自由模式。 */
  allowFreePlacement?: boolean;
};

export function PositionGroup({
  placement,
  onChange,
  allowFreePlacement = true,
}: PositionGroupProps) {
  const m = useMessages(watermarkMessages).position;
  const modeOptions = MODES.filter(
    (mode) => allowFreePlacement || mode !== "free",
  ).map((value) => ({ value, label: m.modes[value] }));

  function switchMode(mode: PlacementMode) {
    if (mode === placement.mode) return;
    if (mode === "anchor") onChange(DEFAULT_ANCHOR_PLACEMENT);
    else if (mode === "free") onChange(DEFAULT_FREE_PLACEMENT);
    else onChange(DEFAULT_TILE_PLACEMENT);
  }

  return (
    <fieldset className="control-group">
      <legend>{m.legend}</legend>
      <SegmentedControl
        ariaLabel={m.modeAria}
        options={modeOptions}
        value={placement.mode}
        onChange={switchMode}
      />
      {placement.mode === "anchor" && (
        <AnchorFields placement={placement} onChange={onChange} />
      )}
      {placement.mode === "free" && <p className="field-hint">{m.freeHint}</p>}
      {placement.mode === "tile" && (
        <TileFields placement={placement} onChange={onChange} />
      )}
    </fieldset>
  );
}

type AnchorFieldsProps = {
  placement: Extract<Placement, { mode: "anchor" }>;
  onChange: (placement: Placement) => void;
};

function AnchorFields({ placement, onChange }: AnchorFieldsProps) {
  const m = useMessages(watermarkMessages).position;
  return (
    <>
      <div className="anchor-grid" role="group" aria-label={m.anchorGridAria}>
        {ANCHORS.map((anchor) => (
          <button
            key={anchor}
            type="button"
            className={anchor === placement.anchor ? "is-active" : ""}
            aria-pressed={anchor === placement.anchor}
            aria-label={m.anchors[anchor]}
            title={m.anchors[anchor]}
            onClick={() => onChange({ ...placement, anchor })}
          >
            <span aria-hidden="true" />
          </button>
        ))}
      </div>
      <SliderField
        id="wm-offset-x"
        label={m.offsetX}
        unit="%"
        min={-50}
        max={50}
        value={placement.offsetX}
        onChange={(offsetX) => onChange({ ...placement, offsetX })}
      />
      <SliderField
        id="wm-offset-y"
        label={m.offsetY}
        unit="%"
        min={-50}
        max={50}
        value={placement.offsetY}
        onChange={(offsetY) => onChange({ ...placement, offsetY })}
      />
    </>
  );
}

type TileFieldsProps = {
  placement: Extract<Placement, { mode: "tile" }>;
  onChange: (placement: Placement) => void;
};

function TileFields({ placement, onChange }: TileFieldsProps) {
  const m = useMessages(watermarkMessages).position;
  return (
    <>
      <SliderField
        id="wm-tile-angle"
        label={m.tileAngle}
        unit="°"
        min={-180}
        max={180}
        value={placement.angle}
        onChange={(angle) => onChange({ ...placement, angle })}
      />
      <SliderField
        id="wm-tile-gap-x"
        label={m.gapX}
        unit="px"
        min={1}
        max={200}
        value={placement.gapX}
        onChange={(gapX) => onChange({ ...placement, gapX })}
      />
      <SliderField
        id="wm-tile-gap-y"
        label={m.gapY}
        unit="px"
        min={1}
        max={200}
        value={placement.gapY}
        onChange={(gapY) => onChange({ ...placement, gapY })}
      />
      <label className="field field-checkbox">
        <input
          type="checkbox"
          checked={placement.stagger}
          onChange={(event) =>
            onChange({ ...placement, stagger: event.target.checked })
          }
        />
        <span>{m.stagger}</span>
      </label>
    </>
  );
}
