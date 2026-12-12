/**
 * Whether the right panel is folded away. The choice holds while the page is open, so it outlives the section (Overview
 * → Fleet → Overview shows it as it was) and is kept in a module value, never in storage: a reload shows the panel.
 * The tab and the pick are not kept here: they live in the mounted section.
 */
let hidden = false;

export const readPanelHidden = (): boolean => hidden;

export function writePanelHidden(next: boolean): void {
  hidden = next;
}

/** For tests: the page "reloads". */
export function resetPanelHidden(): void {
  hidden = false;
}
