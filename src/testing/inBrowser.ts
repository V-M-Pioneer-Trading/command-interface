import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import bold from "../assets/fonts/Antonio-Bold.woff2?inline";
import regular from "../assets/fonts/Antonio-Regular.woff2?inline";
import canvasCss from "../components/map/SystemCanvas.css?raw";
import globalCss from "../styles/global.css?raw";
import themeCss from "../styles/theme.css?raw";

// jsdom does no layout: what depends on geometry is measured by a real browser, the Chrome or Edge of the machine
// (CI's Ubuntu image has one), headless, from the map's own markup and stylesheets.

const BROWSERS = [
  process.env.CHROME_BIN,
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
];

/**
 * Loads `body` with the map's styles and runs `script` in it once the fonts are in. The script fills `out`, which is
 * what comes back.
 */
export function inBrowser(body: string, script: string): unknown {
  const browser = BROWSERS.find((path) => path !== undefined && existsSync(path));
  if (browser === undefined) throw new Error("No Chrome or Edge found to measure the map in: set CHROME_BIN.");
  const face = (weight: number, url: string) => `@font-face { font-family: "Antonio"; font-weight: ${String(weight)}; src: url("${url}"); }`;
  const dir = mkdtempSync(`${tmpdir()}/map-browser-`);
  try {
    const page = `${dir}/map.html`;
    writeFileSync(
      page,
      `<!doctype html><meta charset="utf-8"><style>${face(400, regular)}${face(700, bold)}${themeCss}${globalCss}${canvasCss}</style>` +
        `<body>${body}<script>document.fonts.ready.then(() => { const out = {}; ${script}
document.body.setAttribute("data-measured", encodeURIComponent(JSON.stringify(out))); });</script></body>`,
    );
    const dom = execFileSync(
      browser,
      ["--headless", "--disable-gpu", "--no-sandbox", "--window-size=1200,900", `--user-data-dir=${dir}/profile`, "--virtual-time-budget=10000", "--dump-dom", pathToFileURL(page).href],
      { encoding: "utf8", timeout: 60_000, stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 },
    );
    const measured = /data-measured="([^"]+)"/.exec(dom)?.[1];
    if (measured === undefined) throw new Error("The browser measured nothing.");
    return JSON.parse(decodeURIComponent(measured)) as unknown;
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}
