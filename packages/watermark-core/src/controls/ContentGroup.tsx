/**
 * @file 「水印内容」分组——文字 / Logo 二选一，各自的参数字段。
 */

import { useRef } from "react";
import { SegmentedControl, SliderField } from "./fields";
import type { Outline, Source } from "../lib/watermark-settings";

type SourceKind = Source["kind"];

const KIND_OPTIONS: readonly { value: SourceKind; label: string }[] = [
  { value: "text", label: "文字" },
  { value: "logo", label: "Logo" },
];

const OUTLINE_OPTIONS: readonly { value: Outline; label: string }[] = [
  { value: "none", label: "无" },
  { value: "stroke", label: "描边" },
  { value: "shadow", label: "阴影" },
];

// 切换类型时的起点值。两种 Source 没有可共享的字段，索性各自用一套顺眼的
// 默认值，而不是试图从旧值里挑几个字段搬过去。
const DEFAULT_TEXT_SOURCE: Extract<Source, { kind: "text" }> = {
  kind: "text",
  text: "仅供验证使用",
  sizePct: 5,
  color: "#ffffff",
  weight: 600,
  outline: "stroke",
};
const DEFAULT_LOGO_SOURCE: Extract<Source, { kind: "logo" }> = {
  kind: "logo",
  widthPct: 20,
};

export type ContentGroupProps = {
  source: Source;
  onChange: (source: Source) => void;
  logoFileName: string | null;
  onLogoFileChange: (file: File | null) => void;
};

export function ContentGroup({
  source,
  onChange,
  logoFileName,
  onLogoFileChange,
}: ContentGroupProps) {
  function switchKind(kind: SourceKind) {
    if (kind === source.kind) return;
    onChange(kind === "text" ? DEFAULT_TEXT_SOURCE : DEFAULT_LOGO_SOURCE);
  }

  return (
    <fieldset className="control-group">
      <legend>水印内容</legend>
      <SegmentedControl
        ariaLabel="水印类型"
        options={KIND_OPTIONS}
        value={source.kind}
        onChange={switchKind}
      />

      {source.kind === "text" ? (
        <TextFields source={source} onChange={onChange} />
      ) : (
        <LogoFields
          source={source}
          onChange={onChange}
          logoFileName={logoFileName}
          onLogoFileChange={onLogoFileChange}
        />
      )}
    </fieldset>
  );
}

type TextFieldsProps = {
  source: Extract<Source, { kind: "text" }>;
  onChange: (source: Source) => void;
};

function TextFields({ source, onChange }: TextFieldsProps) {
  return (
    <>
      <label className="field">
        <span className="field-head">
          <span>文字内容</span>
        </span>
        <input
          type="text"
          maxLength={60}
          value={source.text}
          onChange={(event) =>
            onChange({ ...source, text: event.target.value })
          }
        />
      </label>
      <SliderField
        id="wm-text-size"
        label="字号"
        unit="%"
        min={0.5}
        max={40}
        step={0.5}
        value={source.sizePct}
        onChange={(sizePct) => onChange({ ...source, sizePct })}
      />
      <label className="field field-inline">
        <span className="field-head">
          <span>颜色</span>
        </span>
        <input
          type="color"
          value={source.color}
          onChange={(event) =>
            onChange({ ...source, color: event.target.value })
          }
        />
      </label>
      <SliderField
        id="wm-text-weight"
        label="字重"
        min={100}
        max={900}
        step={100}
        value={source.weight}
        onChange={(weight) => onChange({ ...source, weight })}
      />
      <label className="field">
        <span className="field-head">
          <span>描边方式</span>
        </span>
        <select
          value={source.outline}
          onChange={(event) =>
            onChange({ ...source, outline: event.target.value as Outline })
          }
        >
          {OUTLINE_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

type LogoFieldsProps = {
  source: Extract<Source, { kind: "logo" }>;
  onChange: (source: Source) => void;
  logoFileName: string | null;
  onLogoFileChange: (file: File | null) => void;
};

function LogoFields({
  source,
  onChange,
  logoFileName,
  onLogoFileChange,
}: LogoFieldsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  function handleClear() {
    // 清空 input 的 value——不然用户移除后立刻重选同一个文件，change 事件
    // 因「值没变」不会触发，看起来像点了清除没反应。
    if (fileInputRef.current) fileInputRef.current.value = "";
    onLogoFileChange(null);
  }

  return (
    <>
      <label className="field">
        <span className="field-head">
          <span>Logo 图片</span>
        </span>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(event) =>
            onLogoFileChange(event.target.files?.[0] ?? null)
          }
        />
      </label>
      {logoFileName && (
        <p className="field-hint">
          已选择：{logoFileName}
          <button type="button" className="text-button" onClick={handleClear}>
            清除
          </button>
        </p>
      )}
      <SliderField
        id="wm-logo-width"
        label="Logo 宽度"
        unit="%"
        min={1}
        max={100}
        value={source.widthPct}
        onChange={(widthPct) => onChange({ ...source, widthPct })}
      />
    </>
  );
}
