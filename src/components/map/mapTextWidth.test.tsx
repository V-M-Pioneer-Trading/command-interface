import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Ship } from "../../api/agentService";
import type { Waypoint } from "../../api/navigationService";
import bold from "../../assets/fonts/Antonio-Bold.woff2?inline";
import regular from "../../assets/fonts/Antonio-Regular.woff2?inline";
import globalCss from "../../styles/global.css?raw";
import themeCss from "../../styles/theme.css?raw";
import { installMapSize, uninstallMapSize } from "../../testing/mapSize";
import { SystemCanvas } from "./SystemCanvas";
import canvasCss from "./SystemCanvas.css?raw";

// meta#583: a name on the map is as wide on screen at 32x as at 1x. jsdom does no layout, so the map's own markup and
// stylesheets are measured by a real browser: the Chrome or Edge of the machine (CI's Ubuntu image has one), headless.

const BROWSERS = [
  process.env.CHROME_BIN,
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
];

const waypoint = (symbol: string, x: number, isUnderConstruction = false) =>
  ({ symbol, type: "PLANET", x, y: 0, orbitals: [], traits: [], isUnderConstruction }) as unknown as Waypoint;
const WAYPOINTS = [waypoint("X1-DV-A1", -40, true), waypoint("X1-DV-B7", 40)];
const ship = (symbol: string, at: string) =>
  ({
    symbol,
    registration: { role: "COMMAND" },
    nav: { systemSymbol: "X1-DV", waypointSymbol: at, status: "DOCKED" },
    frame: { symbol: "FRAME_FRIGATE" },
  }) as unknown as Ship;
const SHIPS = [ship("RADOMSKY-1", "X1-DV-A1"), ship("RADOMSKY-2", "X1-DV-B7")];

/** The map as React draws it at the fit and at full zoom. */
function mapAtBothEnds(): { at1: string; at32: string } {
  const { container } = render(
    <SystemCanvas
      waypoints={WAYPOINTS}
      ships={SHIPS}
      marks={{ ship: "RADOMSKY-1", waypoint: "X1-DV-A1", destination: "X1-DV-B7" }}
      construction={new Map([["X1-DV-A1", "Under construction · 40 %"]])}
      onPick={() => undefined}
    />,
  );
  const map = () => container.querySelector(".lcars-system-map__svg")?.outerHTML ?? "";
  const at1 = map();
  const zoomIn = screen.getByRole("button", { name: "Zoom in" });
  while (!zoomIn.hasAttribute("disabled")) fireEvent.click(zoomIn);
  expect(screen.getByText("32.0x")).toBeTruthy();
  return { at1, at32: map() };
}

interface Measured {
  /** Each text's width on screen, px, by its words. */
  texts: Record<string, number>;
  /** Each ship pill's width minus its name's, px: negative when the name runs out of it. */
  spare: Record<string, number>;
  /** Where each ship's pill is from its sprite: clear of it to a side, clear of it below, or over it. */
  places: Record<string, "beside" | "under" | "over">;
}

/** Runs in the browser. */
const MEASURE = `
document.fonts.ready.then(() => {
  const out = {};
  for (const id of ["at1", "at32"]) {
    const texts = {}, spare = {}, places = {};
    for (const text of document.querySelectorAll("#" + id + " text")) texts[text.textContent] = text.getBoundingClientRect().width;
    for (const chip of document.querySelectorAll("#" + id + " .lcars-map__ship-chip")) {
      const text = chip.querySelector("text");
      const pill = chip.querySelector("rect").getBoundingClientRect();
      spare[text.textContent] = pill.width - text.getBoundingClientRect().width;
      const art = chip.parentElement.querySelector("use").getBoundingClientRect();
      places[text.textContent] = pill.right <= art.left || pill.left >= art.right ? "beside" : pill.top >= art.bottom ? "under" : "over";
    }
    out[id] = { texts, spare, places };
  }
  document.body.setAttribute("data-measured", encodeURIComponent(JSON.stringify(out)));
});`;

function measureInBrowser({ at1, at32 }: { at1: string; at32: string }): { at1: Measured; at32: Measured } {
  const browser = BROWSERS.find((path) => path !== undefined && existsSync(path));
  if (browser === undefined) throw new Error("No Chrome or Edge found to measure the map in: set CHROME_BIN.");
  const face = (weight: number, url: string) => `@font-face { font-family: "Antonio"; font-weight: ${String(weight)}; src: url("${url}"); }`;
  const dir = mkdtempSync(`${tmpdir()}/map-text-`);
  try {
    const page = `${dir}/map.html`;
    writeFileSync(
      page,
      `<!doctype html><meta charset="utf-8"><style>${face(400, regular)}${face(700, bold)}${themeCss}${globalCss}${canvasCss}</style>` +
        `<body><div id="at1">${at1}</div><div id="at32">${at32}</div><script>${MEASURE}</script></body>`,
    );
    const dom = execFileSync(
      browser,
      ["--headless", "--disable-gpu", "--no-sandbox", `--user-data-dir=${dir}/profile`, "--virtual-time-budget=10000", "--dump-dom", pathToFileURL(page).href],
      { encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "ignore"] },
    );
    const measured = /data-measured="([^"]+)"/.exec(dom)?.[1];
    if (measured === undefined) throw new Error("The browser measured nothing.");
    return JSON.parse(decodeURIComponent(measured)) as { at1: Measured; at32: Measured };
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

beforeEach(() => { installMapSize(); });
afterEach(() => {
  cleanup();
  uninstallMapSize();
});

describe("text on the system map, in a real browser", () => {
  it("is as wide on screen at 32x as at 1x, and a ship's name stays inside its pill", { timeout: 90_000 }, () => {
    const map = mapAtBothEnds();
    uninstallMapSize();
    const { at1, at32 } = measureInBrowser(map);

    // Ship pills (the picked one among them), waypoint names and the construction line.
    const names = ["RADOMSKY-1", "RADOMSKY-2", "A1", "B7", "Under construction40 %"];
    expect(Object.keys(at1.texts)).toEqual(expect.arrayContaining(names));
    for (const [name, width] of Object.entries(at1.texts)) {
      expect.soft(width, name).toBeGreaterThan(0);
      expect.soft(Math.abs((at32.texts[name] ?? 0) - width), `${name}: ${String(width)} px at 1x, ${String(at32.texts[name])} px at 32x`).toBeLessThanOrEqual(1);
    }
    for (const measured of [at1, at32]) {
      for (const [name, spare] of Object.entries(measured.spare)) expect.soft(spare, name).toBeGreaterThan(0);
    }
    // meta#579: pills beside their ship and, where that side leaves the canvas, under it were both measured, none over.
    const places = [at1, at32].flatMap((measured) => Object.values(measured.places));
    expect(new Set(places)).toEqual(new Set(["beside", "under"]));
  });
});
