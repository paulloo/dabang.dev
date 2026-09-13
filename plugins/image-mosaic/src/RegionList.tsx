/**
 * @file 区域列表：逐个区域改效果、强度、颜色，或删除。
 *
 * 矩形/笔画在画布上各自的编辑手势已经在 `RegionCanvas` 里实现，这里只是同一份
 * `regions` 状态的另一个受控视图——纯展示 + 事件转发，不持有任何自己的状态。
 */
import type { ReactElement } from "react";
import { CloseIcon } from "@repo/image-core";
import { STRENGTH_RANGE, type Effect, type Region, type Shape } from "./lib/regions";

export type RegionListProps = {
  regions: readonly Region[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** 效果切换、颜色选择——离散的一次性动作，每次 onChange 都是完整的一步。 */
  onUpdate: (id: string, patch: Partial<Omit<Region, "id">>) => void;
  /**
   * 强度滑杆专用：拖动过程中的每个刻度都会调一次。跟 `onUpdate` 分开是因为
   * 拖动是连续手势，父组件需要把它合并成一步撤销——不能像 `onUpdate` 那样
   * 每次调用都直接落地成一步。见 `onCommitStrength`。
   */
  onAdjustStrength: (id: string, strength: number) => void;
  /** 强度滑杆的拖动/键盘调整结束时调用一次，让父组件把这段调整合并成一步。 */
  onCommitStrength: () => void;
  onDelete: (id: string) => void;
};

const EFFECT_OPTIONS: ReadonlyArray<{ value: Effect; label: string }> = [
  { value: "mosaic", label: "马赛克" },
  { value: "blur", label: "模糊" },
  { value: "solid", label: "纯色块" },
];

const SHAPE_LABEL: Readonly<Record<Shape["kind"], string>> = {
  rect: "矩形区域",
  stroke: "涂抹区域",
};

/** 涂抹区域画在覆盖 canvas 上，不参与画布上的拖拽/命中——这条限制说明必须
 * 让用户在这里看到，而不是留给他们自己发现「为什么这条笔画拖不动」。 */
const BRUSH_LIMITATION_NOTICE =
  "涂抹区域不能在画面上拖动，可在此处删除后重新涂抹。";

function RegionRow({
  region,
  index,
  isSelected,
  onSelect,
  onUpdate,
  onAdjustStrength,
  onCommitStrength,
  onDelete,
}: {
  region: Region;
  index: number;
  isSelected: boolean;
  onSelect: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Omit<Region, "id">>) => void;
  onAdjustStrength: (id: string, strength: number) => void;
  onCommitStrength: () => void;
  onDelete: (id: string) => void;
}): ReactElement {
  const range = STRENGTH_RANGE[region.effect];

  return (
    <li
      className={`mosaic-region-row${isSelected ? " is-selected" : ""}`}
      onClick={() => onSelect(region.id)}
    >
      <span className="mosaic-region-index">{index + 1}</span>
      <span className="mosaic-region-shape">
        {SHAPE_LABEL[region.shape.kind]} {index + 1}
      </span>
      {region.shape.kind === "stroke" && (
        <span className="mosaic-region-radius">半径 {region.shape.radius}px</span>
      )}

      <label className="field field-inline">
        <span>效果</span>
        <select
          value={region.effect}
          onChange={(event) => onUpdate(region.id, { effect: event.target.value as Effect })}
        >
          {EFFECT_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>

      {region.effect !== "solid" && (
        <label className="field field-inline">
          <span>强度</span>
          <input
            type="range"
            min={range.min}
            max={range.max}
            value={region.strength}
            onChange={(event) => onAdjustStrength(region.id, Number(event.target.value))}
            // 拖动滑杆每个刻度都会走 onChange；只有松开（鼠标/触摸的
            // pointerup，或按住方向键后松开的 keyup）才算这次调整完成，
            // 应该合并成一步撤销——跟 RegionCanvas 里画布拖拽用
            // onGestureEnd 收尾是同一个道理。
            onPointerUp={onCommitStrength}
            onKeyUp={onCommitStrength}
          />
          <b>{region.strength}</b>
        </label>
      )}

      {region.effect === "solid" && (
        <label className="field field-inline">
          <span>颜色</span>
          <input
            type="color"
            value={region.color}
            onChange={(event) => onUpdate(region.id, { color: event.target.value })}
          />
        </label>
      )}

      <button
        type="button"
        className="icon-button ghost"
        aria-label={`删除第 ${index + 1} 个区域`}
        onClick={(event) => {
          event.stopPropagation();
          onDelete(region.id);
        }}
      >
        <CloseIcon />
      </button>
    </li>
  );
}

export function RegionList({
  regions,
  selectedId,
  onSelect,
  onUpdate,
  onAdjustStrength,
  onCommitStrength,
  onDelete,
}: RegionListProps): ReactElement {
  return (
    <>
      <p className="mosaic-hint">{BRUSH_LIMITATION_NOTICE}</p>
      {regions.length === 0 ? (
        <p className="mosaic-region-empty">还没有遮盖区域，框选或涂抹图片来添加一个。</p>
      ) : (
        <ul className="mosaic-region-list">
          {regions.map((region, index) => (
            <RegionRow
              key={region.id}
              region={region}
              index={index}
              isSelected={region.id === selectedId}
              onSelect={onSelect}
              onUpdate={onUpdate}
              onAdjustStrength={onAdjustStrength}
              onCommitStrength={onCommitStrength}
              onDelete={onDelete}
            />
          ))}
        </ul>
      )}
    </>
  );
}
