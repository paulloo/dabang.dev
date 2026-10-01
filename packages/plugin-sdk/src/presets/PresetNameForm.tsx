// packages/plugin-sdk/src/presets/PresetNameForm.tsx
import { useState } from "react";

export function PresetNameForm(props: {
  initial: string;
  placeholder: string;
  confirmLabel: string;
  cancelLabel: string;
  onSubmit(name: string): void;
  onCancel(): void;
}) {
  const [value, setValue] = useState(props.initial);
  return (
    <form
      className="preset-name-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (value.trim()) props.onSubmit(value.trim());
      }}
    >
      <input
        type="text"
        maxLength={80}
        autoFocus
        value={value}
        placeholder={props.placeholder}
        aria-label={props.placeholder}
        onChange={(event) => setValue(event.target.value)}
      />
      <button type="submit" disabled={!value.trim()}>
        {props.confirmLabel}
      </button>
      <button type="button" onClick={props.onCancel}>
        {props.cancelLabel}
      </button>
    </form>
  );
}
