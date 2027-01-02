import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface Option {
  key: string;
  label: string;
  detail?: string;
}

/** A text field that offers matching names. Arrow keys move through them and Enter picks one. */
export function SuggestBox<T extends Option>({ label, placeholder, find, onPick, className, inputClass, disabled, autoFocus = true }: {
  label: string;
  placeholder: string;
  /** Called with an empty text, too, for names to begin with. */
  find: (typed: string) => T[];
  onPick: (option: T) => void;
  className?: string;
  inputClass?: string;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const id = useId();
  const [typed, setTyped] = useState("");
  const [active, setActive] = useState(0);
  const found = disabled ? [] : find(typed);
  const at = Math.min(active, found.length - 1);

  const pick = (option: T | undefined) => {
    if (!option) return;
    setTyped("");
    setActive(0);
    onPick(option);
  };

  return (
    <div className={cn("space-y-1.5", className)}>
      <Input
        autoFocus={autoFocus}
        role="combobox"
        aria-label={label}
        aria-expanded={found.length > 0}
        aria-controls={id}
        aria-autocomplete="list"
        aria-activedescendant={found.length > 0 ? `${id}-${at}` : undefined}
        autoComplete="off"
        disabled={disabled}
        placeholder={placeholder}
        value={typed}
        className={inputClass}
        onChange={(e) => {
          setTyped(e.target.value);
          setActive(0);
        }}
        onKeyDown={(e) => {
          // Enter also ends a word in Japanese and Chinese keyboards
          if (e.nativeEvent.isComposing) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (found.length > 0) setActive((at + (e.key === "ArrowDown" ? 1 : found.length - 1)) % found.length);
          } else if (e.key === "Enter") {
            e.preventDefault();
            pick(found[at]);
          } else if (e.key === "Escape" && e.defaultPrevented) {
            // The dialog around it stays open for this
            setTyped("");
          }
        }}
      />
      <ul id={id} role="listbox" aria-label={label} className="space-y-0.5">
        {found.map((option, i) => (
          <li
            key={option.key}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === at}
            onPointerEnter={() => setActive(i)}
            // Keeps the focus in the text field
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => pick(option)}
            className="fy-option flex cursor-pointer items-baseline gap-2 rounded-lg px-3 py-2 text-sm"
          >
            <span className="min-w-0 truncate font-medium">{option.label}</span>
            {option.detail && <span className="min-w-0 shrink truncate text-xs opacity-75">{option.detail}</span>}
          </li>
        ))}
      </ul>
      {typed.trim() && found.length === 0 && !disabled && <p role="status" className="px-3 py-1 text-xs opacity-75">Nothing in your library matches.</p>}
    </div>
  );
}
