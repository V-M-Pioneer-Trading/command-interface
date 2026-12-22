import type { ReactNode } from "react";
import type { Accent } from "./accent";
import "./JoinedButtons.css";

/**
 * A group of related choices: blocks side by side, exactly one chosen (bright).
 * A click on the chosen block does nothing, unless `reclickable`: then it calls `onChange` too, for a caller whose
 * shown choice can differ from its stored one and whose `onChange` is safe to repeat (never one that sends a request).
 * A `value` outside `options` means nothing is chosen.
 * Disabled keeps the chosen block distinct, so the current setting stays readable; give the reason in `title`.
 * `loose` is for a group that can be longer than one row: separate small blocks that wrap freely, with no shared outline.
 */
export function JoinedButtons<T extends string>({
  label,
  options,
  value,
  onChange,
  accent = "tan",
  disabled = false,
  title,
  labelOf,
  reclickable = false,
  loose = false,
  disabledOf,
}: {
  label: string;
  options: readonly T[];
  value: T | undefined;
  onChange: (next: T) => void;
  /** What a block shows instead of its option (a count, a colour dot). The option stays the value and the key. */
  labelOf?: (option: T) => ReactNode;
  accent?: Extract<Accent, "tan" | "blue" | "lavender">;
  disabled?: boolean;
  title?: string | undefined;
  reclickable?: boolean;
  loose?: boolean;
  /** A reason one block cannot be chosen (its `title`), or undefined: that block is disabled while the others are not. */
  disabledOf?: (option: T) => string | undefined;
}) {
  return (
    <div role="group" aria-label={label} title={title} className={`lcars-joined lcars-joined--${accent}${loose ? " lcars-joined--loose" : ""}`}>
      {options.map((option) => {
        const chosen = option === value;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={chosen}
            disabled={disabled || disabledOf?.(option) !== undefined}
            title={disabledOf?.(option)}
            className="lcars-joined__block"
            onClick={() => {
              if (!chosen || reclickable) onChange(option);
            }}
          >
            {labelOf ? labelOf(option) : option}
          </button>
        );
      })}
    </div>
  );
}

/**
 * A group of related toggles: the same blocks and outline as `JoinedButtons`, but each block is its own on/off
 * switch, so any number can be pressed (`JoinedButtons` keeps exactly one chosen). A pressed block is bright.
 */
export function JoinedToggles<K extends string>({
  label,
  items,
  onToggle,
  accent = "tan",
}: {
  label: string;
  items: readonly { key: K; label: string; pressed: boolean }[];
  onToggle: (key: K) => void;
  accent?: Extract<Accent, "tan" | "blue" | "lavender">;
}) {
  return (
    <div role="group" aria-label={label} className={`lcars-joined lcars-joined--${accent}`}>
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          aria-pressed={item.pressed}
          className="lcars-joined__block"
          onClick={() => { onToggle(item.key); }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
