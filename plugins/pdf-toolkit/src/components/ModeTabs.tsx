import { useMessages } from "@repo/i18n";
import { shellMessages } from "../messages";
import { MODES, type Mode } from "../modes/mode";

export interface ModeTabsProps {
  mode: Mode;
  onSelect: (mode: Mode) => void;
}

export function ModeTabs({ mode, onSelect }: ModeTabsProps) {
  const m = useMessages(shellMessages);
  return (
    <nav className="pdf-tabs" aria-label={m.tabsAria}>
      {MODES.map((value) => (
        <button
          key={value}
          className={mode === value ? "active" : ""}
          type="button"
          onClick={() => onSelect(value)}
        >
          {m.modes[value]}
        </button>
      ))}
    </nav>
  );
}
