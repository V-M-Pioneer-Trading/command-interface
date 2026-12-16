# CLAUDE.md — working notes for contributors and coding agents

Read `README.md` first for what this app is and why the map works the way it
does. This file is the operational contract: what may import what, what must
stay true, and what breaks if you change it.

## Commands

| Command | Does |
| --- | --- |
| `npm install` | Deps. No postinstall, no native builds. Generated code is committed, not built on install. |
| `npm run dev` | Vite dev server on port 3000 — **pinned**, `strictPort: true`, because it is the backends' default CORS origin. `/dev-map.html` is served alongside `/`. |
| `npm test` | vitest, single run, jsdom. `pretest` runs `openapi:check` first, so a stale or hand-edited `src/generated/` fails here and in CI. |
| `npm run openapi:refresh -- <meta-sha> [service]` | Copies `openapi/<service>.json` from meta at that exact commit, writes `openapi/meta-commit.txt`, regenerates `src/generated/`. Refreshes every copy present, plus any service named. |
| `npm run openapi:drift` | Compares every `openapi/*.json` with meta main (resolved to one sha) and exits 1, naming each service that differs, is missing on meta, or could not be fetched. Zero dependencies; same command locally and in CI. |
| `npm run openapi:generate` / `openapi:check` | `scripts/openapi-check.mjs`: one openapi-typescript run per `openapi/*.json` (from a temp cwd with no config file): regenerate, or fail if any service's committed output differs. Also fails on a copy without a generated file or the reverse. The bare CLI cannot check several services, so there is no config for it: use these scripts. |
| `npm run typecheck` | `tsc --noEmit`. Vite compiles with esbuild, which strips types without checking them, so this is the only thing that does. |
| `npm run lint` | `eslint . --max-warnings 0` with the shared `@v-m-pioneer-trading/eslint-config` React variant (`eslint.config.mjs`), type-aware. Never add or change a rule here: that is a release of the config package plus a version bump. An `eslint-disable` needs ` -- reason`. Bump: `npm install --save-dev <release tarball URL>`, then fix what it reports. |
| `npx vitest` | Watch mode. |
| `npx vitest run src/map` | One directory. |
| `npm run build` | Static bundle to `dist/`. Only `index.html` is an entry, so `dev-map.html` never ships. |
| `npm run preview` | Serve the built bundle. |

There is no formatter. CI (`.github/workflows/deploy.yml`) runs
`npm run typecheck`, `npm run lint` and `npm test` on every pull request and on every push to
`main`, and the S3 deploy `needs` it, so a type error or a broken test blocks
the deploy rather than reaching production. Both jobs run Node 24 and install with `npm ci`; jsdom 30 will not load
below Node 22.22. `main` is protected with `test` and `spec-drift` as required checks and admins enforced, so a red pull request
cannot be merged: the gate stops the merge as well as the deploy.

Two more workflows keep the spec copies current (meta#174):

- `spec-drift.yml` (job `spec-drift`) runs `npm run openapi:drift` on every pull request and push to `main`. It is its own workflow and not in `deploy`'s `needs`: a drift blocks the merge of a PR, but never stops a deploy of what is already on `main`. It is a required check on `main` next to `test` (since 2026-11-30).
- `openapi-refresh.yml` runs daily and on dispatch. It refreshes every copy from meta main, regenerates `src/generated/`, moves the pin, and opens or updates one PR from the branch `openapi-refresh`. It never merges it: a person does. No change means no PR, and an open PR is closed once meta main matches again. If a person pushes to the branch, the workflow holds (comments once, pushes and closes nothing). Checks do not start on a PR pushed by `GITHUB_TOKEN`, and a dispatched run does not count toward required checks: **close and reopen the refresh PR to start `test` and `spec-drift`** before merging. **Prerequisite:** the setting "Allow GitHub Actions to create and approve pull requests" (repository, and organisation if off there); without it the run goes red at `gh pr create`. Scheduled workflows are disabled after 60 days without repository activity.
- **Escape hatch** when `spec-drift` reds every PR (meta moved and the refresh PR is not merged yet): merge the refresh PR, or run `npm run openapi:refresh -- <sha>` by hand and merge that, or have a human drop `spec-drift` from the required checks temporarily.
- Adding a service needs no workflow change: both workflows glob `openapi/*.json`. Add the copy (`npm run openapi:refresh -- <sha> <service>`).

## Module map

| Path | Owns | Depends on |
| --- | --- | --- |
| `src/main.tsx` | Root render, provider nesting, the missing-Clerk-key screen, `normalizeHash()` before render | Clerk, react-query, all four contexts, `routing/route` |
| `src/App.tsx` | Nothing but rendering `Frame` | — |
| `src/routing/route.ts` | Hash routes without a router library: `SECTIONS` (the six menu ids: Overview, Fleet, Autopilot, Routes, Trading, Contracts; `#/galaxy` is an unknown hash, so it shows Overview), the `Route` union (`{ kind: "section" }`, `{ kind: "ship", symbol, tab? }` (`tab` one of `SHIP_TABS`, absent when the hash names none or an unknown one), `{ kind: "system", symbol }`, `{ kind: "fleet", waypoint }` (the Fleet section filtered to one waypoint, `#/fleet/<waypoint>`) or `{ kind: "autopilot", tab }`: a route with a parameter is a new arm), `AUTOPILOT_TABS` (status, knobs, model, log), `SHIP_TABS` (market, cargo, systems: the ship screen's tabs, `#/ship/<symbol>/<tab>` opens one), `parseHash` (total, splits on `/` before decoding, unknown or undecodable → Overview, and so is the retired `#/shipyard/<waypoint>` (a ship is bought on the waypoint panel's Shipyard tab now); an unknown ship tab leaves the route without a `tab` key and is never rewritten; `#/fleet/<x>` with such an `x` is the unfiltered Fleet section; `#/autopilot` and an unknown tab → the Status tab, never rewritten), `menuSectionOf` (the menu block a route lights, an exhaustive switch: Overview on a system (one map, so the menu lights Overview on `#/system/<symbol>` too), none on a ship, Fleet on a filtered Fleet), `useHash` (the raw hash, `useSyncExternalStore`) and `useRoute` (on it; applies `BUILT_SECTIONS`: an unbuilt section is Overview), `navigate` (sets `location.hash`), `replaceRoute` (`history.replaceState`, no entry), `goBack` (history back when the entry came from inside the app, else Fleet), `normalizeHash` (empty hash → `#/overview`; stamps `history.state["ci:nav"]` `entry` / `in-app` through one `hashchange` listener), `BUILT_SECTIONS` (Overview, Fleet, Autopilot, Contracts), `sectionHref` (`#/<section>`, the one place that string is built; `hrefOf` uses it), `shipHref` (`#/ship/<encoded symbol>`, with an optional tab `#/ship/<encoded symbol>/<tab>`), `systemHref` (`#/system/<encoded symbol>`), `fleetHref` (`#/fleet/<encoded waypoint symbol>`), `autopilotHref` (`#/autopilot/<tab>`), `navigateRoute` (sets the hash for any route: a tab click) | react |
| `src/components/layout/Frame.tsx` | The LCARS frame (elbow, band, `SectionMenu`, `AgentStats`), the stage that holds the section cell (`SectionCell`). The grid rows are the band, the stats and the stage; there is no toggle panel and no Panels row. The menu is `Menu`, a small component of its own that reads `useContractGroups` and hands the running count to `SectionMenu`, so the shared clock's tick re-renders the menu and not the frame, the section or the map. The menu lights `menuSectionOf(route)`: the route's section, Autopilot on every tab, Overview on a system, none on a ship. Section ticket = a branch in `SectionCell` + its id in `BUILT_SECTIONS` | `routing/route`, its layout siblings (`SectionCell`, `SectionMenu`, `AgentStats`, `BandControls`, `AlertBanner`), `contracts/useContractGroups` |
| `src/components/layout/BandControls.tsx` | The band's right end, no props: `SystemStatus`, `AutopilotButton`, `OperatorBadge`, in the spec's order | the three components |
| `src/components/layout/SystemStatus.tsx`, `serviceSummary.ts` | The services button ("n/n services", red naming the first failing one), its list, and under the list `CopyReconcile`; `summarizeServices` is the pure text and tone | `api/healthService`, `hooks/queries`, `BandMenu`, `CopyReconcile` |
| `src/components/layout/CopyReconcile.tsx` | The stored copy in the services menu: "Last reconciled <time>" (one status read when the menu opens, never polled, again after a press) and the "Reconcile with the game" button: one press, one `POST /copy/reconcile`, guard by `isMutating` at click time, disabled with the reason without `fleet:control`; the service's `reconciling` only shows a line | `api/agentService`, `hooks/queries`, `OperatorContext`, `AlertContext` |
| `src/components/layout/SectionCell.tsx` | What the frame shows for a `Route`, an exhaustive switch: `FleetSection` for `fleet`, `ContractsSection` for `contracts`, `AutopilotSection` for an autopilot route (its tab), `ShipSection` for a ship (on the route's tab, when it has one), `OverviewSection` on that system for a system (and `OverviewSection` with no system for Overview and any section nobody built: the same element at the same place, so React keeps its state across `#/overview` and `#/system/<same symbol>`) | `routing/route`, the section components |
| `src/components/ship/ShipSection.tsx`, `ShipScreen.tsx` | `#/ship/<symbol>`: `ShipSection` picks the no-data answer (Loading…, the neutral "Not stored yet", error, "No such ship") and mounts `ShipScreen` with `key={symbol}` so a switch drops every per-ship state; `ShipScreen` holds the one `useShipActions` and the top strip (back, ship switcher (a joined group of the ships up to six, `MAX_SWITCHER_BLOCKS`; seven or more keep the select; either replaces the route), Docked / Orbit switch or transit countdown, fuel, cargo) over the three columns. Reads the route's symbol | `hooks`, `routing/route`, `shipDetail/*`, `common/*` |
| `src/components/system/pick.ts` | The pick and its rules, pure: `nextPick` is the one rule for a map hit and a row of any list, `sendShipTo` the state of "Send a ship here", `standingCourse` says whether a course still stands. The state itself is `useState` in `overview/MapScreen.tsx` | nothing |
| `src/components/system/ListPanel.tsx`, `ShipPanel.tsx`, `WaypointPanel.tsx`, `Gauge.tsx`, `Sprite.tsx`, `distance.ts`, `typeCopy.ts`, `SystemPanels.css` | The panel states of the map's right panel and what they share: `ShipsList` and `WaypointsList` (the bodies of the Ships and Waypoints tabs; asteroids are picked on the map, not listed, `listedWaypoints`), the ship panel with its course block, the waypoint panel (traits, who is here with a "Fit ›" link to each ship's Systems tab at a waypoint with a shipyard, `WaypointTabs`, "Send a ship here"). `distanceUnits` is `helmRows`' rounding of the raw distance, never a screen distance; `Sprite` draws with `<use>` from the map's own `<defs>`; `typeCopy` holds the one-line blurb per waypoint type | `api/*` and `hooks/*` types, `map/sprites/ships` and `map/sprites/registry` (sprite ids, directly), `components/map/WaypointTrade`, `routing/route`, `utils/nonEmpty`, `utils/spaceTraders` (`shortSymbol`), `shipDetail/TransitTimer`, `ship/helmRows` (`HelmRow`, `HelmWaypoint`, rounding), `fleet/fleetView` (`kindOf`, `phaseOf`, `workKindLabel`), `common/*` (`statusWords` too) |
| `src/components/shipyard/ShipyardTab.tsx` | The Shipyard tab of the map's waypoint panel, the one place a ship is bought (`#/system/<symbol>`, no route of its own): `ShipyardTab` (mounted by `WaypointTabs`, keyed by the waypoint, so another pick drops the choice and an open Confirm) reads the yard with `useShipyardQuery` (public, once when the tab mounts, no poll, only for a waypoint with the SHIPYARD trait; a visitor's 401 says the yard is not cached) in one 26rem column (the types, then the chosen one as a heading with its fit as a compact list), and `YardBody` holds the chosen type string, the open Confirm, and the one `purchaseShip` mutation (fixed `mutationKey`, `purchasing` = `useIsMutating`, so a purchase under way at one yard blocks Buy at every yard; `onSuccess` and `onError` both await the invalidation of `ships`, `agent` and the yard, so no Buy on the balance from before the purchase, a failed reply included). Takes the waypoint's symbol; nothing is sent before Confirm | `api/agentService` (`purchaseShip`), `api/navigationService` (types), `hooks/queries`, `hooks/queryKeys`, `context/OperatorContext`, `context/AlertContext`, `routing/route`, `utils/formatNumber`, `common/PillButton`, `common/QueryState`, `system/Sprite`, `map/SpriteDefs`, `ship/dataOnly`, `buyGate`, `yard` |
| `src/components/system/WaypointTabs.tsx` | What a waypoint offers, in the map's waypoint panel: Market (`WaypointTrade`) and Shipyard (`ShipyardTab`). One of them shows with no tab row (a shipyard alone shows the yard, read on the pick), neither shows nothing, both a `role=tablist` row (Market first and selected). The Shipyard body mounts on its first open, so a waypoint with both reads no yard before that and never on a pick, hover or system load; after that both bodies stay mounted and toggle `hidden`, so a toggle re-reads nothing and keeps the loaded market, the chosen type and an open Confirm. Keyed by `waypoint.symbol` in `WaypointPanel` | `map/WaypointTrade`, `shipyard/ShipyardTab` |
| `src/components/shipyard/buyGate.ts`, `yard.ts` | The pure rules. `buyGate({ price, agent, knobs, controlReason, purchasing })` is the one place that says what Buy and Confirm may do: the reserve-floor rule (`floorShortfall`: with `credit.reserveFloor` above 0, how far the purchase falls short of leaving the floor; 0 turns it off), the order of the reasons (signed out: `LOG_IN_REASON`, before everything, a missing price included; else no price, no `fleet:control` (`controlReason`, from `gateReason`), a purchase under way, the floor unread, the credits unread, below the floor; Confirm the same without the price, then "Not enough credits") and the fail-closed reads (a read is answered only when its `status` is `success`; a failed refetch holding old data and a disabled read are not). "Below the cash floor" is only Buy's label. `readYard(shipyard)` is the one narrowing of the open-ended yard ship: the types in the yard's order joined to their priced entry, every missing field "—", `unpriced` when a type has no price | `api/automationService` and `api/navigationService` (types), `autopilot/knobCatalogue` (`RESERVE_FLOOR_KNOB`), `fleet/fleetView` (`collator`), `system/typeCopy`, `map/sprites/ships` (`shipSpriteId`, `frameOfType`) |
| `src/components/ship/Helm.tsx`, `DestinationList.tsx`, `helmRows.ts` | Destinations (the list is `DestinationList`, shared with the Fleet's set-course dialog) with real distances, the type filters (a `loose`, `reclickable` `JoinedButtons`: separate wrapping blocks, no outline, a click on the shown All clears a type choice that left the list, never on flight mode; the Helm CSS that wraps a joined group is scoped to the Flight mode wrapper `.lcars-ship__flight`, so it cannot override the modifier), flight mode (Drift, Stealth, Cruise, Burn), Navigate (docked or in orbit, not in transit; a docked ship's sends `orbitFirst`, and its Helm always says "Navigating leaves the dock first."). `helmRows` / `typeCounts` are the pure rules | `hooks/queries`, `common/*` |
| `src/components/ship/OutfitPanel.tsx`, `outfit.ts` | Outfitting from the Systems tab (meta#196). `outfit.ts` is the one pure rule: `removeControl(ctx, kind, index)` and `holdParts(ctx, kind)` give each control `{ enabled, reason, fee }` (a hold part adds `offered` and `note`). Hold parts: `MODULE_*` go to a free bay cell, `MOUNT_*` to a free mounting point, nothing else is listed. A part's requirements come from stored reads only (the same symbol installed on any ship of the fleet read, then the stored yard read's `ships[]`), never a table; unknown ones are offered with "Requirements not known here; the game checks on install". Free power = reactor output minus frame, engine, modules and mounts; free crew = capacity minus required (inferred, `shortcut:`); free slots = frame slots minus module slots; a part that needs more is not offered, the reason names slots, power or crew. Disabled reasons, first wins: `blocked` (useShipActions, verbatim), "In transit", mounts only "Dock at a shipyard first" and "No shipyard here" (an unknown trait read blocks nothing; modules get no dock or shipyard rule), remove only "Hold full" (a cargo-hold module is checked against the capacity without it), install only the fit, a known fee above the credits; removing crew quarters stays enabled with the note "Crew capacity drops by N; the game checks crew on remove" (the game's removal rule is undocumented, no local rule); envoy and passenger modules have no note. Fee: a mount the yard's flat `modificationsFee`, a module that times its slots, known only from a yard read that answered for the ship's own waypoint while it is not under way; otherwise "fee shown after" (a module whose requirements do not state `slots` has an unknown fee, never 0). `OutfitPanel` draws it on the detail card (Remove to hold, or the hold list with Install): the reason as text and as `title`, an inline Confirm unless the fee is known to be 0, one call per Confirm; the Confirm closes the moment it is pressed and is keyed by the part, so a failed call or a changed part never leaves one to press again. The pick resets after a success (`act(action, onDone)`) | `api/*` types, `hooks/useShipActions` (type), `shipyard/yard` (the tolerant guards), `common/PillButton` |
| `src/components/ship/ShipBay.tsx`, `SystemsTab.tsx`, `blueprint.ts` | The ship at its waypoint: the state's own controls (a control that cannot apply is not rendered) and the Market, Cargo and Systems tabs. `blueprint(parts)` is the pure slot rule (a module covers `max(1, requirements.slots)` cells, free cells dashed, clipped at the frame's slots), typed structurally so a yard ship can reuse it; `bayLayout` puts its cells into the two-column bay (left column `ceil(slots / 2)` rows; a module takes its rows in the first column where they fit, else the first free cells column by column, one pick and counted once). The Systems tab draws the hull with the bay, the mounting points around it and reactor and engine at the tail, beside the picked part's card (with its `OutfitPanel`; reactor and engine have no controls) and the mounts and modules lists (one shared pick). `ShipBay` reads the yard for the fee with `useStoredShipyardQuery` only while the ship is not in transit and its waypoint has the SHIPYARD trait. The Market tab and Sell wait for the waypoint list (`dataOnly`: loading and error through `QueryState`, never "No market here" from an unanswered read); the market list itself is read through `QueryState` too, so a stored-only miss is "Not stored yet" and "No goods for sale here" is only an answered, empty list | `shipDetail/*`, `hooks`, `common/*` |
| `src/components/ship/LeaveButtons.tsx`, `LeaveDialogs.tsx`, `leaveSystem.ts` | Jump… and Warp… for one ship, on the map's ship panel and the Helm (meta#342): the pure rules (drawn, reason, lists; `leaveSystem.ts`), the buttons and the two native `<dialog>`s. Lists from stored data only (`useKnownSystemsQuery`; the warp dialog's waypoints by `useStoredSystemWaypointsQuery`, no token); opening a dialog sends nothing, Confirm sends one call | `useShipActions`, `useKnownSystemsQuery`, `useCountdown` |
| `src/components/ship/NegotiateButton.tsx`, `negotiate.ts` | Negotiate contract for one ship (meta#343), on the map's ship panel and the Helm, drawn for every ship (in transit too): one `negotiate` action, one game call per press. `negotiateReason` is the pure rule, stored data only, first match wins: `blocked` (hand lock, scope, busy), the hold after a press, in transit, a running or offered contract in the contracts copy (`contractGroups` at `useNow`, the game allows 1, fixed), no `faction` on the ship's charted waypoint in the stored list (`useStoredSystemWaypointsQuery`, no token). An unanswered read, a missing waypoint or an uncharted one is "cannot tell": enabled, the game's own error shows. On success the offer is appended to the contracts cache and the copy re-read; the button stays held (`pressGuard`, `NEGOTIATE_HOLD`) until a contracts read that started after the press has answered | `useShipActions`, `hooks/queries`, `hooks/pressGuard`, `hooks/useNow`, `contracts/contractView`, `common/PillButton` |
| `src/components/ship/ManualControlButton.tsx` | The per-ship switch, on Overview's `ShipPanel` and the Ship screen's strip: "Take manual control" while the ship is not manual, "Back to autopilot" while it is (`task?.manual` of `useShipTaskQuery`). Not part of `blocked` (it is the way out of the lock): disabled with `gateReason` (`LOG_IN_REASON` signed out, `NO_CONTROL_SCOPE_REASON` without `fleet:control`) and while its call runs. Its mutation (`takeManualControl` / `returnToAutopilot`, `await getToken()`) invalidates `shipTasks` on success, so every control unlocks or locks at once; a failure is a `pushAlert` | `api/automationService`, `hooks`, `context`, `common/PillButton` |
| `src/components/ship/ShipRight.tsx`, `ShipMiniMap.tsx` | The ship's autopilot task through `QueryState` and a read-only small map of its system (fixed drawing size, no selection or popovers, the one ship ringed and named in a chip, no waypoint labels; loading and error through `QueryState`); its Task and Phase read through `workKindLabel(kindOf(task))` and `phaseOf(task)` | `hooks/queries`, `fleet/fleetView`, `components/map/*`, `src/map` |
| `src/components/shipDetail/*` | The parts the Ship section shares (`CargoList`, `MarketList`, `SurveyList`, timers, `ShipLists.css` for their rules). Every ship action goes through `useShipActions` | `hooks`, `common/*`, `contracts/contractView` (`CargoList`) |
| `src/components/fleet/FleetSection.tsx`, `fleetView.ts`, `KindDot.tsx` | `#/fleet`: the bar of shares and the joined kind and system filters over a table of every ship. `fleetView(ships, tasks, chosen)` is the pure rule set (kind of a ship, fleet-wide counts, the AND filter of kind, system and waypoint (the ships docked or in orbit there), showing All for a chosen kind or system with no ship, no-task first then numeric symbol order, gauge fractions); the component only draws it and holds the chosen filters (the kind, system and, once `#/fleet/<waypoint>` or a crowd list link chose one, waypoint filters, all `reclickable`, so a click on the shown All reaches `setChosen` and clears a hidden pick; unlike kind and system the waypoint filter is always applied: a place nobody is at any more shows "No ships at <waypoint>", not the fleet); `KindDot` and `workKindLabel` take any kind string (the map's `kindOf` is opaque) and `KindDot` is the one small square per kind of work, also drawn by the Autopilot Status tab. Group actions (meta#295): a tick box per row and one in the header (state in `FleetSection`, pruned to the shown rows while rendering, so a dropped tick never returns), and an action bar (`lcars-fleet__actions`, only with ticks): "Take manual control (n)", "Back to autopilot (n)" (`task.manual`; an unanswered task read counts in neither) "Set course… (n)" (ships not hand-locked) and "Replan these… (n)" (ships on autopilot: a task read that is not manual; opens `ReplanDialog`), each rendered only when n is above 0, disabled with `gateReason` (`LOG_IN_REASON` for a visitor, `NO_CONTROL_SCOPE_REASON` without `fleet:control`) and with "Another action is running" while a batch runs (the "Replan these… (n)" button only opens the dialog, so it stays enabled for a visitor and is disabled only while a batch runs); ticking sends nothing. A row with a pin (`pinnedKind` of the task read, meta#192) shows "Pinned to <kind>" next to its task (`pinWords`; "(applies after back to autopilot)" for a manual ship), never "waiting"; the kind filter stays by task kind | `hooks/queries`, `routing/route`, `map/shipCrowds` (`parkedWaypoint`), `hooks/handLock`, `context/OperatorContext`, `fleet/useFleetBatch`, `fleet/CourseDialog`, `fleet/ReplanDialog`, `fleet/replanRules`, `ship/ManualControlButton`, `common/*` |
| `src/components/fleet/useFleetBatch.ts`, `CourseDialog.tsx`, `courseRules.ts`, `ReplanDialog.tsx`, `replanRules.ts` | The group runner and the set-course dialog (meta#295). `useFleetBatch()` is ONE mutation (`queryKeys.fleetBatch()`, `retry: false`, `networkMode: "always"`) that sends ships one after the other (fixed: no concurrency, no cancel, no size setting): one call per ship (take / back: one; course: one navigate, a docked ship's orbit first; pin: one `pinShip`; unpin: one `unpinShip`), only on the press, no read per ship, no polling. `run(job)` refuses synchronously while a batch runs (`isMutating`, so a same-tick double click and a remount mid-batch send nothing twice); `running` comes from the mutation cache. The job is a snapshot of symbols; at its turn a course ship is re-read from the `ships` cache (no network) and skipped when in transit, already there or with a hand action in flight. A null token stops the loop and the rest are reported "Not sent: signed out". Options-level `onSuccess`: one sticky alert naming every failed ship, then ONE refresh after the last call, only if a write was attempted, `void` (take / back / pin / unpin: `shipTasks`; course: `ships`; never `useShipActions`' per-ship invalidation). `CourseDialog` is a native `<dialog>`, mounted only while open, on the system frozen when "Set course…" was pressed (most ticked ships that can fly, a tie to the first symbol): live data only drops ships, never moves the batch; its one read is the system's waypoints (`DestinationList`, no distances); `courseRules.leftOutReason` names each ship left out (in another system, in transit, already at the waypoint, an action is running). `ReplanDialog` (meta#192, native `<dialog>`, `replanRules.ts` holds `PIN_KINDS` mining/contract/scout, no Trade, and `MAX_EVALUATED` 100) works on the ships frozen when "Replan these…" was pressed: step 1 "Evaluate these ships" is ONE `getEvaluation` read, only on its press (a public read: no header, a visitor runs it too; no retry, no poll), shows now / best / close per ship and the status words, changes nothing; step 2 "Move to" is a radio of the three kinds or "Leave it to the autopilot" and Apply runs the batch kind `pin` (with `pinKind`) or `unpin` (only ships whose task read has a pin) | `api/*`, `hooks`, `context`, `utils/nonEmpty`, `ship/ManualControlButton`, `ship/DestinationList`, `ship/helmRows`, `autopilot/ArmDialog.css`, `fleet/fleetView` (`workKindLabel`), `fleet/replanRules`, `utils/formatNumber`, `common/*` |
| `src/components/ship/PinMark.tsx` | A pinned ship's mark ("Pinned to <kind>") and its "Release" button on Overview's `ShipPanel` and the Ship screen's strip, beside `ManualControlButton`; nothing for a ship without a pin. One `unpinShip` mutation, disabled with `gateReason` and while the ship is in a running batch; success invalidates `shipTasks` only | `api/automationService`, `hooks`, `context`, `utils/nonEmpty`, `fleet/fleetView`, `common/PillButton` |
| `src/hooks/navigateShip.ts`, `useShipInBatch.ts` | `navigateShip(symbol, waypoint, orbitFirst, token)`: orbit (when `orbitFirst`) and then navigate, a failed orbit throws before navigate; used by `useShipActions` and the Fleet batch. `useShipInBatch(symbol)`: true while the ship is in a running Fleet batch (from the mutation cache); `useShipActions` is then `blocked` ("Another action is running") and `ManualControlButton` is disabled | `api/fleetService`, `queryKeys` |
| `src/components/contracts/ContractsSection.tsx` | `#/contracts`: a strip (title, "Running n · Offered n" once the read answered, the Now / History switch as `JoinedButtons`, local `useState` starting on Now, not in the hash) over Now (Running and Offered cards, the read-only "What the autopilot accepts" panel with its own `QueryState` on `useKnobsQuery`: `contract.minProfitThreshold`, `contract.taskWeight`, "—" for a missing knob, a link to `autopilotHref("knobs")`) or History (a table: contract, due, paid, outcome). Owns the accept and fulfill mutations (`await getToken()` → invalidate `contracts` and `agent` → `pushAlert`), one click each, no confirmation, and the hand accept (meta#193): an Offered card whose contract has a `declined` row in `useContractDecisionsQuery` shows payment, expected cost, expected profit ("can't be worked" when null), the reason and Accept by / Due, and its button is **Accept anyway**, which calls `automationService.acceptContractByHand` (never agent-service); an offer with no row keeps today's Accept only once the decisions read has answered with a list; while it is in flight, failed or 404 Accept is disabled with a reason, never the direct agent-service call (data kept through a failed background refetch still counts). A running contract whose row has `waiting` says why (`decisionWords.ts`) | `api/agentService`, `api/automationService`, `hooks`, `context`, `routing/route`, `utils/formatNumber`, `contracts/decisionWords`, `common/*` |
| `src/components/contracts/decisionWords.ts` | The pure wording of a contract decision: `passedOverWords`, `notAcceptableWords` (the `title` of a disabled Accept anyway), `waitingWords`, `pressErrorWords` (409 codes `expired`, `not-workable`, `contracts-off`, `refused`, `outcome-pending`, `busy`, 502 `outcome-unknown`, 503; none invites a blind retry) | `api/client`, `api/automationService` (types) |
| `src/components/contracts/contractView.ts`, `useContractGroups.ts` | `contractGroups(contracts, now)` is the one rule for where a contract belongs (Running: accepted, not fulfilled, `terms.deadline` not past; Offered: not accepted, `deadlineToAccept` not past; History: fulfilled, or accepted and past its deadline, with `paid`; a lapsed unaccepted offer shows nowhere; a date that does not parse is not past; every list sorted, ties by id), pure, the clock is an argument. `formatWhen` words a date. `useContractGroups` = `useContractsQuery` + `useNow` + `contractGroups`, read by the section, by the menu's count and, through `useNow` and `contractGroups` directly, by `shipDetail/CargoList.tsx` for the Deliver list: a visitor reads the stored copy like everyone (no header), a failed read (a failed refetch included) is the error, the copy answering 503 is the neutral "Not stored yet", the count is `null` unless the read answered | `api/agentService` (type), `hooks`, `context`, `common/QueryState` (type) |
| `src/components/overview/OverviewSection.tsx`, `useOverviewLevel.ts`, `GalaxyScreen.tsx`, `SystemsList.tsx`, `systemRows.ts`, `startDecision.ts`, `MapScreen.tsx`, `MapBody.tsx`, `MapStrip.tsx`, `SidePanel.tsx`, `ActivityTab.tsx`, `ProblemsTab.tsx`, `mapSystem.ts`, `panelHidden.ts`, `pickTargets.ts`, `activityView.ts`, `problemCards.ts` | `#/overview` and `#/system/<symbol>`: the one map (pick in place, nothing on it leads to another page). `useOverviewLevel(system)` holds the level and the start decision (the reads of the ships, the systems list and the ships' systems, `known`, `shown`, the hash replace, the once-per-system re-ask of the list); `OverviewSection({ system })` (`null` on `#/overview`) owns the strip, the right panel's frame, the tab, the fold and every no-data answer (Loading…, the error, "No waypoints known for …", "No home system known."); a system with waypoints goes to `MapScreen`, keyed by the symbol, which holds the pick (`useState`, `nextPick`), the hidden types, the one `useShipActions`, and draws `SystemCanvas` with the right panel (nothing picked: `SidePanel`; a ship: `ShipPanel`; a waypoint: `WaypointPanel`). Two levels (meta#298): the galaxy (`GalaxyScreen`: `GalaxyCanvas` on the known systems, `src/map/galaxyLayout.ts` and `galaxyShips.ts`) and a system (`MapScreen`). The level is the hash once the start decision (`startDecision.ts`, a module value, reset by tests) is made: the first `#/overview` of a page load decides the start system (`mapSystem`: the most ships among KNOWN systems, ties by symbol ascending, no ships → the first known by symbol, none known → the galaxy; known = charted on the systems list, or answered by its own waypoint read) and REPLACES the hash with `#/system/<symbol>`; the decision waits for Clerk `isLoaded`, the ships, the systems list and the waypoint reads of the ship systems the list does not hold as charted (settled = answered or failed), never for the agent (read always, only for the home ring). `#/system/<known>` opens as it is and counts as decided; an unknown or not-charted symbol runs the start rule and is rewritten; after the decision `#/overview` is the galaxy; a hash that is not exactly `#/overview` and reaches Overview (`#/routes`) shows the start system without rewriting. "‹ Back to galaxy" (strip, left, only inside a system), the Systems tab rows and a click on a charted point are `navigateRoute` (history entries); zoom-out past the fit also leaves (opt-in `onZoomOutPastFit` of `useMapViewport`: a wheel gesture with deltaY > 0 that started already at the minimum scale, after 400 ms without a zoom; the Zoom out button and `-` at the fit). The right panel on the galaxy has tabs Activity, Problems, Systems (a level change resets the tab to Activity); Activity and Problems rows open their system when known, else are disabled with "<system> is not charted yet" (`galaxyPickable`). `MapStrip` is the system and its counts at the left, credits per hour with the average and open problems (`useAutopilotFacts`) and the Hide / Show panel button at the right. `SidePanel` is the nothing-picked panel: tabs Activity (default), Problems, Ships, Waypoints, only the chosen one mounted; a row of Activity or Problems picks through `onPick` (the same `nextPick`; a row whose ship or waypoint is not in the shown system is disabled with the reason in `title`, `pickTargets.ts`; a problem naming neither has no button). `panelHidden.ts` is the fold's module value (kept while the page is open, never in storage; tests reset it). The pure rules: `activityView` (which ships are worth a look, each once under its first reason: task failures (most first), then "No task" (the all-ships read answered 404, or the ship is missing from its answer), then the three that left longest ago; at most 8 rows, the count is of every qualifying ship) and `problemCards` (a problem's ship, else its market waypoint, "Whole fleet", with its words from `autopilot/anomalyWording`) | `hooks/queries`, `autopilot/anomalyWording`, `routing/route`, `autopilot/useAutopilotFacts`, `autopilot/openProblems`, `fleet/fleetView`, `fleet/KindDot`, `map/SystemCanvas`, `map/GalaxyCanvas`, `map/galaxyLayout` (`isPlaced`), `context/OperatorContext`, `hooks/queryKeys`, `system/*` (the panels, `pick`), `ship/dataOnly`, `ship/helmRows`, `common/*` |
| `src/components/layout/SectionMenu.tsx` | The six menu buttons; unbuilt ones are disabled with a reason in `title`. The optional `runningContracts` prop draws a number on the Contracts block only above 0 (`null` and 0 draw nothing) and puts "n running" in the button's name | `routing/route` |
| `src/components/common/Panel.tsx`, `JoinedButtons.tsx`, `accent.ts`, `statusWords.ts` | Bracket panel; joined buttons (`JoinedButtons`: exactly one chosen, a click on it does nothing unless `reclickable` (only the Fleet filters and the Helm's type filter), optional `labelOf` for the block text, optional `loose` (separate wrapping blocks with no shared outline, only the Helm's type filter); `JoinedToggles`: each block its own on/off); `ACCENTS` and the `Accent` type derived from it; `statusWord` / `statusWhere`, the one table that says a nav status in words (the map's `aria-label`s and Overview's rows and panels) | nothing |
| `src/components/common/Disclosure.tsx` | A button that shows a detail whole and pretty printed under it (`Disclosure`, controlled: the caller owns `open`; the detail is built only while open; an optional `heading` is drawn above it, only while open) and `ProblemDetails`, the "Details" button of a problem card with its own state | `utils/eventLog` |
| `src/components/common/BandMenu.tsx` | The one disclosure behind the band's three menus (services, autopilot, operator): trigger with `aria-expanded`, popover mounted only while open, one open at a time, Escape and outside press close | react |
| `src/components/autopilot/AutopilotButton.tsx`, `ArmDialog.tsx`, `autopilotView.ts` | The autopilot button, its menu and `useAutopilotControls` (arm / pause / abort, `await getToken()` → returned invalidation → `pushAlert`, one `busy` flag); the Arm… / Go live… native `<dialog>` with its warnings read from data; `autopilotView` is the pure state → tone, label, words and actions | `api/automationService`, `hooks`, `context`, `BandMenu` |
| `src/components/autopilot/useAutopilotFacts.ts` | The two numbers the autopilot menu and the Overview strip share, so they cannot disagree: `useAutopilotFacts()` (credits per hour of the newest rollup, the average of that read's rollups, how many, open problems; each "—" (`NO_ANSWER`) unless its read is `success` with data, so a failed refetch after an answer reads "—", never the old number) and `useAutopilotView()` (`autopilotView` of the status read, which keeps its last answer through a failed poll). Reads `metricsContext` and `anomaliesDigest` with no parameters, so the strip and the menu share one cache entry each | `hooks/queries`, `autopilot/autopilotView`, `autopilot/openProblems`, `utils/formatNumber` |
| `src/components/autopilot/AutopilotSection.tsx`, `StatusTab.tsx`, `KnobsTab.tsx`, `ModelTab.tsx`, `LogTab.tsx`, `EventFeed.tsx` | `#/autopilot/<tab>`: `AutopilotSection` draws the strip (the four tabs as `JoinedButtons`, a click sets the hash, a history entry; "Replan now" on every tab, gated by `planner:advise` (`gateReason`: signed out "Log in to do this"), one mutation) and mounts only the chosen tab, so a tab's reads run only while it shows. Status: open problems (`openProblems.ts`; each with its title in words, where it is, one sentence, a "Details" button and its delivery state in words, from `anomalyWording.ts` and `problemPlace`; the ships come from the same read as the Plan panel), the plan by ship (`planRows.ts`), then the credits chart (an x axis of at most six time labels, `timeLabels.ts`, and a closed "Values per sample" table), in that reading order. Knobs: the class switch, the knobs in groups, the changed knobs; it owns the knob save mutation. Model: the four beliefs and the credits per cycle by field. Log: the 200 newest events with event-group pills (`eventGroups.ts`: Lifecycle, Planner, Ships, Problems, then Other when it has events; an opened line shows the raw type as its heading), drawn by `EventFeed` as one line per run of equal consecutive events (`eventLine.ts`); `LogTab` holds which lines are open, as event id → run signature, so a line stays open when a flood of equal events pushes its event out of the window | `api/automationService`, `api/agentService`, `hooks`, `context`, `knobs/KnobRow`, `utils/formatNumber`, `utils/eventLog`, `common/*`, `fleet/fleetView`, `fleet/KindDot` |
| `src/components/autopilot/knobCatalogue.ts`, `openProblems.ts`, `planRows.ts`, `eventLine.ts`, `eventGroups.ts`, `anomalyWording.ts` | The pure rules of the section. `catalogueKnobs(knobs)` is the one place that maps knob names to groups (Balance of work, Thresholds, Safety, Timing; a policy knob not in the map is "Other", drawn last and only when there is one) and the one definition of "changed" (value not its default, all three classes); `modelBeliefs` pairs the model's four beliefs with their prior knob and sample counts. `groupProblems` groups the digest's anomalies one per `dedupeKey` (its length is `openProblemCount`, the strip's number); `problemPlace` says where a problem is (the ship with its place, the market, or "Whole fleet"), for the Status and the Overview cards; `planRows` is one row per ship, "Task unknown" for a read that did not answer; `eventLine` words an event (`eventSummary`: a planner assignment as ship, kind of work and score (a scout one names its market: that score grows with the clock), a `contract_accepted` with `by: "operator"` as "<contract> accepted by <actor>", any other type its first three `key: value` pairs, never JSON) and `groupEvents` joins consecutive events of one type and one summary into a run, with the ids of the run's events, and `openedIds` finds the runs an opened-lines map keeps open (by event id, else by type and summary); `eventGroups` is the one map event type → group (`eventGroupOf`, Other for a type it does not name) and `groupCounts`, the four fixed groups with their counts and Other only with events; `anomalyWording` words a problem (`anomalyTitle`, `anomalySentence` from the detail fields automation-service writes, `null` when a field is missing, `deliveryWords`) | `api/automationService` (types), `api/agentService` (type), `utils/eventLog`, `fleet/fleetView` |
| `src/components/knobs/KnobRow.tsx` | One knob: a draft that a poll never overwrites, range check, Save; `reason` becomes the `title` of its disabled input and Save | `api/automationService` (type) |
| `src/components/operator/OperatorBadge.tsx`, `initials.ts` | The operator block: "Log in" or initials with a menu (email, Sign out); the only component that imports Clerk | Clerk, `OperatorContext`, `BandMenu` |
| `src/api/config.ts` | Env vars → service base URLs, with localhost defaults | `import.meta.env` |
| `src/generated/*.ts` | Generated by openapi-typescript from `openapi/*.json` (copies of meta's specs, pinned in `openapi/meta-commit.txt`). Never edit by hand | nothing |
| `src/api/client.ts` | `ApiError`, `NotStoredError` (an `ApiError` that keeps its status and says `NOT_STORED_NOTE`, "Not stored yet") and `storedRead(promise, status)` (turns that one status into it: 503 for the agent copy reads, 401 for a visitor's navigation read), `errorMessage` (flat `{error}`/`{message}`, nested `{error:{message}}`, Spring ProblemDetail `{detail}` and plain-text bodies, the text trimmed and cut at 500 characters) | nothing |
| `src/api/retry.ts` | `retryOnce`: one retry, never after a 503 (the copy answers 503 + `Retry-After` before its first reconcile); set per query on the three copy reads only | `client` |
| `src/api/serviceClient.ts` | `serviceClient` (openapi-fetch on the origin of a service URL), `AuthToken`, `bearer` (per-call token, the one place the Bearer string is built), `unwrap` (result → body or `ApiError`), `unwrapOrNull` (404 or 204 → `null`) | `client` |
| `src/api/agentService.ts` | One function per route on the generated client; exports the generated types by name; the reads (`getAgent`, `getShips`, `getContracts`) and `getCopyStatus` go to the stored copy (`/copy/...`) with no token (public since meta#199; a 503 is a `NotStoredError`), never the old live read routes (a test fails if one returns); `reconcile` is the one call that reaches the game, sent only by the button | `serviceClient`, `config`, `generated` |
| `src/api/navigationService.ts` | One function per route on the generated client; exports the generated types by name; the token is optional and an anonymous call sends no headers | `serviceClient`, `config`, `generated` |
| `src/api/fleetService.ts` | One function per route on the generated client; sends `Authorization` as the spec's header param (none for a null token); the cooldown and cargo reads are gone (a ship carries `cooldown` and `cargo`) | `serviceClient`, `config`, `generated` |
| `src/api/automationService.ts` | automation-service routes **and its own header policy** (generated client; public reads send no headers); `arm` has no default mode, the caller names it; `replan` is a bodiless POST whose 404 is `null` (no fleet scheduler); `getEvents(limit)` sends the limit as a string and returns the `events`; `getShipTasks()` returns the `tasks` of every ship, or `null` on a 404 (no fleet scheduler); `takeManualControl(ship, token)` and `returnToAutopilot(ship, token)` are the operator-only POSTs of the manual switch; `pinShip(ship, kind, token)` / `unpinShip(ship, token)` pin and release (meta#192); `getContractDecisions()` (the `contracts` of `GET /autopilot/contracts`, public since meta#199, a 404 is `null`: no fleet scheduler) and `acceptContractByHand(id, token)` (the operator-only press, meta#193; its 409/502 messages are codes); `getEvaluation(symbols)` is a public read like the rest (meta#199: stores only, no header; the symbols are joined into one string param) | `serviceClient`, `config` |
| `src/api/healthService.ts` | Service list, probeability filter, `checkAll` | `config` |
| `src/context/OperatorContext.ts` | The `Operator` shape, the context, `useOperator`, scope decode, the anonymous default, the reasons shown for a disabled control: `LOG_IN_REASON` ("Log in to do this", the one text of every signed-out control), `NO_CONTROL_SCOPE_REASON`, `NO_ADVISE_SCOPE_REASON`, and `gateReason(operator, scope)`, the one place that picks (signed out first, then the scope's text, `undefined` when allowed) | react |
| `src/context/OperatorProvider.tsx` | Clerk identity, scopes re-read every 60 s and on focus/visibility | Clerk, react |
| `src/context/AlertContext.ts`, `AlertProvider.tsx` | Toast stack and its dismiss timers (context and `useAlerts`; provider) | react |
| `src/hooks/queryKeys.ts` | **Every** react-query cache key | nothing |
| `src/hooks/queries.ts` | Every query hook and poll intervals (no gated-read rule: every read is public, none sends a header; the navigation reads wait for Clerk `isLoaded`, so an operator's first read carries the token, and `useResetNavigationReadsOnSignInChange`, mounted by `Frame`, resets the three navigation reads (`queryKeys.navigationReads()`) when the signed-in state changes, so a visitor's cached 401 never stays for an operator who signs in without a reload); `useAgentQuery`, `useShipsQuery`, `useContractsQuery` read the stored copy and use `retryOnce`; `useCopyStatusQuery` (no poll, no retry, no refetch on focus); `useContractDecisionsQuery()` (meta#193: a public read since meta#199, always on; rides `CONTRACTS_POLL_MS`, `retryOnce`, `retryOnMount: false`, `refetchOnReconnect: false`, `gcTime: Infinity`); `shipTasksQueryOptions` (the one read of every ship's task, one request every 5 s whatever the fleet size and however many screens show it), `useShipTaskReads` (the map of ship symbol to task, `undefined` until the read answers) and `useShipTaskQuery` (one ship's task `select`ed from the same entry, for the Ship screen); `useAutopilotEventsQuery` (`EVENT_LOG_LIMIT` 200 rows every 15 s, mounted by the Log tab only); `useKnownSystemsQuery` (the known-systems list: public, no headers, `staleTime` 60 s, no retry, no poll, no refetch on focus), `useShipSystemWaypointReads(symbols)` (one waypoint read per distinct system a ship is in, `useQueries`), `useSystemWaypointsQuery` and that galaxy read share `systemWaypointsOptions` (`staleTime` and `gcTime` Infinity, `retry: false`, `retryOnMount: false`, `refetchOnReconnect: false`: a system's first walk calls the game, so it is asked once per page load whatever mounts, reconnects or collects, and the next page load is the retry; every consumer of the hook (Helm, ShipMiniMap, ShipBay, CourseDialog, ShipyardTab) gets the same rule), `useShipyardQuery` (one yard, public, no poll, a 401 is not retried, `staleTime` 60 s, no refetch on focus, `retryOnMount: false`: a failed read stays failed until the next sign-in change or page load, an invalidation after a purchase still refetches), `useStoredSystemWaypointsQuery` (the warp dialog's stored waypoints, no token), `useStoredShipyardQuery` (the yard's fee for the Systems tab: no token, so a cache miss is a 401 and never an upstream call; no retry, no poll) | api clients, `OperatorContext`, `queryKeys` |
| `src/hooks/useShipActions.ts` | `useShipActions(symbol)` → `{ act, blocked, pending, surveys }`: the sixteen ship actions as one union (`jettison` and `negotiate` since meta#343), one mutation (keyed `shipAction` + symbol, and read back from the mutation cache with `useMutationState`, so a remounted screen is still busy; one action in flight per ship, `act(action, onDone?)`: `onDone` runs after a success only; a `navigate` with `orbitFirst`, set for a docked ship, awaits `orbit` and then sends `navigate`, and a failed one re-reads the ship), the symbol pinned into the variables at the call, `blocked` = first of no ship, `gateReason` (`LOG_IN_REASON` signed out, else no `fleet:control`), on autopilot (`hooks/handLock.ts`: `handLocked`, exactly "On autopilot. Take manual control first", from the two public reads `useAutopilotStatusQuery` and `useShipTaskQuery`), another action running; invalidation, refuel alerts and error texts. Surveys live in the query cache per ship (`queryKeys.surveys`), never stale, never collected | api clients, `OperatorContext`, `AlertContext`, `queryKeys` |
| `src/hooks/handLock.ts` | `handLocked(snapshot, task)`, the one lock rule (meta#191): locked = the autopilot snapshot answered AND mode "live" AND status armed or paused AND the ship's task read answered AND NOT `task?.manual` (a `null` read, no row, is not manual, so locked). An unanswered snapshot or task read is never a lock: fleet-service and agent-service refuse (409) and the alert shows their message. `ON_AUTOPILOT_REASON` is the one wording | `api/automationService` (types) |
| `src/hooks/useMapViewport.ts` | React binding for viewport math: wheel, drag, keyboard, and a resize (given the layout's `fit`, the point under the container's centre stays under it, `refitView`; the first measure from 0 only clamps; the opt-in `onZoomOutPastFit`: a wheel gesture with `deltaY` > 0, the Zoom out button or `-` that starts already at the minimum scale, and after `ZOOM_OUT_QUIET_MS` (400 ms) without any zoom, calls it instead of zooming, so a burst from a zoomed-in view stops at the fit; a sideways swipe (`deltaY` 0) never does) | `map/viewport` |
| `src/hooks/useElementSize.ts` | Live content-box size via `ResizeObserver` | react |
| `src/hooks/useAnimationClock.ts` | One rAF clock for the whole map, stopped when idle | react |
| `src/hooks/useCountdown.ts` | 1s ticking remainder from an ISO expiry | react |
| `src/hooks/useNow.ts` | The shared clock: `useNow()` is the time in ms, one module-level store behind `useSyncExternalStore`, one `setInterval` (`NOW_TICK_MS` 30 s, fixed) while anything is subscribed. The snapshot is a cached value, refreshed when the first listener subscribes; `Date.now()` in render fails `react-hooks/purity`, and a refetch with equal data does not re-render, so only a clock moves a contract past its deadline | react |
| `src/map/rand.ts` | `hash32` (FNV-1a) and `mulberry32` — the map's determinism | nothing |
| `src/map/viewport.ts` | Zoom/pan/fit/project math and the scale constants; `refitView` (the view after the container changed from one fit to another: the centre point and the scale kept, then clamped) | nothing |
| `src/map/labelVisibility.ts`, `activeRing.ts` | Which labels show at a zoom; which orbit ring a hover reveals | `map/sprites/registry`, `map/systemLayout` (type) |
| `src/map/compress.ts` | `compressRadial` and `COMPRESSION_EXPONENT` (0.45): a point at distance r from the star moves to `rmax·(r/rmax)^0.45`, its direction kept. Applied once, inside `buildSystemLayout`, to every map | nothing |
| `src/map/systemLayout.ts` | Waypoints → compressed positions → bounds → fit into a `MapFrame` (`width`, `height`, `padding`; `MAP_FIT_PADDING` is the map's), positioned nodes, orbit rings, the `fit` it used, clearance, ship placement | `map/compress`, `map/rand`, `map/viewport` |
| `src/map/shipCrowds.ts` | `arrangeShips(placed, index, { scale, bodyRadius, kindOf?, manual?, picked })`: the rule for a place with more than three ships docked or in orbit (`CROWDED_OVER`; the picked ship counts). Far (`scale` under `NEAR_SCALE`): its ships are not drawn (but the picked one: under the body at its own size and full name, `FAR_SPRITE_HALF_PX`, `crowdBox(chip, spriteHalf)`, so it never meets a block), one block per kind of work with its count comes back in `crowds` (screen px round the body, the picked ship in none). Near: its ships sit on rings round the body, one ring per kind, first fit, boxes that overlap no other and leave the body clear, a number chip each (`numberOf`: the part after the last `-`), and the same blocks above everything the rings take up, so the crowd list opens at any zoom. Each `Crowd` records its drawn extent (`top`, `bottom`, screen px round the body) and `crowdListAnchor(crowd, view, canvasHeight)` returns where the list opens: centred on the body, a fixed gap past that extent, below or above on the side with more free canvas height. The picked ship keeps its ring spot (a pick moves nothing), its full name may lie over a neighbour and takes no pointer events (`ShipLayer`). Always drawn in full: a manual ship (`manual(symbol)`: it is no member of a crowd, counts toward neither `CROWDED_OVER`, a block nor a ring, only toward `Crowd.total`), the picked ship, ships under way, a ship alone (a place of three or fewer passes through as `placeShips` placed it). Positions depend on the set of ships, not their order. Owns the chip metrics (`CHIP_*`) that `ShipLayer` sizes chips from | `map/systemLayout` (type), `map/viewport` |
| `src/map/galaxyLayout.ts`, `galaxyShips.ts` | The galaxy level, pure. `bySymbol` is the one symbol order of the galaxy level (code unit, so `X1-10` before `X1-9`; the layout, the Systems rows and the start system's tie-break all use it). `isPlaced(system)` is the one rule for "has a point" (a finite `x` and `y` and a `type`; the layout, the Systems rows and the unplaced count all use it). `buildGalaxyLayout(systems, frame, home)`: the known systems at their x/y (fit with `computeBounds`/`computeFit`/`project`), a system with a null or missing x, y or type is `unplaced` (never drawn at 0,0), gates deduped by pair and sorted; same systems in any input order give the same layout (code-unit comparator, never locale). `galaxyShips(systems, ships, kindOf, kindOrder)`: per system up to three named ships (`CROWDED_OVER`), above that one block per kind with its count (`blockWidthPx` of `shipCrowds`) | `map/viewport`, `map/shipCrowds` |
| `src/map/x1Pz26.fixture.ts` | The home system recorded once (83 waypoints, one unauthenticated GET, no token or user data): the fixture of the layout test, nothing imports it in the app | nothing |
| `src/testing/visitorWorld.tsx` | The fake backend of `controls.test.tsx` and `visitorTraffic.test.tsx`: `installWorld()` stubs `fetch` with a small complete world (four ships, a running and two offered contracts, one passed over, a yard, an armed autopilot) and logs every request; `mountApp()` renders `Frame` with the anonymous `VISITOR` operator. Clerk is mocked in the test file | vitest, `components/layout/Frame` |
| `src/testing/mapSize.ts` | `installMapSize(width, height)` / `uninstallMapSize()` / `resizeMap(width, height)` for tests: stubs `ResizeObserver` and `getBoundingClientRect` so a map mounts in jsdom (`resizeMap` changes that size and calls every observer again). No production fallback size exists | vitest |
| `src/map/spriteIds.ts` | Which sprite ids a map draws, from its layout nodes and ships (structural types), shared by `SystemCanvas` and `ShipMiniMap` | `map/sprites/*` |
| `src/map/sprites/pixel.ts` | Grids, palettes, grid→rect compilation, noise, shading | nothing |
| `src/map/sprites/generators.ts` | Procedural body/structure generators | `pixel`, `rand` |
| `src/map/sprites/ships.ts` | Hand-drawn ship + badge sprites, frame→family map, ship type→frame table (`frameOfType`, for a yard type no ship of ours has been priced at), badge labels | `pixel` |
| `src/map/sprites/registry.ts` | Compiled sprite registry, id scheme, per-type base sizes | `pixel`, `rand`, `generators`, `ships` |
| `src/components/common/QueryState.tsx` | The four things a panel says when it has no data | nothing |
| `src/components/map/SystemCanvas.tsx` | The one map: data in as props (waypoints, ships, `marks {ship, waypoint, destination}`, `onPick`, `kindOf` (a ship's kind of work, an opaque string; absent: one kind), `hiddenTypes`, `bar`, `overlay`, `onZoomOutPastFit` (opt-in: passed to `useMapViewport` and, as `zoomOutAtFit`, to `MapControls`, so Zoom out stays enabled at the fit and leaves the level)), no queries and no selection of its own. Owns the element size, viewport, layout, ship placement (then `arrangeShips`), the open crowd list, animation clock, and the course line. A click or key on the map never moves the view, it only calls `onPick`; a ship or waypoint newly named in `marks` that the map did not pick itself (a panel row) is brought into view when it is off screen, with the least pan and `MAP_FIT_PADDING` to spare, zoom unchanged (`panIntoView`); a course destination and a ship moving never pan. Without `onPick` it is read only (no `role`, no `tabIndex`); with it every waypoint and ship is a `role="button"` that Enter and Space press. A hidden type is not drawn, not clickable, not focusable | `src/map`, `hooks`, `components/map/layers/*`, `components/map/CrowdList` |
| `src/components/map/GalaxyCanvas.tsx`, `GalaxyCanvas.css` | The galaxy as SVG: data in as props (systems, ships, home, `kindOf`, `kindOrder`, `onOpen`, `overlay`), no queries. A charted system is a `role="button"` (`pressAttributes`) that calls `onOpen`; a not charted one is dim, labelled "not charted", `role="img"`, no button, no tab stop. Reuses `useMapViewport` and `MapControls` with neither opt-in: the galaxy has no level above it, so Zoom out is disabled at the fit. A charted system wears `navigateAttributes` (a button with no `aria-pressed`); Enter and Space press it | `src/map`, `hooks`, `components/map/*` |
| `src/components/map/WaypointTrade.tsx` | The market list (the Market button reads on click only), mounted by `WaypointTabs` in the map's waypoint panel. It never buys: the purchase is the Shipyard tab's | `api/navigationService`, `context`, `routing/route` |
| `src/components/map/MapControls.tsx` | The zoom, one joined group (`role="group"` "Zoom"): zoom out (disabled at the fit unless `zoomOutAtFit`, which the System map sets because a level lies above it; the galaxy does not), the level, zoom in, fit; the same row over the map (Overview) and in the bar under it (System) | `map/viewport` |
| `src/components/map/*` (the rest) | Thin SVG layers that draw what `src/map` produced: `SelectionRing` (ring and glow: ship orange, waypoint white, course destination blue; `FocusRing`), `CourseLayer` (dashed blue line), the ship name chip inside each ship's button group in `ShipLayer` (so a click on it picks the ship, except the picked ship's chip on a crowd's ring, which takes no pointer events; a ship on a ring round a crowded body is drawn small with its number only), `CrowdLayer` (the blocks of a crowded place, far and near, one `role="button"` per place that opens `CrowdList`, the small HTML list of counts per kind, first numbers and the `fleetHref` link; it sits outside the rings and blocks, at the `crowdListAnchor`; Escape or a press outside closes it), the waypoint labels in `LabelLayer`, keyboard picking in `WaypointLayer` / `ShipLayer` (`pressKeys.ts`: `pressKeys`, and `pressAttributes`, `navigateAttributes` (no state: the galaxy's systems) and `disclosureAttributes` (`aria-expanded` for what opens a list), the one set of button attributes the layers spread) | `src/map`, `routing/route`, `utils/spaceTraders`, `fleet/fleetView`, `fleet/KindDot`, hooks |
| `src/utils/formatNumber.ts` | `formatNumber(n)`: a number in the reader's locale, at most two decimals (the Contracts and Autopilot Model sections) | nothing |
| `src/utils/nonEmpty.ts` | `nonEmpty(s) ?? fallback`: `||`'s "empty string is absent" rule without `||` | nothing |
| `src/utils/eventLog.ts` | Event/anomaly `detail` helpers: the `Detail` type, `typeInWords`, `prettyDetail`, `finiteNumber`, `nonEmptyString`, `formatEventTime` | nothing |
| `src/utils/spaceTraders.ts` | Symbol parsing, countdown formatting | nothing |
| `src/devMap.tsx` | Dev-only harness: a generated system and ships drawn by `SystemCanvas` with a local pick, 100 ships at one gas giant in three kinds of work (`kindOf`); no queries, no operator, no `fetch` | `SystemCanvas`, `map/rand`, `map/shipCrowds` |

### Dependency rules

These hold today. Breaking one is a design change, not a refactor.

1. **`src/map/**` imports nothing outside `src/map/**`.** No React, no hooks, no
   API clients, no components. It is pure math and data, which is what makes it
   testable without a DOM and reusable by a future sector map.
2. **`src/map/systemLayout.ts` knows no sprite metrics.** A body's drawn radius
   arrives as an injected `bodyRadius(node)` callback. Importing `registry.ts`
   here would make the layout depend on the art.
3. **`src/api/**` imports no React and no context.** Credentials are arguments.
4. **Only `main.tsx`, `context/OperatorProvider.tsx` and
   `components/operator/OperatorBadge.tsx` may import `@clerk/clerk-react`.**
   Everything else goes through `useOperator()`. This is what lets a tree with
   no Clerk provider — `dev-map.html`, or a Clerk outage — render as an
   anonymous observer instead of throwing.
5. **Components do not take credentials as props.** The Clerk session is read
   from context at the point of use.
6. **Cache keys come from `hooks/queryKeys.ts`.** Never write an array literal
   into `useQuery` or `invalidateQueries`.

## Invariants

Stated so you can recognise a violation.

**Sprites**

- Every write into a sprite grid lands on **integer** row and column indices.
  `grid[y][7.5] = c` silently sets a string-keyed property on the row array and
  the pixel disappears. Generators using `c = (size - 1) / 2` on an even-sized
  grid must `Math.floor`/`Math.round` before indexing.
- Sprite ids are stable strings: `wp-<WAYPOINT_TYPE>-<variantIndex>`,
  `ship-<family>`, `role-<ROLE>`, `trait-<TRAIT>`. They are referenced by
  `<use href="#id">`, by `SpriteDefs`, and by the `BADGE_LABEL` map — renaming
  one means renaming all three sites at once.
- Every compiled sprite has at least one rect. An all-transparent grid is a bug
  the test suite catches.

**Map geometry**

- **Every position resolves through the layout index by symbol.** Never use
  `nav.route.origin.x/y` or `destination.x/y`: SpaceTraders reports an orbital's
  coordinates as its *parent's*, so coordinate-based rendering draws ships flying
  to the wrong body once orbitals are fanned onto a ring.
- Layout is deterministic: same waypoints in any input order produce the same
  positions. Ring start angles come from the nearest neighbour, falling back to
  `hash32(symbol)` — never from `Math.random`, iteration order, or render count.
- Anything that must measure a fixed number of screen pixels at any zoom goes
  through `screenToLocal(px, scale)`; anything that is an icon goes through
  `iconLocalSize(base, scale)`. A raw pixel value inside the scaled `<g>` is a
  bug.
- `clearance` is room to a neighbour's **drawn edge**, not half the distance to
  its centre. A planet's icon already reaches past the midpoint to its own moons.
- **Distances are compressed, one layout for every map.** `buildSystemLayout` moves each
  waypoint to `rmax·(r/rmax)^0.45` (`COMPRESSION_EXPONENT`, `map/compress.ts`) before bounds and
  fit, on Overview (every system) and the Ship screen's small map alike; there is no flag. So a
  distance on screen is not a distance in the game: every number shown to the operator (the
  course block, "Send a ship here", the Helm) comes from the raw x/y (`distanceUnits`,
  `helmRows`), never from layout positions. The fixture test on X1-PZ26 pins that the farthest
  waypoint and every non-orbital icon fit and that no two non-orbital icons overlap, except pairs
  that are both asteroid family (`ASTEROID`, `ENGINEERED_ASTEROID`, `ASTEROID_BASE`) and pairs
  under 50 real units apart: zoom separates those, no exponent can.

**Pointer handling**

- **Never `setPointerCapture` on the `<svg>` in `pointerdown`.** `click` fires at
  the nearest common ancestor of the down and up targets, so capture delivers
  every waypoint click to the `<svg>`, which reads it as "clicked empty space".
  Capture is taken in `pointermove`, at exactly `CLICK_SUPPRESS_THRESHOLD`, so
  only gestures whose click was going to be discarded ever capture.
- `drag.moved` lives in a ref, not state: the click that ends a gesture is
  dispatched before React has necessarily re-rendered.
- Because capture does not start on press, `pointermove` must keep checking
  `e.buttons === 0` — otherwise a button released off-map leaves the drag stuck
  and the next hover pans.

**Data**

- Three "no data" answers are distinct and must stay distinct:
  `undefined` = the query never ran, `null` = the route answered 404 (the feature
  is not enabled on this deployment) a rejection = it failed. A fourth, `NotStoredError` (`api/client.ts`, an `ApiError` with its status kept: the copy answered 503, a navigation read answered 401 for a visitor), is "nothing stored yet": `QueryState` and the Overview strip show the one muted note "Not stored yet", never the red error and never sign-in text. Rendering any of
  them as the panel's own "none found" line states as fact something nobody
  checked. `components/common/QueryState.tsx` is the one place that decides.
- Cache keys carry no credential. They used to include the pasted game token so
  that changing it could not show the previous agent's ships; the Clerk session
  that replaced it rotates on its own schedule, and keying on a rotating value
  would evict the whole cache several times an hour.
- **automation-service GET requests must stay CORS-simple.** Its public reads
  send no headers at all; adding a blanket custom header (`X-Priority`, say)
  turns them into preflighted requests and needs a matching
  `Access-Control-Allow-Headers` on that service first. `bearer` adds nothing
  for a null token, and `src/api/automationService.test.ts` and
  `src/api/navigationService.test.ts` pin zero headers on every public read. Navigation's public reads are five functions of `navigationService.ts`: `getSystems` (the known-systems list), `getWaypoint`, `getSystemWaypoints`, `getMarket` and `getShipyard` (the stored shipyard read is `getShipyard` with no token): all CORS-simple.

**Types**

- `tsconfig.json` is `strict` plus `noUncheckedIndexedAccess` and
  `exactOptionalPropertyTypes`, the same flags as ts-introspection-client. No
  `any` outside a commented boundary, no `@ts-ignore`, and `@ts-expect-error`
  only with a reason. The real boundary is the JSON body: `unwrap`
  hands back whatever the server sent as the claimed type, and
  nothing validates it. The few other casts (`fleetService.ts` header and survey, `unwrapOrNull`) carry a `Boundary:` comment.
- No hand-written request or response type exists for any of the four backends. Their types are
  generated (`src/generated/<service>.ts`) and re-exported by name from
  `api/agentService.ts`, `api/automationService.ts`, `api/fleetService.ts` and `api/navigationService.ts`.
  Only `ServiceStatus` (in `healthService.ts`) is a UI-side type. The one other exception
  is a call-site parameter type: `automationService.ts` takes numbers for query params the spec types as
  strings, and converts them (ADR 0001).
- `import.meta.env.VITE_*` is declared in `src/vite-env.d.ts`; a new variable
  needs a line there too (see "An env var" below).
- Code indexes arrays and records through `at()`, `lookup()` and `setCell()`
  (`map/sprites/pixel.ts`) where the index is known to be in range, rather than
  asserting with `!`.

**Layout**

- **Routes are hash routes, no router library** (`routing/route.ts`): a section is
  `#/<section>`, a ship `#/ship/<encoded symbol>[/<tab>]` (tab: market, cargo or systems; the Fit › link on the waypoint panel opens `#/ship/<symbol>/systems`; a tab click inside the ship screen stays local and writes no hash), a system `#/system/<encoded symbol>`, the Autopilot section `#/autopilot/<tab>` (status, knobs, model, log: a tab click sets the hash, so Back works); an unknown or empty hash shows Overview and is never rewritten
  (except the one empty-hash replace in `main.tsx`), and `#/autopilot` or an unknown tab shows Status, also unrewritten; navigation sets `location.hash`, never `pushState`. A section
  that has no component yet is disabled in `SectionMenu` (`BUILT_SECTIONS`), never a link; Overview, Fleet, Autopilot and Contracts are built.
  The Ship screen's switcher uses `replaceRoute` (no history entry), Back is `goBack`, which reads the stamp that
  `normalizeHash` and one `hashchange` listener keep in `history.state["ci:nav"]` beside whatever others keep there.
  Never use the route object as an effect dependency (compare its fields).
- **The map's pick is local to its section, and Overview owns it.** `#/overview` and `#/system/<symbol>` render one `OverviewSection`; the pick is one `useState` in `MapScreen`: a ship
  (with a course once a waypoint is clicked after it), a waypoint, or nothing. A click on the
  map and a click on a row of any list (Ships, Waypoints, Activity, Problems) go through the same `nextPick`, so they cannot drift. It is not
  in the hash: a pick never changes the route, and no click on the map leads to another page. Clicking
  empty map or "Deselect" clears it; a pan drag does not. A course is only drawn state: **no
  request is sent until "Fly there"** (`navigate`; for a docked ship `orbit` first, then `navigate`,
  one action that stays "Flying…" throughout, and the course block says "leaves the dock first"),
  and "Fly there" is disabled with its reason in `title` (the first of: `LOG_IN_REASON` signed out, no
  `fleet:control`, another action running; a docked ship has no reason of its own). A course ends when its ship is under way or no longer at
  the waypoint it was set from (a dock or orbit change keeps it). The pick lives while the shown system stays: a different system (a hash
  move to another `#/system/<symbol>`) drops it with the filters and the tab, and so does leaving Overview; `#/overview` ↔ `#/system/<same symbol>`
  keeps it. Hiding the right panel (the strip's button) keeps the pick and the tab, draws the map full width and keeps its centre and zoom
  (`refitView`); the choice is a module value (`panelHidden.ts`), held while the page is open and never stored.
- **Buying a ship is the Shipyard tab's alone (the waypoint panel of the map, `#/system/<symbol>`), and `buyGate` is its one rule.** The hash never changes while one is bought, and the tab is only mounted for a waypoint with the SHIPYARD trait: a waypoint with a market too reads the yard on the tab's first open, never before. "Fit ›" opens the ship screen on its Systems tab, so Back returns to the map with the pick lost (the pick is local state), and the ship switcher there drops the tab. A purchase that would leave credits below the knob `credit.reserveFloor` (`RESERVE_FLOOR_KNOB`, one export) is not possible: Buy is disabled, labelled "Below the cash floor", and a visible line says by how much; with the knob at 0 the rule never fires. The floor and the credits are read with `status === "success"` or not at all: a pending, failed (even one holding old data), disabled or absent read disables Buy with its reason, never a floor of 0. A signed-out visitor gets "Log in to do this" first, on every type; for a signed-in operator a type with no price says "Dock a ship here to see price & buy" before the missing scope. Confirm is gated again on every render. A purchase in flight anywhere disables Buy everywhere (`mutationKey`), and stays pending until the agent was read again, after a failed reply too: a purchase that landed upstream but whose reply failed leaves no stale balance to buy on.
- **The Ship screen's rule is not the scope rule**: a control that cannot apply in the ship's state (docked, in orbit,
  in transit; no market here) is not rendered there (the Helm's Jump… and Warp… too: only for a ship in orbit; the map's ship panel draws them disabled "Not in orbit"), while a control that is only forbidden (no scope, signed out,
  another action running) is rendered disabled with the reason in `title`.
- **A visitor reads every screen; every control that changes something is drawn disabled** (meta#199). Reads of the stored copy, the automation reads (Evaluate and the contract decisions included) and the navigation reads send no `Authorization` header (navigation keeps today's rule: the token when signed in, none for a visitor; a visitor's miss is a 401 shown as "Not stored yet"). A control is a write call site of `src/api/*.ts` (POST, PUT, PATCH, DELETE); signed out it is drawn disabled with `LOG_IN_REASON`, signed in without the scope with that scope's reason. `src/controls.test.tsx` enumerates the write call sites from the source and fails for one with no entry; `src/visitorTraffic.test.tsx` mounts every screen signed out for ten minutes of fake time and allows only GET, no `forceRefresh`, only the named public read paths, no old live agent route and no fleet-service read. Both run on the fake backend in `src/testing/visitorWorld.tsx`.
- **The section cell scrolls its section.** `Frame.css` gives the section a definite
  height (grid row `minmax(34rem, 1fr)`); a section must not set `height: 100%`
  itself, or the map's `useElementSize` can measure 0. `#root` scrolls only below
  the frame's 720px minimum. The frame has no toggle panel and no overlay: its grid rows are the band, the stats and the stage
  (`lcars-frame__stage`) that holds the section cell, and a section is the whole area right of the menu.
- **Band menus share `BandMenu`**: services, autopilot and operator. A disclosure, not an ARIA
  menu (no `role="menu"`, no `aria-haspopup`); popover z-index 600, below the alerts (1000). Arm… and Go live… close the menu and open a native `<dialog>` that
  is a sibling of the menu, never inside the popover; its open state follows the `close` event.
- **`arm` is never called without a mode the user chose or the status reports**: Arm… preselects
  Shadow, Go live… Live, Resume re-arms in the status's mode (and is not offered when it is null).
  Arming live starts unattended spending.
- **The Knobs tab never unmounts a `KnobRow`.** All three classes stay in the DOM and the inactive ones are `hidden`, because
  a switch that unmounted a row would drop an unsaved draft. Editing needs `planner:advise`; its controls render disabled with the reason in
  `title` (signed out: "Log in to do this", or no scope), never hidden. A knob the group map (`knobCatalogue.ts`) does not know is shown under "Other",
  never dropped: the test for it is red when the fallback goes. **Replan now** is the second `planner:advise` mutation: a 404 means the
  deployment has no fleet scheduler and is alerted, nothing is invalidated (the server only sets a flag), no confirmation.
- **Where a contract belongs is one rule, `contractGroups(contracts, now)`**, read by the Contracts section, its title strip, the menu's count (`useContractGroups`) and the Ship screen's Deliver list (`shipDetail/CargoList.tsx`, `contractGroups(contracts, useNow()).running`), so they cannot disagree; do not classify a contract anywhere else. Deliver lists only running contracts, and its Confirm is enabled only while the picked contract is still in that list, so a deadline that passes in an open row cannot be sent (meta#225). The clock is `useNow` (one shared interval): a running contract leaves Now, and the count, when the clock passes its deadline, with no new data. A visitor reads the list like everyone (the copy is public); the copy answering 503 is "Not stored yet". A failed read is the error, never the old list and never 0. **Accept anyway** (meta#193) is the press for a contract the autopilot passed over: one `POST` per press, disabled while any contract action runs (a click past that is refused while the hand-accept mutation, keyed `contractHandAccept`, is in flight; the pending press and a "press not confirmed yet" (the decisions not read successfully since it started, so a failed refetch cannot re-enable the old row) the pending press is read from the mutation cache with `useMutationState`; the pressed contract is held by `hooks/pressGuard.ts` (a module value, not the cache: it survives a remount and the cache gc) from the click until, after the press settled, a decisions read that STARTED after the settle (`refetchQueries` cancels an older one) has answered with a list; the press stays pending until the decisions, contracts, agent and ship tasks are read again, so a stale `acceptable` row never re-enables it; a decision row of any status keeps the direct agent-service Accept off: an `accepted` row shows a disabled Accept "Accepted; the list is refreshing"), without `fleet:control`, and when the row is not acceptable (`notAcceptableReason` in words as `title`); after a press the decisions, contracts, agent and ship tasks are read again, a 409/502/503 alerts the reason and reads the list again; the decisions read is public and always sent. **Accept** and **Fulfill** are gated alike: both rendered disabled while either runs, signed out and without `fleet:control` (the reason in `title`), Fulfill also until every deliver term is complete (a null `deliver` counts as delivered, "Deliver all required cargo first"); one click, no confirmation (Accept spends nothing). The contracts read is the complete list: agent-service walks the upstream pages (meta#223), the bare page plus at most 50 pages of 20 (about 1000 contracts; agent-service `src/gateway/client.ts`, `MAX_CONTRACT_PAGES` and `CONTRACTS_PAGE_SIZE`). An agent beyond that cap gets an error (502), never a partial list, so History shows the read's error state; it carries no wording about completeness.
- **Overview shows only what its reads answered.** The strip's credits per hour, average and open problems are `useAutopilotFacts`, the same hook as the autopilot menu, and read "—" unless their read is `success` with data: a pending or failed read (a failed refetch after an answer included) is never a 0 and never "None". The strip's average is the mean of the rollups that read returned (the default 10), not the Status chart's 20. The counts of open problems on the strip, the Problems tab and the Status tab are one number (`openProblemCount`). "No task" in Activity is only a ship missing from an answered all-ships task read, or that read answering 404; a pending or failed read is "Task unknown" for every ship. The map shows the galaxy (`#/overview` after the start decision) or one system (see the Overview row for the start rule; a position or type that is null or missing is not placed, never drawn at 0,0). Mounting it issues the reads the two old sections issued and no more (one all-ships task read, the autopilot status (the hand-control lock reads it), the ships, the agent (the home ring), the metrics and the digest), plus the new ones: the known-systems list (`GET /api/navigation/v1/systems`, store-only, public, no headers, staleTime 60 s, no retry, no poll, no refetch on focus), the shown system's waypoints and ONE waypoint read per distinct system a ship is in (`useShipSystemWaypointReads`, `retry: false`; never for a system with no ship of ours, never from a click, row, zoom or pan, never `.../waypoints/refresh`). When such a read answers for a system the list holds as not charted, the list is invalidated once per system (a module guard, no loop), and no request that spends before "Fly there".
- A `Panel` is a bracket (thick left edge, thin top line, title in the line); a
  filled title bar is only for open problems (red) and "not at default" (yellow).
  Every `ACCENTS` value needs a `lcars-accent-*` class in `Panel.css`.

## Critical sequences

**Provider nesting in `main.tsx`** — the order is load-bearing:

```
ClerkProvider            → OperatorProvider needs Clerk's useAuth
  OperatorProvider       → query hooks read the session + scopes from here
    QueryClientProvider  → everything below issues queries
      AlertProvider      → mutations push alerts from anywhere below
        App
```

`dev-map.html` (`src/devMap.tsx`) mounts none of them: it renders `SystemCanvas`
with generated props and no Clerk instance.

**Map paint order** inside the scaled `<g>` — SVG has no `z-index`, so document
order *is* stacking order:

```
OrbitRingLayer → TransitPathLayer → CourseLayer → WaypointLayer → ShipLayer → CrowdLayer → LabelLayer
```

Waypoint labels last so they land on top of every icon; ships after waypoints because an
in-transit ship passing over a body is meant to take the click. A ship's name chip is part of
its `ShipLayer` group, not of `LabelLayer`, so a click on the chip picks the ship (whatever
is drawn on top takes the click: the chip over a waypoint picks the ship), except the picked ship's chip on a crowd's
ring, which takes no pointer events (`pointerEvents: "none"` in `ShipLayer`, only there): its full name can lie over a
neighbour, and a click on it goes to whatever is under it.

**A mutation, in order:** call the service with both credentials → on success
invalidate every key whose data the write could have changed → on error
`pushAlert` (the ship purchase also re-reads on error, below: its reply can fail after the purchase landed; so does a docked ship's orbit-first `navigate`, whose orbit may have landed before the navigate failed). Getting the invalidation set wrong is silent: the panel just shows
stale numbers. Ship actions run through `useShipActions` for the Ship screen and Overview's map; the sets are:

| Mutation | Invalidates |
| --- | --- |
| Any ship action | `ships` (the ship carries its cooldown and cargo) |
| `navigate` that orbits first (docked ship), on error | the same: the orbit may have landed |
| Refuel, sell, purchase cargo, jump (one antimatter; the cost alert comes from the hook) | the above plus `agent` |
| Install / remove a mount or module (`useShipActions`), on success and on error (the call may have gone through) | `ships`, `agent`; no yard read, no `forceRefresh` (the success alert shows `transaction.totalPrice`) |
| Jettison (`useShipActions`, `CargoList` row: units default to the whole stack, an inline Confirm saying the goods are lost) | `ships` (the cargo comes from the re-read copy; no game read) |
| Negotiate contract (`NegotiateButton`) | the answered offer is appended to `contracts`, then `contracts` is re-read; no game read. A hand-negotiated offer is an ordinary offer: in live mode the autopilot may accept or decline it on its next idle tick |
| Ship purchase (`ShipyardTab`, not a ship action) | `ships`, `agent`, `shipyard` of that yard, awaited on success and on error: the mutation is pending until they are refetched |
| Contract accept / fulfil (`ContractsSection`) | `contracts`, `agent` |
| Contract Accept anyway (`ContractsSection`), success | `contractDecisions`, `contracts`, `agent`, `shipTasks`; on error `contractDecisions`, `contracts`, `agent` |
| Contract deliver | `ships`, `contracts` |
| Autopilot arm / pause / abort (Resume is an arm) | `autopilotStatus` |
| Take manual control / Back to autopilot (`ManualControlButton`), Release (`PinMark`) | `shipTasks` |
| Fleet group batch (`useFleetBatch`), once after the last call, only if a write was attempted | take / back / pin / unpin: `shipTasks`; set course: `ships` |
| Knob set | `knobs`, `autopilotEvents` (a save is logged as an event), `plannerModel` (a prior edit changes what the planner believes) |
| Replan now | none: the server only sets a flag and replans after `replan.debounceSeconds`; the polls pick it up |

## What is effectively public

Changing any of these needs a change somewhere else, usually outside this file's
line of sight.

| Identifier | Who else depends on it |
| --- | --- |
| `Authorization: Bearer <Clerk session>` | agent-, navigation-, fleet-, automation-service — and st-gateway, which they forward it to for the priority queue |
| Scope string `fleet:control` | automation-service verifies it; it must be in the Clerk user's `public_metadata` |
| Health paths `/api/<service>/health` (unversioned) | Each backend serves these specifically so CloudFront's path routing can tell the origins apart on one domain |
| `VITE_*` env var names | `.env.example` **and** `.github/workflows/deploy.yml` — they are baked in at build time, so a variable missing from the workflow ships a localhost URL to production. That is exactly how the "VITE_CLERK_PUBLISHABLE_KEY is not set" build reached every visitor. |
| Sprite ids and `BADGE_LABEL` keys | `SpriteDefs`, `WaypointLayer`, `ShipLayer`, the tooltip |
| `lcars-*` class names | The CSS files, and `.lcars-map__waypoint` / `.lcars-map__ship` are what any DOM smoke test selects |

**Backend response shapes this app reads.** All of them are the upstream
SpaceTraders shape passed through, except automation-service's:

| Route | Shape read |
| --- | --- |
| `GET /agent` | `{ symbol, credits, startingFaction, shipCount, headquarters }` — flat, not `{ data }` |
| `GET /ships` | a bare array of ships |
| `GET /contracts` | a bare array |
| `GET /systems/:id/waypoints` | `{ data: [...] }` |
| `POST /ships/:s/survey` | `{ data: { surveys: [...] } }` |
| `POST /ships/:s/refuel` | `{ data: { transaction: { units } } }` |
| `GET /autopilot/status` | `{ status, mode }` |
| `GET /autopilot/ships` | `{ tasks: [{ shipSymbol, taskKind, phase }] }`, ordered by ship symbol, a ship with no task absent; or 404 without a fleet scheduler (the spec does not declare it). The one task read the app makes |
| `GET /autopilot/ships/:s` | `{ task: { taskKind, phase } }`, or 404; still served, no longer called by the app |
| `GET /autopilot/contracts` | `{ contracts: [{ contractId, status: declined\|accepted, payment, expectedCost, expectedProfit (null: unworkable), reason, acceptBy, acceptable, notAcceptableReason, operatorAccepted, waiting }] }`; public (no header), or 404 |
| `POST /autopilot/contracts/:id/accept` | `{ contractId, status, operatorAccepted, gameCall }`; 409 `expired`/`not-workable`/`contracts-off`/`refused`/`outcome-pending`/`busy` (more than two presses waiting; no game call), 502 `outcome-unknown`, 503 |
| `GET /planner/evaluation?ships=A,B` | `{ evaluations: [{ shipSymbol, status, pinnedKind, current, options: [{ kind, target, creditsPerHour, differencePercent }] }] }`, at most 100 ships, public (no header); sent only by the Evaluate button |
| `POST /autopilot/ships/:s/pin`, `/unpin` | the ship's task; pin body `{ kind: "mining" \| "contract" \| "scout" }`; the task read also carries `pinnedKind` |
| `GET /planner/knobs` | `{ knobs: [{ name, value, min, max, default, class, description }] }` |
| `PUT /planner/knobs/:name` | `{ knob }` |
| `GET /metrics/context` | `{ rollups: [{ creditsPerHour, windowEnd }], events: [{ id, type, occurredAt, detail }] }`, or 404 |
| `GET /anomalies/digest` | `{ anomalies: [{ id, type, dedupeKey, detectedAt, detail, deliveredAt, deliveryAttempts }], events: [...] }`, or 404; open problems = distinct `dedupeKey` |
| `GET /autopilot/events` | `{ events: [{ id, type, occurredAt, detail }] }`, newest first, `limit` a string (default 100, cap 1000) |
| `POST /planner/replan` | `{ requested: true }`, or 404 when the service has no fleet scheduler |
| `GET /planner/model` | `{ model: { provenance: { fuel, overhead, speed, creditsPerCycle: "measured" \| "prior", ... }, ... } }`, always served; the client returns `.model` |
| any error | agent/nav/fleet: `{ error }` or `{ message }`. automation-service: `{ error: { message } }`. `client.ts` handles both. |

## Domain facts that are not obvious from the code

- **Orbitals share their parent's coordinates exactly.** This is the single fact
  the whole map design exists to work around.
- `orbits` is server data and is not guaranteed acyclic. `buildSystemLayout`
  keeps a `visited` set and drops any cycle members at their raw position rather
  than recursing forever or losing them off the map.
- The `WaypointType` enum has **14** values; all 14 have a sprite and a base
  size. An unknown type falls back to `wp-UNKNOWN-0`.
- There are **16** ship frames, collapsed here to 5 silhouette families. An
  unknown frame renders as `utility`.
- A 404 from `GET /autopilot/ships` means "automation-service has no fleet scheduler", so no ship has a task: every
  ship reads "No task", a normal state, not an error. A ship missing from a 200 answer has no task either. Metrics and
  anomaly routes 404 for a different normal reason: the operator never enabled that scheduler.
- `POST /planner/replan` and `GET /autopilot/ships` exist only when automation-service has a fleet scheduler (mining configured); a 404 is
  "this deployment has none", not an error.
- `POST /refuel` succeeds with `transaction.units === 0` when the tank is already
  full **or** the ship has no fuel tank at all. Both are reported as info, not
  errors.
- Surveys carry an `expiration` and a `signature`, are issued to one ship at one
  waypoint, and live only in the query cache (`queryKeys.surveys`) — reloading loses them.
- Clerk session tokens are short-lived. Always call `getToken()` per request;
  never cache one in a module.

## Testing

vitest under **jsdom** with `@testing-library/react`. Everything matching
`src/**/*.test.{ts,tsx}` runs; `restoreMocks: true` is on.

Two levels:

- **Pure modules** — `map/viewport`, `map/compress`, `map/systemLayout` (and its X1-PZ26 fixture test), `map/sprites`,
  `components/system/pick`, `components/fleet/fleetView`, `components/autopilot/knobCatalogue`, `components/autopilot/openProblems`, `components/autopilot/eventLine`, `components/autopilot/eventGroups`, `components/autopilot/anomalyWording`, `components/overview/activityView`, `components/overview/problemCards`, `components/overview/mapSystem`, `components/overview/pickTargets`, `components/overview/systemRows`, `map/galaxyLayout`, `map/galaxyShips`, `components/contracts/contractView`, `components/shipyard/buyGate`, `components/shipyard/yard`, `api/client`, `api/healthService`. No DOM needed;
  they simply run under jsdom too.
- **Hooks and small components** — `context/OperatorContext`,
  `hooks/useShipActions`, `hooks/useCountdown`, `hooks/useNow`, `hooks/useMapViewport` (zoom-out past the fit), `hooks/shipTaskReads` (the one all-ships task request per poll, counted over HTTP with Fleet and Overview mounted, and what each ship reads for an answer, a 404 and a failed read), `components/autopilot/useAutopilotFacts`, `components/knobs/KnobRow`,
  `components/common/QueryState`, `components/common/BandMenu`, `components/autopilot/AutopilotButton`,
  `components/layout/SystemStatus`, `components/operator/OperatorBadge` (Clerk's hooks replaced with `vi.mock`), and two whole-app tests on the fake backend `testing/visitorWorld.tsx` (meta#199): `controls.test.tsx` (every write call site of `src/api/*.ts`, read from the source, has a control a visitor sees disabled with "Log in to do this"; a click sends nothing; a new write call site with no entry fails) and `visitorTraffic.test.tsx` (every screen signed out for ten minutes of fake time: only GET, no `forceRefresh`, only the named public read paths and health probes, no old live agent route, no fleet-service read). `renderHook` and
  `render` from testing-library.

The map is tested through `SystemCanvas` (`map/SystemCanvas.test.tsx`: marks, rings, course, transit line, keyboard, hidden types, the view on a map pick and a panel pick and on a resize; the Ship screen map's line in `ship/ShipMiniMap.test.tsx`), `WaypointTrade` (`map/WaypointTrade.test.tsx`: the market), the waypoint panel's tabs (`system/WaypointPanel.test.tsx`: which tab row, when the yard is read, what a toggle and a pick keep, a purchase that outlives the pick, the Fit › links), the Shipyard tab (`shipyard/ShipyardTab.test.tsx`: the Buy-ship spend, step by step, with its services spied; the reserve-floor boundary, every unread floor or credits read, the confirmation that survives or closes, the guards), Overview (`overview/OverviewSection.test.tsx`: the strip's parity with the autopilot menu, "—" for an unanswered read, pick in place, which system, both routes, the four tabs, the rows that pick, hide and show; `overview/OverviewSection.test.tsx` also pins the galaxy level, the start decision, Back to galaxy, zoom-out past the fit and the request counts; `overview/OverviewSection.map.test.tsx`: the three panel states, the course, that nothing is sent before "Fly there", the filters). The Ship section is pinned by `ship/ShipSection.test.tsx` (one test per mutation in its state); the Autopilot section by `autopilot/AutopilotSection.test.tsx` (every tab, Replan now) and `autopilot/KnobsTab.test.tsx` (knob gating, save, the class switch, the group map and its "Other" fallback); the Contracts section by `contracts/ContractsSection.test.tsx` (accept and fulfill with the services spied, every no-data answer, the classification and the clock, History, the knobs panel); `Frame` is tested for the lit menu block, the running count and the absence of any Panels group (`layout/Frame.test.tsx`, with `OverviewSection`, `AutopilotSection`, `ContractsSection` and Clerk replaced); the autopilot button's reads and writes are tested with spied `automationService` methods.
The manual level above the suite is `/dev-map.html`.

### Traps in this harness

- **jsdom has no `ResizeObserver`.** `useElementSize` uses it, so anything that
  renders a map needs a stub before it will mount at all: call `installMapSize()` in
  `beforeEach` and `uninstallMapSize()` in `afterEach` (`src/testing/mapSize.ts`; it also
  gives every element a size, because jsdom measures 0).
- jsdom *does* provide `requestAnimationFrame` and `AbortSignal.timeout`.
- **jsdom has no `HTMLDialogElement.showModal`** and hides a `<dialog>` without `open`. A test of
  `ArmDialog` assigns `showModal` (sets `open`) and `close` (removes it, dispatches `close`) on
  the prototype and puts the originals back afterwards.
- Only `hooks/shipTaskReads.test.tsx` depends on the real clock: its row tests wait for a stubbed fetch that answers after 100 ms of real time (a pending read says "Task unknown" too, so they wait for the answer, then assert), while its request-count test fakes every timer and advances one second at a time. Nothing else does. If you add tests for `useCountdown` or
  `useAnimationClock`, use `vi.useFakeTimers()` — a 1s interval and a real clock
  is the obvious way to introduce the suite's first flake. A test that moves the shared clock
  (`useNow`, the Contracts section) fakes only what it needs: `vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] })`,
  then `await act(() => vi.advanceTimersByTimeAsync(ms))`; plain fake timers also fake the `setTimeout` TanStack Query and
  `findBy*` wait on, and the test hangs.
- A regression test must fail against the pre-fix code. Verify it by temporarily
  restoring the old behaviour, not by assuming.

## Extending each moving part

**A backend call** → add one function to the matching `src/api/*Service.ts`. Call the
generated client through `unwrap` (spread `bearer(authToken)` for a token; add nothing to a public read, see the
CORS-simple invariant). Never call `fetch` from a component.

**A query** → add its key to `hooks/queryKeys.ts`, then the hook to
`hooks/queries.ts` with a named `*_POLL_MS` constant. Every read is public: send no
token (navigation reads take the optional token and wait for `isLoaded`).

**A waypoint type** → a variant list in `WAYPOINT_VARIANTS` and a size in
`WAYPOINT_BASE_SIZE` (`sprites/registry.ts`), plus `MAJOR_TYPES` if it should
keep its label below 2× zoom. Add the type to `WAYPOINT_TYPES` in
`sprites/pixel.test.ts`.

**A ship frame** → one line in `FRAME_FAMILY` (`sprites/ships.ts`) and the frame
in `FRAMES` in the test. Only add a family if the silhouette genuinely differs.

**A ship type** (one the yards sell) → one line in `TYPE_FRAME` (`sprites/ships.ts`), the frame it is built on; it feeds the same `FRAME_FAMILY`, there is no second family map.

**A badge** → a 5×5 glyph, a colour, **and** a `BADGE_LABEL` entry. A glyph with
no label is unreadable by design.

**A map layer** → the geometry goes in a pure module under `src/map/`, the
drawing in a thin component under `components/map/layers/`. Counter-scale every
size, and insert it in the paint order deliberately. A layer that is clickable takes
`onSelect` and wears `role="button"`, `tabIndex`, an `aria-label` and `pressAttributes` (`pressKeys.ts`), and is
static (none of those) without it; a layer whose press opens something (`CrowdLayer`: `onOpen`) wears
`disclosureAttributes`, which says `aria-expanded` in place of `aria-pressed`.

**An env var** → `api/config.ts`, `src/vite-env.d.ts`, `.env.example`, **and**
`.github/workflows/deploy.yml`. Missing the workflow is a production bug; missing
the `.d.ts` is a type error.

---

**This file is updated in the same PR as the change it describes.** A dependency
rule, invariant or sequence that no longer holds is worse than none at all,
because the next reader will trust it.

## Agent skills (heinzelwerk)

- **Precedence**: for heinzelwerk team work, these pointers override any other agent-skills block in this file.
- **Issue tracker**: GitHub issues, one tracker for the workspace in V-M-Pioneer-Trading/meta. See `docs/agents/heinzelwerk/issue-tracker.md` before creating, reading, or labelling issues.
- **Triage labels**: the five canonical labels, defined in meta only. See `docs/agents/heinzelwerk/triage-labels.md` before applying any label.
- **Domain docs**: multi-context workspace, one context per repo; map in `../meta/GLOSSARY-MAP.md`. Read `docs/agents/heinzelwerk/domain.md` before exploring code or naming anything.
- **Team rules**: read `docs/agents/heinzelwerk/team.md` before any team task.
- **Out of scope**: see `../meta/docs/agents/heinzelwerk/out-of-scope.md` before proposing or triaging discovered work.
- **Repo map**: see `docs/agents/heinzelwerk/repo-map.md` when locating code.
- **Design system**: read `docs/agents/heinzelwerk/design.md` before building or reviewing any UI.
- **Learnings**: read `../meta/docs/agents/heinzelwerk/learnings.md` before starting any task.
- **Sibling paths** (workspace mode only): `../<repo>/…` above is relative to this repo's main checkout, i.e. the workspace folder. From a task worktree (`.claude/worktrees/<x>`), resolve it as `$(cd "$(git rev-parse --git-common-dir)/../.." && pwd)/<repo>/…`.
