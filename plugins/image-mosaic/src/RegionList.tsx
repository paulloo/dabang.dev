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
  onUpdate: (id: string, patch: Partial<Omit<Region, "id">>) => void;
  onDelete: (id: string) => void;
};

const EFFECT_OPTIONS: ReadonlyArray<{ value: Effect; label: string }> = [
  { value: "mosaic", label: "马赛克" },
  { value: "blur", label: "模糊" },
  { value: "solid", label: "纯色块" },
];

const SHAPE_LABEL: Readonly<Record<Shape["kind"], string>> = {
  rect: "矩形",
  stroke: "笔画",
};

function RegionRow({
  region,
  index,
  isSelected,
  onSelect,
  onUpdate,
  onDelete,
}: {
  region: Region;
  index: number;
  isSelected: boolean;
  onSelect: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Omit<Region, "id">>) => void;
  onDelete: (id: string) => void;
}): ReactElement {
  const range = STRENGTH_RANGE[region.effect];

  return (
    <li
      className={`mosaic-region-row${isSelected ? " is-selected" : ""}`}
      onClick={() => onSelect(region.id)}
    >
      <span className="mosaic-region-index">{index + 1}</span>
      <span className="mosaic-region-shape">{SHAPE_LABEL[region.shape.kind]}</span>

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
            onChange={(event) => onUpdate(region.id, { strength: Number(event.target.value) })}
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
  onDelete,
}: RegionListProps): ReactElement {
  if (regions.length === 0) {
    return (
      <p className="mosaic-region-empty">还没有遮盖区域，框选或涂抹图片来添加一个。</p>
    );
  }

  return (
    <ul className="mosaic-region-list">
      {regions.map((region, index) => (
        <RegionRow
          key={region.id}
          region={region}
          index={index}
          isSelected={region.id === selectedId}
          onSelect={onSelect}
          onUpdate={onUpdate}
          onDelete={onDelete}
        />
      ))}
    </ul>
  );
}
