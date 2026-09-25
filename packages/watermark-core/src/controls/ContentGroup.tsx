/**
 * @file 「水印内容」分组——文字 / Logo 二选一，各自的参数字段。
 */

import { useRef } from "react";
import { useMessages } from "@repo/i18n";
import { SegmentedControl, SliderField } from "./fields";
import { watermarkMessages } from "../messages";
import type { Outline, Source } from "../lib/watermark-settings";

type SourceKind = Source["kind"];

const KINDS: readonly SourceKind[] = ["text", "logo"];
const OUTLINES: readonly Outline[] = ["none", "stroke", "shadow"];

// 切换类型时的起点值。两种 Source 没有可共享的字段，索性各自用一套顺眼的
// 默认值，而不是试图从旧值里挑几个字段搬过去。
// `text` 由调用处按当前语言填入。
const DEFAULT_TEXT_SOURCE: Omit<Extract<Source, { kind: "text" }>, "text"> = {
  kind: "text",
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
  const { content: m, defaultText } = useMessages(watermarkMessages);
  const kindOptions = KINDS.map((value) => ({ value, label: m.kinds[value] }));

  function switchKind(kind: SourceKind) {
    if (kind === source.kind) return;
    onChange(
      kind === "text"
        ? { ...DEFAULT_TEXT_SOURCE, text: defaultText }
        : DEFAULT_LOGO_SOURCE,
    );
  }

  return (
    <fieldset className="control-group">
      <legend>{m.legend}</legend>
      <SegmentedControl
        ariaLabel={m.kindAria}
        options={kindOptions}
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
  const m = useMessages(watermarkMessages).content;
  return (
    <>
      <label className="field">
        <span className="field-head">
          <span>{m.text}</span>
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
        label={m.size}
        unit="%"
        min={0.5}
        max={40}
        step={0.5}
        value={source.sizePct}
        onChange={(sizePct) => onChange({ ...source, sizePct })}
      />
      <label className="field field-inline">
        <span className="field-head">
          <span>{m.color}</span>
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
        label={m.weight}
        min={100}
        max={900}
        step={100}
        value={source.weight}
        onChange={(weight) => onChange({ ...source, weight })}
      />
      <label className="field">
        <span className="field-head">
          <span>{m.outline}</span>
        </span>
        <select
          value={source.outline}
          onChange={(event) =>
            onChange({ ...source, outline: event.target.value as Outline })
          }
        >
          {OUTLINES.map((outline) => (
            <option key={outline} value={outline}>
              {m.outlines[outline]}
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
  const m = useMessages(watermarkMessages).content;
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
          <span>{m.logo}</span>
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
          {m.logoSelected(logoFileName)}
          <button type="button" className="text-button" onClick={handleClear}>
            {m.clear}
          </button>
        </p>
      )}
      <SliderField
        id="wm-logo-width"
        label={m.logoWidth}
        unit="%"
        min={1}
        max={100}
        value={source.widthPct}
        onChange={(widthPct) => onChange({ ...source, widthPct })}
      />
    </>
  );
}
