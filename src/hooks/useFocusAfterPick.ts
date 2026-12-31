import { useRef } from "react";

/**
 * A pick by a named good replaces or changes the card that held the pressed button, which drops keyboard focus to the
 * body. `picked` marks the press; `heading` takes the focus once the new card's heading is there (`tabIndex={-1}`).
 */
export function useFocusAfterPick() {
  const wanted = useRef(false);
  return {
    picked: () => {
      wanted.current = true;
    },
    heading: (element: HTMLElement | null) => {
      if (element === null || !wanted.current) return;
      wanted.current = false;
      element.focus();
    },
  };
}
