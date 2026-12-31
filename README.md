# Command Interface

The bridge display for the V&M SpaceTraders mining POC: a React/Vite single-page
app, styled after LCARS, that shows one star system as a live map and lets an
operator fly the fleet by hand or watch the autopilot fly it for them.

It has no server of its own. It is a browser client for its sibling backends,
deployed as static files to S3 behind CloudFront.

**The part that actually matters is the map**, and the reason it is unusual is
that SpaceTraders gives a moon *the exact same x/y as the planet it orbits*. No
amount of geometric zoom separates two bodies at identical coordinates, so the
map does not magnify — it *fans* co-located bodies onto a ring and then grows
spacing faster than it grows icons. [Everything about how that works is below.](#system-map)

The second thing worth knowing before reading the code: **there is no login
wall, and a visitor can look but not touch**. The dashboard renders for anyone,
and every screen reads from the stored copy with no credentials. Every control
that changes something is drawn *disabled and visible*, with the reason "Log in
to do this", so what exists and what is withheld is never ambiguous.

## Architecture

```mermaid
flowchart LR
    cf["CloudFront + S3<br/>serves the bundle"] --> app
    clerk["Clerk<br/>hosted Google OAuth"] <--> app

    subgraph browser["Operator's browser"]
        app["command-interface<br/>React SPA"]
    end

    subgraph backends["Sibling services — see the meta repo"]
        agent["agent-service :8080<br/>agent · ships · contracts · trade"]
        nav["navigation-service :8081<br/>waypoints · shipyard"]
        market["market-service :3006<br/>markets and prices"]
        fleet["fleet-service :3001<br/>ship actions"]
        auto["automation-service :3003<br/>autopilot · knobs"]
    end

    app --> agent & nav & market & fleet & auto
    agent & nav & fleet & auto --> gw["st-gateway :3002<br/>rate limit + priority queue"]
    gw --> st["SpaceTraders API"]
    app -. "health probe only" .-> gw
    app -. "health probe only" .-> auth["auth-service :8082<br/>token verification"]
    app -. "health probe, local only" .-> ai["ai-service :3004"]
```

The app stores nothing at all. The Clerk SDK holds the session; everything else
on screen is polled and thrown away.

| Service | What this app asks it for | Reachable without credentials? |
| --- | --- | --- |
| **agent-service** `:8080` | Agent stats, ship list, contracts (the stored copy, `/copy/...`), cargo purchase/sale, ship purchase, earnings from the money ledger (fleet, ships, routes, contracts) | Reads yes (a visitor reads the stored copy; before its first reconcile the answer is "Not stored yet"), writes need a Clerk session |
| **navigation-service** `:8081` | System waypoints and shipyard data | Yes — serves its SQLite cache; a session upgrades it to a live fetch-on-miss |
| **market-service** `:3006` | A waypoint's market, a system's stored markets, opportunities and price history | Yes — stored data; a session upgrades a waypoint's market to a live read when the stored one is over 60 s old |
| **fleet-service** `:3001` | Orbit, dock, navigate, survey, extract, refuel, transfer, jettison, negotiate contract, siphon, refine, scan (systems, waypoints, ships), chart, repair, scrap (and the repair and scrap price reads), flight mode, contract delivery | Writes only (the app reads a ship's cooldown and cargo from the ship itself) — need `fleet:control` |
| **automation-service** `:3003` | Autopilot arm/pause/abort, per-ship task state, planner knobs, anomaly digest, contract decisions, Evaluate, Assign (one confirmed cycle) and the hand accept of a passed-over contract | Reads yes (the contract decisions and Evaluate too, since meta#199), autopilot writes need `fleet:control`, knob writes need `planner:advise` |
| **auth-service** `:8082` | Nothing directly — health probe only. Every authenticated request to the services above is verified through it | Health probe is public |
| **st-gateway** `:3002` | Nothing directly — health probe only. It is the rate-limited chokepoint the four services above share | Health probe is public |
| **ai-service** `:3004` | Nothing yet — health probe only, and only in local development | See [known limitations](#known-limitations) |

## Auth model

One credential, and it is not a login wall.

| | Clerk session |
| --- | --- |
| Answers | *Who are you, and may you act?* |
| Travels as | `Authorization: Bearer …` |
| Obtained by | Google sign-in, from the "Log in" block in the band |
| Held in | Clerk's SDK, refreshed automatically |
| Grants | `fleet:control` → every write except knob edits; `planner:advise` → knob edits |

The SpaceTraders game token used to travel beside it on `X-SpaceTraders-Token`,
pasted by the operator and kept in `sessionStorage`. It is gone: st-gateway
holds the only copy and injects it on every upstream call (auth-design decision
5), so nothing the browser holds could drive the fleet even if it leaked.

There is no `X-Priority` header either. st-gateway derives the queue from the
session the backends forward to it — a human operator reaches the interactive
lane, the autopilot's machine identity queues behind (decision 2) — so a
browser can no longer promote itself by declaring a header.


```mermaid
flowchart TD
    start["A panel wants data"] --> pub{"Which read?"}
    pub -- "stored copy, automation reads" --> send["Send it with no header"]
    pub -- "navigation-service and market reads" --> nav["Send it — with the<br/>session if there is one"]
    nav --> send
    send --> resp{"Response"}
    resp -- "2xx" --> render["Render it"]
    resp -- "404 on an optional route" --> off["'Not configured on this deployment'"]
    resp -- "4xx / 5xx / offline" --> err["Show the error.<br/>Never an empty box."]
```

Scopes are read by decoding the Clerk JWT in the browser. That is **optimistic
and unverified** — it decides whether a button renders enabled, nothing more.
Every gated route verifies the signature and the scope server-side, so editing
this bundle to re-enable a control earns a 403, not an armed autopilot.

## Running locally

```
npm install
npm run dev      # http://localhost:3000
npm test         # vitest, 115 tests
npm run build    # static bundle into dist/
```

Port 3000 is pinned in `vite.config.js` because it is the backends' default CORS
origin. Copy `.env.example` to `.env.local` to point at non-default URLs.

| Variable | Default | Notes |
| --- | --- | --- |
| `VITE_CLERK_PUBLISHABLE_KEY` | *none* | **Required.** Public by design — it names the instance and authorizes nothing. Without it the app renders a setup message instead of the dashboard. The backends' committed dev keypair does not cover the browser: minting a session needs a real Clerk development instance. |
| `VITE_AGENT_SERVICE_URL` | `http://localhost:8080/api/agent/v1` | |
| `VITE_NAVIGATION_SERVICE_URL` | `http://localhost:8081/api/navigation/v1` | |
| `VITE_MARKET_SERVICE_URL` | `http://localhost:3006/api/market/v1` | Markets, prices and the health probe |
| `VITE_FLEET_SERVICE_URL` | `http://localhost:3001/api/fleet/v1` | |
| `VITE_AUTOMATION_SERVICE_URL` | `http://localhost:3003/api/automation/v1` | |
| `VITE_AUTH_SERVICE_URL` | `http://localhost:8082` | Health probe only |
| `VITE_ST_GATEWAY_URL` | `http://localhost:3002` | Health probe only |
| `VITE_AI_SERVICE_URL` | `http://localhost:3004` | Health probe only, and only locally |

`/dev-map.html` renders the map alone with a generated system and ships — no
token, no Clerk instance, no backends, no requests. Its generated system mirrors a real one's density
(83 waypoints, 58 of them asteroids, ships parked on planets, one ship in
transit), because that density is what surfaces the layout and hit-testing bugs
a four-waypoint mock never will. Vite only bundles `index.html`, so it never
ships.

The spec copies in `openapi/` are checked against meta main by `spec-drift.yml` (`npm run openapi:drift` runs the same check locally) and refreshed by a daily `openapi-refresh.yml` that opens one PR and merges it once its checks are green; see `CLAUDE.md`.

Deploys are `.github/workflows/deploy.yml`: every push to `main` builds and syncs
`dist/` to S3, then invalidates CloudFront. Backend URLs are baked in at build
time as workflow env, which is why a new one has to be added there as well as to
`.env.example`.

## What is on screen

A band runs across the top (services button, autopilot button, operator block) with the agent's stats under it and a menu of sections down the left. The start screen, Overview (`#/overview`), is the one map: a strip (the system and its counts, credits per hour (net, from agent-service's money ledger) with the average of the covered hours, open problems, and the button that hides the right panel), the map of the system with the most of your ships among the systems the app knows (`#/system/<symbol>` opens the same screen on that system; "‹ Back to galaxy", the Zoom out button and one zoom-out past the fit lead to the galaxy, a map of every known system with your ships by it, and a click on a charted system opens it; a system not charted yet is dim and cannot be opened), and a right panel with four tabs, Activity (the ships worth a look), Problems (one card per open problem), Ships and Waypoints (on the galaxy: Activity, Problems and Systems). A click on the map or on a row picks a ship or a waypoint in place (the right panel shows it, a ship gets a course and "Fly there"); nothing on the map leads to another page. The Fleet and Ship sections hold the ship list and one ship.
The Autopilot section (`#/autopilot/status`, `knobs`, `model`, `log`) holds what the Observability and Knobs overlay panels used to, and the Contracts section (`#/contracts`) what the Contracts overlay panel did. The band itself holds the services button, the autopilot button and the operator block.

| Section | Reads | Writes | Gated on |
| --- | --- | --- | --- |
| **Contracts** | `GET /contracts`, `GET /planner/knobs` (public, What the autopilot accepts), `GET /autopilot/contracts` (what the autopilot decided; public), `GET /earnings/contracts` (agent-service: Spent and Difference; public) | Accept (an offer the autopilot has not looked at, once the decisions read answered), **Accept anyway** (one it passed over: `POST /autopilot/contracts/{id}/accept`, one game call per press), fulfill | `fleet:control` |

### Autopilot

Arming is allowed from any state — that is how you switch live↔shadow or resume
a paused autopilot. Only pause and abort care where you are.

```mermaid
stateDiagram-v2
    [*] --> unknown: before the first successful status poll
    unknown --> idle: first poll — or straight to whatever<br/>state the autopilot is already in
    idle --> armed: Arm
    armed --> paused: Pause
    paused --> armed: Arm
    armed --> aborted: Abort
    paused --> aborted: Abort
    aborted --> armed: Arm
```

The autopilot button in the band polls `GET /autopilot/status` every 5s; its colour
and label are the state (off, shadow, armed, paused, aborted). Its menu offers Arm…
while disarmed or aborted, Go live…, Pause and Abort while armed in shadow, Resume and
Abort while paused in shadow. Armed live it offers To shadow, Pause and Abort, paused live
Resume, To shadow and Abort: To shadow arms in Shadow on one press, with no dialog (the safe
direction). No new orders; a ship that is under way still arrives, and its task is kept for
the next Live unless you confirm a cycle for that ship (meta#484). Arm… and Go live… open a dialog
(Shadow or Live, with warnings read from the knobs, the planner model and the anomaly
digest) so arming live is never one click; Resume re-arms in the mode the status reports.
Signed out, the actions are disabled with "Log in to do this"; without `fleet:control`, with the scope's reason. `unknown` is the
pre-first-poll state only — once a status has arrived, a later failed poll keeps
showing the last one rather than reverting. A ship the autopilot
is not managing 404s on its per-ship route — that is a normal *not managed*
state, shown as a blank badge, not an error.

In armed Shadow, **Assign** (meta#485) runs one cycle of one ship: the Status tab's ship card
and the ship screen's task block show what the planner proposes, with the button; "Why this and
not something else?" lists the other options, each with "Assign instead". One press, no dialog.
The card says when the cycle runs and how it ended. Trading as a kind of work waits for meta#483.

### Knobs

Knobs are on the Knobs tab of the Autopilot section, grouped by class, ordered from "safe to tune" to "think first", because
the classes mean genuinely different things:

| Class | What it is | Who may change it |
| --- | --- | --- |
| **policy** | Your preferences. No measurable right answer. | Operator, and the AI supervisor |
| **alert** | What counts as something being wrong. | Operator only — the AI cannot widen its own alarms |
| **model** | What the planner believes about the universe, measured from the fleet's own history. Pinning one by hand changes what the planner believes rather than what is true. | Operator, carefully |

Bounds are checked client-side against the same inclusive `[min, max]` the server
enforces, so an out-of-range value shows an inline error instead of a round trip.
The list polls every 15s; a row with unsaved input keeps it even if the server
value changes underneath, while an untouched row adopts the new value silently.
Saving is last-write-wins. The three classes are a switch on the left (all three stay mounted, so a draft survives a switch); the policy knobs sit in groups (Balance of work, Thresholds, Safety, Timing) and a policy knob nobody grouped yet shows under Other; the knobs not at their default are listed on the right. Reads are public; a write needs `planner:advise`, and without it the inputs and Save are disabled with the reason in their `title`. **Replan now**, in the section's strip on every tab, needs `planner:advise` too: it asks the fleet scheduler to replan (`POST /planner/replan`), which the server does after its debounce; a 404 means the deployment has no fleet scheduler.

### Observability

Three tabs of the Autopilot section read automation-service's aggregate endpoints; Status takes its money from
agent-service's earnings. Status: a hand-rolled inline
SVG credits/hour chart (no charting library — same convention as the map), the open problems (one row per anomaly `dedupeKey`, with webhook-delivery state) and the plan by ship. Model: the planner's four beliefs, measured or assumed, and the credits per cycle by field. Log: the 200 newest autopilot events, filtered by type. Every value the chart shows on hover is also listed
as plain text beneath it; nothing is hover-only.

Anomaly detection is an *optional* backend feature. A 404
from it means the operator never enabled it — the tab says so, which is a
different sentence from "this failed" and from "there is nothing to show".

## System map

Rendered as SVG in the DOM — no rendering library. The scale is ~10–100 waypoints
and under 20 ships, and staying in the DOM keeps LCARS CSS variables, popovers
and hit-testing free. The map is split into pure modules under `src/map/` and
thin layer components that draw what those modules produce.

**Zoom separates, it doesn't magnify.** SpaceTraders gives orbitals — moons,
orbital stations, fuel stations that `orbits` a body — the *exact same* x/y as
their parent. Three things fix that:

- `buildSystemLayout` fans a body's orbitals onto a ring around it. Ring radius
  lives in base coordinates, so it scales linearly with zoom. The ring is drawn
  only while its family is hovered — hovering a parent or any of its orbitals
  fades in that one ring, so you get the "these belong together" cue exactly when
  you are asking the question.
- Ring rotation is **neighbour-aware**: each ring aims its widest gap at the
  nearest other body. Seeding each ring independently from `hash(parent)` looked
  fine on a small mock, but in a real 93-waypoint system every close pair was a
  collision between two *different* families — a moon of one planet landing on a
  station of the next. Same-ring spacing was never the problem.
- Icons grow **sub-linearly**, `size × scale^0.3`. At max zoom spacing is 32×
  wider while a planet is only ~2.8× bigger — a net ~11× separation gain. Labels,
  strokes and badges are counter-scaled to a fixed pixel size the same way.

| Constant | Value | Why |
| --- | --- | --- |
| `MIN_SCALE` | 1 | Fit-to-system; there is nothing to pan to, so pan pins at 0 |
| `MAX_SCALE` | 32 | A real 93-waypoint system compresses distinct bodies to ~1.7px apart at fit; 8× could not pull those past their own icon widths. At 32× that system has zero overlapping icon pairs |
| `ZOOM_STEP` | 1.3 | Fit → max is ~13 notches rather than ~19 |
| `ICON_ZOOM_EXPONENT` | 0.3 | The sub-linear growth above |
| `FIT_PADDING` | 44px | Room for orbit rings and labels at the system edge |
| `HIT_PAD_SCREEN` | 5px | Click-target margin past an icon's edge, capped per node by `clearance` |
| `SHIP_PARK_CLEARANCE` | 10 | Gap between a body's edge and the ships parked around it |

Everything positional resolves through the layout index **by symbol**.
`nav.route.origin/destination` carry raw API coordinates, which for a moon are
its *parent's* — a coordinate-based renderer draws ships flying to the wrong body
once orbitals are offset.

### Hit targets

Hit targets are geometric, not fixed. Each waypoint gets a circular target padded
5px beyond its icon, capped per node by `clearance` — the room it has before
reaching another body's *drawn edge*. An isolated gas giant takes the full
margin; an orbital station wedged against its planet takes none. Idle ships park
in a ring clear of the body they are at, sized to that body's radius, fanning out
evenly when several share it.

All of it exists because ships drawn dead-centre on a waypoint, plus flat
inflation of small icons, left a planet with three ships on it **16% clickable**.
Bodies now measure 100%. Note the budget is room to a neighbour's *edge*, not
half the distance to its centre: a planet's icon already reaches past the
midpoint to its own moons, so a midpoint rule puts moons back on top of it.

The one remaining case is a ship in transit passing over a body, which takes the
click because it is genuinely drawn on top.

### Pointer gestures

One trap cost a release: **do not `setPointerCapture` on the `<svg>` when the
press starts.** `click` fires at the nearest common ancestor of the pointerdown
and pointerup targets, and capture retargets pointerup to the capture element —
so every click on a waypoint was delivered to the `<svg>`, which read it as
"clicked empty space" and cleared the pick instead of making it.

Capture is taken lazily, at exactly the threshold that suppresses the click, so a
captured gesture is only ever one whose click was going to be discarded anyway.

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> Pressed: pointerdown, left button
    Pressed --> Nudging: moved > 4px — cursor becomes 'grabbing'
    Nudging --> Panning: moved > 10px — setPointerCapture here, not earlier
    Pressed --> Idle: pointerup — click passes through, the pick is made
    Nudging --> Idle: pointerup — still counts as a click
    Panning --> Released: pointerup / lostpointercapture
    Panning --> Released: pointermove with buttons === 0 (released off-map)
    Released --> Idle: clickcapture swallows the click, resets travel
```

`moved` lives in a ref, not in state: the click that ends a gesture is dispatched
before React has necessarily re-rendered, so a state read there would be stale.

### Sprites

Pixel art authored in code: character grids — procedurally generated for spheres,
rocks, rings and clouds, hand-drawn for ship silhouettes and badges — compiled
once at load into run-length-merged `<rect>`s inside an SVG `<symbol>`. Crisp at
any zoom, no binary assets, no build step.

All 14 `WaypointType`s are covered, with deterministic per-symbol variants so a
system does not read as copy-paste, plus corner badges for MARKETPLACE /
SHIPYARD / under-construction. Celestial bodies use naturalistic colours; the
LCARS palette stays on the chrome around them — labels, rings, transit paths,
selection, badges. Ships collapse 16 frames into 5 silhouette families sized by
mass, rotate to their heading, tint by nav status via `currentColor`, and carry a
role badge for the five roles this fleet flies. Hovering a badge names it: a 5×5
glyph can hint at a meaning but never state one.

### Controls

| Input | Does |
| --- | --- |
| Wheel | Zoom about the cursor |
| Drag | Pan |
| `+` / `=` / `−` / `_` | Zoom about the centre |
| Arrow keys | Pan by 48px |
| `0` | Fit to system |
| `+` / `−` / `⌂` buttons | Same, for trackpads and discoverability |
| Click a waypoint or ship | Picks it, the map stays where it is: the right panel shows it (on `#/overview` and on `#/system/<symbol>` alike; the hash does not change) |
| Pick a row in the right panel (Activity, Problems, Ships or Waypoints) | Picks it; when it lies off screen the map pans just far enough to show it, zoom unchanged |

In-transit ships interpolate between departure and arrival on a **single** shared
rAF clock that stops when nothing is moving.

## Testing

`npm test` runs vitest under jsdom: the pure map modules (layout, viewport math,
sprite compilation), each section's pure rules (which ship is worth a look, which
contract is running), the API response layer, the hooks, and every section and
small component that decides what a panel says when it has no data. The dev map
harness is the manual level above that — every hit-testing and overlap number quoted here was measured there.

One test measures the map's text in a real browser: it needs Chrome or Edge on the machine (`CHROME_BIN` names another
one). It downloads nothing; CI's Ubuntu image has Chrome.

## Known limitations

Things this implementation deliberately does not do, or does not do yet.

- **One system.** The map draws the agent's headquarters system and nothing else.
  `src/map/viewport.ts` is deliberately free of any system knowledge so a future
  sector map can reuse it, but no such map exists.
- **Visitors read the stored copy, nothing live.** Ships, contracts and agent stats
  come from agent-service's stored copy with no credentials; before its first
  reconcile, and for a navigation read nobody stored, a screen says "Not stored
  yet". Only an operator's session reaches the game (the "Reconcile with the game"
  button, every write): st-gateway injects the game token.
- **Surveys live in the browser only.** They are held per ship, in memory, and
  are gone on reload. Nothing prunes expired ones from the list; they render as
  `EXPIRED` with the Extract button disabled.
- **ai-service is not health-checked in production.** It has no CloudFront origin,
  so its URL falls back to `http://localhost:3004`, which an https page cannot
  fetch. Rather than show a permanently red dot about a service it cannot reach,
  the app drops any target it cannot probe from the current page.
- **ESLint, no formatter.** `npm run lint` uses the shared `@v-m-pioneer-trading/eslint-config` (React variant, type-aware, `--max-warnings 0`; meta#105), and CI runs it. There is no formatter: style beyond the lint rules is by convention and review.
- **The map re-renders wholesale while a ship is in transit**, at rAF rate. Fine
  at this scale — ~100 waypoints, <20 ships — and the clock stops entirely when
  nothing is moving, but it is not a budget that survives a much bigger system.
- **Knob edits are last-write-wins.** Two operators saving the same knob race,
  and the loser is not told.
- **Alerts are transient.** Errors surface as auto-dismissing banners with no
  history; a failure you miss is gone.

## Design source

`lcars-reference-files/` holds the original LCARS Ultra kit — three palettes, the
Antonio font, full HTML templates — this UI's look was distilled from. Kept for
reference when extending the design system, not part of the build.
