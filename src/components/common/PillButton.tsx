import type { ReactNode } from "react";
import type { Accent } from "./accent";
import "./PillButton.css";

export function PillButton({
  accent = "orange",
  disabled = false,
  title,
  ariaLabel,
  expanded,
  onClick,
  type = "button",
  children,
}: {
  accent?: Accent;
  disabled?: boolean;
  title?: string | undefined;
  /** For a button whose text is a symbol: the name a screen reader says. */
  ariaLabel?: string;
  /** For a button that opens or folds something: sets `aria-expanded`. */
  expanded?: boolean | undefined;
  onClick?: () => void;
  type?: "button" | "submit";
  children: ReactNode;
}) {
  return (
    <button
      type={type}
      className={`lcars-pill-button lcars-accent-${accent}`}
      disabled={disabled}
      title={title}
      aria-label={ariaLabel}
      aria-expanded={expanded}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
