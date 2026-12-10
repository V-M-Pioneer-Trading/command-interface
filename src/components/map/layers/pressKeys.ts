/** Enter and Space press a focused node like a click does. */
export function pressKeys(action: () => void) {
  return (e: { key: string; preventDefault: () => void; stopPropagation: () => void }) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    action();
  };
}

/** What makes a map node a button: Tab reaches it, a click or Enter/Space presses it, `pressed` marks the picked one. */
export function pressAttributes(press: () => void, label: string, pressed: boolean) {
  return {
    role: "button",
    tabIndex: 0,
    "aria-label": label,
    "aria-pressed": pressed,
    onClick: (e: { stopPropagation: () => void }) => {
      e.stopPropagation();
      press();
    },
    onKeyDown: pressKeys(press),
  };
}
