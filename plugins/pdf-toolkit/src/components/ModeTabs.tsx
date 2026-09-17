import { MODES, MODE_LABELS, type Mode } from "../modes/mode";

export interface ModeTabsProps {
  mode: Mode;
  onSelect: (mode: Mode) => void;
}

export function ModeTabs({ mode, onSelect }: ModeTabsProps) {
  return (
    <nav className="pdf-tabs" aria-label="处理模式">
      {MODES.map((value) => (
        <button
          key={value}
          className={mode === value ? "active" : ""}
          type="button"
          onClick={() => onSelect(value)}
        >
          {MODE_LABELS[value]}
        </button>
      ))}
    </nav>
  );
}
