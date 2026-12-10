/** Enter and Space press a focused node like a click does. */
export function pressKeys(action: () => void) {
  return (e: { key: string; preventDefault: () => void; stopPropagation: () => void }) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    e.stopPropagation();
    action();
  };
}
