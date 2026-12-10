import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { ACCENTS } from "./accent";
import { Panel } from "./Panel";
import panelCss from "./Panel.css?raw";
import themeCss from "../../styles/theme.css?raw";

describe("Panel", () => {
  afterEach(cleanup);

  it.each(ACCENTS)("has a class for accent %s", (accent) => {
    expect(panelCss).toContain(`.lcars-accent-${accent}`);
    const { container } = render(<Panel accent={accent} title="T" />);
    expect(container.querySelector(`section.lcars-accent-${accent}`)).not.toBeNull();
  });

  it("puts the title in the top line and marks a titled panel", () => {
    const { container } = render(<Panel title="Fleet" />);
    expect(container.querySelector("h2")?.textContent).toBe("Fleet");
    expect(container.querySelector(".lcars-panel--titled")).not.toBeNull();
  });

  it("defines the spec tints as tokens", () => {
    for (const t of ["tan-dark", "blue-dark", "lavender-dark", "row-selected", "row", "panel-fill"]) {
      expect(themeCss).toContain(`--lcars-${t}:`);
    }
  });
});
