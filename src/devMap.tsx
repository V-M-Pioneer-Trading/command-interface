// Dev-only harness: renders SystemCanvas, the one map, with a generated system and ships, so the map can be worked on
// without a live SpaceTraders token or any backend (the canvas takes its data as props). Not part of the app build
// (Vite only bundles index.html); reachable at /dev-map.html in dev.
//
// The generated system deliberately mirrors the density of a real one
// (X1-DT69: 93 waypoints, 58 of them asteroids, 7 planets with co-located
// orbitals) because that density is what surfaces layout and hit-testing bugs
// a small mock never will.
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Ship } from "./api/agentService";
import type { Waypoint } from "./api/navigationService";
import { mulberry32 } from "./map/rand";
import { numberOf } from "./map/shipCrowds";
import { SystemCanvas, type CanvasPick } from "./components/map/SystemCanvas";
import "./styles/fonts.css";
import "./styles/theme.css";
import "./styles/global.css";

const trait = (symbol: string) => ({ symbol });

function buildSystem(): Waypoint[] {
  // Deterministic, so the harness renders the same system every reload.
  const rand = mulberry32(20260809);
  const wps: Waypoint[] = [];
  const push = (w: Waypoint) => {
    wps.push(w);
    return w.symbol;
  };

  // 7 planets, each with 0-4 co-located orbitals.
  const ORBITAL_TYPES = ["MOON", "MOON", "MOON", "ORBITAL_STATION", "FUEL_STATION"];
  for (let p = 0; p < 7; p += 1) {
    const angle = (p / 7) * Math.PI * 2 + rand() * 0.4;
    const dist = 90 + rand() * 260;
    const x = Math.round(Math.cos(angle) * dist);
    const y = Math.round(Math.sin(angle) * dist);
    const traits = [];
    if (p % 2 === 0) traits.push(trait("MARKETPLACE"));
    if (p === 1 || p === 4) traits.push(trait("SHIPYARD"));
    const parent = push({
      symbol: `X1-DV-P${String(p)}`,
      type: p === 3 ? "GAS_GIANT" : "PLANET",
      x,
      y,
      traits,
    });
    const kids = Math.floor(rand() * 5);
    for (let k = 0; k < kids; k += 1) {
      push({
        symbol: `X1-DV-P${String(p)}M${String(k)}`,
        type: ORBITAL_TYPES[Math.floor(rand() * ORBITAL_TYPES.length)] ?? "MOON", // never the fallback: rand() < 1
        x,
        y,
        orbits: parent,
        traits: rand() > 0.7 ? [trait("MARKETPLACE")] : [],
      });
    }
  }

  // A dense belt of 58 asteroids — the case that never got tested before.
  for (let i = 0; i < 58; i += 1) {
    const angle = rand() * Math.PI * 2;
    const dist = 300 + rand() * 140;
    push({
      symbol: `X1-DV-A${String(i)}`,
      type: i === 0 ? "ENGINEERED_ASTEROID" : i < 3 ? "ASTEROID_BASE" : "ASTEROID",
      x: Math.round(Math.cos(angle) * dist),
      y: Math.round(Math.sin(angle) * dist),
      traits: i < 3 ? [trait("MARKETPLACE")] : [],
    });
  }

  push({ symbol: "X1-DV-J1", type: "JUMP_GATE", x: -420, y: 380, traits: [] });
  push({ symbol: "X1-DV-N1", type: "NEBULA", x: 430, y: -350, traits: [] });
  push({ symbol: "X1-DV-D1", type: "DEBRIS_FIELD", x: -80, y: 460, traits: [] });
  push({
    symbol: "X1-DV-G1",
    type: "GRAVITY_WELL",
    x: 380,
    y: 300,
    traits: [],
    isUnderConstruction: true,
  });
  return wps;
}

const WAYPOINTS = buildSystem();

const ship = (symbol: string, frame: string, role: string, nav: Record<string, unknown>) => ({
  symbol,
  frame: { symbol: frame, name: frame.replace("FRAME_", "") },
  registration: { role },
  fuel: { current: 319, capacity: 400 },
  cargo: { units: 12, capacity: 40 },
  nav: { systemSymbol: "X1-DV", flightMode: "CRUISE", ...nav },
});

// Several ships parked on the *same* waypoints as bodies, which is the normal
// case in the real app and the thing most likely to steal a click.
const SHIPS = ([
  ship("VNM-1", "FRAME_FRIGATE", "COMMAND", { status: "DOCKED", waypointSymbol: "X1-DV-P0" }),
  ship("VNM-2", "FRAME_PROBE", "SATELLITE", { status: "IN_ORBIT", waypointSymbol: "X1-DV-P0" }),
  ship("VNM-3", "FRAME_MINER", "EXCAVATOR", { status: "IN_ORBIT", waypointSymbol: "X1-DV-P0" }),
  ship("VNM-4", "FRAME_DRONE", "SURVEYOR", { status: "IN_ORBIT", waypointSymbol: "X1-DV-A4" }),
  ship("VNM-5", "FRAME_HEAVY_FREIGHTER", "HAULER", {
    status: "IN_TRANSIT",
    waypointSymbol: "X1-DV-P2",
    route: {
      origin: { symbol: "X1-DV-P0" },
      destination: { symbol: "X1-DV-P2" },
      departureTime: new Date(Date.now() - 8_000).toISOString(),
      arrival: new Date(Date.now() + 92_000).toISOString(),
    },
  }),
] as unknown) as Ship[];

// Fleet scale (meta#222): 100 ships parked at one gas giant, in three kinds of work, the picture of "50 to 100 ships".
const KINDS = ["mining", "contract", "scout"];
const FRAMES = [["FRAME_MINER", "EXCAVATOR"], ["FRAME_LIGHT_FREIGHTER", "HAULER"], ["FRAME_PROBE", "SATELLITE"]] as const;
const CROWD = Array.from({ length: 100 }, (_, i) => {
  const [frame, role] = FRAMES[i % FRAMES.length] ?? FRAMES[0];
  return ship(`VNM-${String(i + 10)}`, frame, role, { status: i % 2 === 0 ? "IN_ORBIT" : "DOCKED", waypointSymbol: "X1-DV-P3" });
}) as unknown as Ship[];
const ALL_SHIPS = [...SHIPS, ...CROWD];
const kindOf = (symbol: string) => KINDS[Number(numberOf(symbol)) % KINDS.length] ?? "mining";

/** A pick rings what was clicked, as on the System section: the harness is for layout and hit-test density. */
export function DevMap() {
  const [pick, setPick] = useState<CanvasPick | null>(null);
  return (
    <div style={{ height: "100vh", padding: "1rem", background: "var(--lcars-bg)" }}>
      <SystemCanvas
        waypoints={WAYPOINTS}
        starType="ORANGE_STAR"
        ships={ALL_SHIPS}
        kindOf={kindOf}
        marks={{
          ship: pick?.kind === "ship" ? pick.symbol : null,
          waypoint: pick?.kind === "waypoint" ? pick.symbol : null,
          destination: null,
        }}
        onPick={setPick}
      />
    </div>
  );
}

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("dev-map.html has no #root element");

createRoot(rootElement).render(
  <StrictMode>
    <DevMap />
  </StrictMode>,
);
