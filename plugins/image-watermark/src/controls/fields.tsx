/**
 * @file 控件面板四组共用的两个presentational 组件。
 *
 * 四组里反复出现两种交互——一条数值滑杆、一组互斥的分段按钮——把它们抽到这里
 * 是因为它们本身就是可独立复用的东西（九个滑杆、两组切换共用同一套行为），
 * 不是为了拆文件凑行数。
 */

export type SliderFieldProps = {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  hint?: string;
  disabled?: boolean;
  onChange: (value: number) => void;
};

function formatValue(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function SliderField({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  hint,
  disabled,
  onChange,
}: SliderFieldProps) {
  return (
    <label className="field" htmlFor={id}>
      <span className="field-head">
        <span>{label}</span>
        <b>
          {formatValue(value)}
          {unit ?? ""}
        </b>
      </span>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
      />
      {hint && <small>{hint}</small>}
    </label>
  );
}

export type SegmentedOption<TValue extends string> = {
  value: TValue;
  label: string;
};

export type SegmentedControlProps<TValue extends string> = {
  ariaLabel: string;
  options: readonly SegmentedOption<TValue>[];
  value: TValue;
  onChange: (value: TValue) => void;
};

export function SegmentedControl<TValue extends string>({
  ariaLabel,
  options,
  value,
  onChange,
}: SegmentedControlProps<TValue>) {
  return (
    <div className="segmented" role="group" aria-label={ariaLabel}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={option.value === value ? "is-active" : ""}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
