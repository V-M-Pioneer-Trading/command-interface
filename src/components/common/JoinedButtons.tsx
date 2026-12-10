import type { Accent } from "./accent";
import "./JoinedButtons.css";

/**
 * A group of related choices: blocks side by side, exactly one chosen (bright).
 * A click on the chosen block does nothing. A `value` outside `options` means nothing is chosen.
 * Disabled keeps the chosen block distinct, so the current setting stays readable; give the reason in `title`.
 */
export function JoinedButtons<T extends string>({
  label,
  options,
  value,
  onChange,
  accent = "tan",
  disabled = false,
  title,
}: {
  label: string;
  options: readonly T[];
  value: T | undefined;
  onChange: (next: T) => void;
  accent?: Extract<Accent, "tan" | "blue" | "lavender">;
  disabled?: boolean;
  title?: string | undefined;
}) {
  return (
    <div role="group" aria-label={label} title={title} className={`lcars-joined lcars-joined--${accent}`}>
      {options.map((option) => {
        const chosen = option === value;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={chosen}
            disabled={disabled}
            className="lcars-joined__block"
            onClick={() => {
              if (!chosen) onChange(option);
            }}
          >
            {option}
          </button>
        );
      })}
    </div>
  );
}
