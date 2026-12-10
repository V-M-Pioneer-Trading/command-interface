/** Every accent colour; each has a `lcars-accent-*` class (Panel.css, PillButton.css) over a `--lcars-*` token in theme.css. */
export const ACCENTS = ["orange", "blue", "tan", "violet", "lavender", "green", "yellow", "red"] as const;

export type Accent = (typeof ACCENTS)[number];
