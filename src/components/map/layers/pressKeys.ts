/** Enter and Space press a focused node like a click does. */
export function pressKeys(action: () => void) {
  return (e: { key: string; preventDefault: () => void; stopPropagation: () => void }) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    action();
  };
}

type ButtonState = { "aria-pressed": boolean } | { "aria-expanded": boolean };

function buttonAttributes(press: () => void, label: string, state: ButtonState) {
  return {
    role: "button",
    tabIndex: 0,
    "aria-label": label,
    ...state,
    onClick: (e: { stopPropagation: () => void }) => {
      e.stopPropagation();
      press();
    },
    onKeyDown: pressKeys(press),
  };
}

/** What makes a map node a button: Tab reaches it, a click or Enter/Space presses it, `pressed` marks the picked one. */
export function pressAttributes(press: () => void, label: string, pressed: boolean) {
  return buttonAttributes(press, label, { "aria-pressed": pressed });
}

/** The same for a node that opens something (the crowd list): `expanded` says whether it is open. */
export function disclosureAttributes(press: () => void, label: string, expanded: boolean) {
  return buttonAttributes(press, label, { "aria-expanded": expanded });
}
