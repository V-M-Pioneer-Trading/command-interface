# Repo map: V-M-Pioneer-Trading/command-interface
Verified against 562e1303 2026-10-29.

## Purpose
- LCARS-styled React/Vite SPA: one-system live map plus operator controls; no server of its own; static files on S3 behind CloudFront (`README.md:1-8`, `package.json:5`).

## Layout
- `src/main.tsx` root render, provider nesting, missing-Clerk-key screen; `src/App.tsx` renders `Frame` only (`src/App.tsx:8-10`); `Frame` (`src/components/layout/Frame.tsx`) is the LCARS frame; the hash route (`src/routing/route.ts`) decides the lit menu block, and the section cell is `SectionCell` (`src/components/layout/SectionCell.tsx`): `FleetSection` (`src/components/fleet/FleetSection.tsx`, rules in `fleetView.ts`) for `#/fleet`, `ShipSection` (`src/components/ship/ShipSection.tsx`, three columns: `Helm.tsx`, `ShipBay.tsx`, `ShipRight.tsx`; pure rules in `helmRows.ts` and `blueprint.ts`) for `#/ship/<symbol>`, `SystemSection` (`src/components/system/SystemSection.tsx`; panels `ListPanel.tsx`, `ShipPanel.tsx`, `WaypointPanel.tsx`; the pick rule in the pure `pick.ts`) for `#/system/<symbol>`, `AutopilotSection` (`src/components/autopilot/AutopilotSection.tsx`; one tab at a time: `StatusTab.tsx`, `KnobsTab.tsx`, `ModelTab.tsx`, `LogTab.tsx`; pure rules `knobCatalogue.ts`, `openProblems.ts`, `planRows.ts`) for `#/autopilot/<tab>`, else `Overview` (`src/components/layout/Overview.tsx`); Overview, Fleet and Autopilot are the built sections (`BUILT_SECTIONS`), the ship and system pages are reached by links (`shipHref`, `systemHref`), and an autopilot tab is a link too (`autopilotHref`). Module table: `CLAUDE.md:40-105`.
- `src/api/` one function per backend route (`agentService.ts`, `navigationService.ts`, `fleetService.ts`, `src/api/automationService.ts`, `src/api/healthService.ts`); shared `ApiError`/`errorMessage` in `src/api/client.ts:2-35`, `serviceClient`/`bearer`/`unwrap`/`unwrapOrNull` in `src/api/serviceClient.ts:16-81`; env → URLs `src/api/config.ts:3-13`; types generated into `src/generated/*.ts`, none hand-written.
- `src/context/` Operator (Clerk identity + scopes), Alert (toasts), Selection (selected ship) (`src/context/OperatorContext.ts:26-54`, `src/context/AlertProvider.tsx:20-24`).
- `src/hooks/` every query hook and poll interval `src/hooks/queries.ts:12-24`; every cache key `src/hooks/queryKeys.ts:24-45`; every ship action (both its callers, Overview's panel and the Ship section) `useShipActions` (`src/hooks/useShipActions.ts`); map viewport binding `src/hooks/useMapViewport.ts`.
- `src/map/` pure layout/viewport/sprite math (distance compression `compress.ts`, layout and fit `systemLayout.ts`, the recorded X1-PZ26 fixture `x1Pz26.fixture.ts`), non-test code imports nothing outside `src/map/` (`CLAUDE.md:111-113`; holds, verified 2026-12-10 @ a0bb272c: `grep -rhoE 'from "[^"]+"' src/map` finds only relative imports inside `src/map`, plus `vitest` in the six `*.test.ts`).
- `src/components/<area>/` panels + co-located CSS (`src/components/fleet/`: `FleetList` is Overview's ship list, `FleetSection` the Fleet page; `src/components/map/`: `SystemCanvas` is the one map, `SystemMap` Overview's with its popovers; `src/components/system/`: the System section); shared pieces in `src/components/common/` (`src/components/common/Panel.tsx`, `src/components/common/PillButton.tsx`, `src/components/common/QueryState.tsx`, `src/components/common/StatusPill.tsx`, `src/components/common/JoinedButtons.tsx`, `src/components/common/BandMenu.tsx`). The band's controls: `src/components/layout/BandControls.tsx` renders `SystemStatus`, `src/components/autopilot/AutopilotButton.tsx` (with `ArmDialog.tsx`, `autopilotView.ts`) and `src/components/operator/OperatorBadge.tsx`. Design rules: `docs/agents/heinzelwerk/design.md`.
- `src/styles/` tokens `src/styles/theme.css:1-55`, fonts `src/styles/fonts.css:1-15`, globals `src/styles/global.css:1-52`.
- `src/testing/mapSize.ts`: `installMapSize` / `uninstallMapSize`, the test stub that gives jsdom a `ResizeObserver` and a size so a map mounts (`CLAUDE.md:394-397`).
- `src/devMap.tsx` + `dev-map.html`: dev-only map harness with stubbed fetch and operator, never bundled (`README.md:122-129`, `CLAUDE.md:12,21`).
- `lcars-reference-files/`: vendored LCARS kit, reference only, eslint-ignored (`eslint.config.mjs:6`, `README.md:364-368`).

## Entry points and auth
- Provider order Clerk > Operator > QueryClient > Alert > App, load-bearing (`src/main.tsx:49-65`, `CLAUDE.md:274-285`).
- Empty `VITE_CLERK_PUBLISHABLE_KEY` renders a setup screen instead of the app (`src/main.tsx:32-47`).
- No login wall: the whole dashboard renders signed out (`src/App.tsx:3-7`).
- Sign-in: the "Log in" block starts the Clerk Google OAuth redirect (`src/components/operator/OperatorBadge.tsx:72-91`).
- One credential: `Authorization: Bearer <Clerk getToken()>`, sent only when a token exists (`src/api/serviceClient.ts:39-41`, `src/api/automationService.ts:43-45`). Game token never in the browser; st-gateway injects it (`src/api/serviceClient.ts:31-37`).
- Scopes decoded client-side from the session token without a signature check, re-read every 60 s and on focus/visibility (`src/context/OperatorContext.ts:7-11,56-71`, `src/context/OperatorProvider.tsx:6,39-45`). `fleet:control`, `planner:advise` (`src/context/OperatorContext.ts:26-27`).

## Reads without sign-in
- Gated (signed-in only) via `useGatedQuery`: agent, ships, contracts, cooldown, cargo (`src/hooks/queries.ts:54-67,80-141`).
- Ungated: health poll, system waypoints, market, all automation reads (status, ship task, metrics, anomalies, knobs, planner model) (`src/hooks/queries.ts:72-78,110-120,143-251`); the Fleet section reads every ship's task with one GET per ship every 5 s (`useShipTaskReads`, `src/hooks/queries.ts:200-206`), and so does the Autopilot section's Status tab (only while that tab shows); the Log tab reads the 200 newest events every 15 s (`useAutopilotEventsQuery`, `src/hooks/queries.ts:229`, only while that tab shows). `WaypointTrade` (Overview's popover and the System section's waypoint panel) loads market and shipyard with no token (`src/components/map/WaypointTrade.tsx:51,63`); the System section reads the waypoint list with no token too.

## Money / spend paths (UI → call; `fleet:control` unless noted)
- Buy ship: "Buy" → "Confirm (Ncr)" → `agentService.purchaseShip` (`src/components/map/WaypointTrade.tsx:34-42,113-137`, shared by Overview's popover and the System section's waypoint panel).
- Buy cargo: MarketList "Confirm (Ncr)" → `purchaseCargo` (`src/components/shipDetail/MarketList.tsx:64-74`, `src/hooks/useShipActions.ts:104-106`); sell via CargoList → `agentService.sell` (`src/hooks/useShipActions.ts:101-103`, `src/components/shipDetail/ShipDetailPanel.tsx:148`).
- Navigate (fuel) `src/hooks/useShipActions.ts:81-83`, refuel (credits) `:84-87,116-123`, extract `:88-93`, deliver `:107-109`; the Ship section reaches the same actions (`src/components/ship/ShipScreen.tsx`, `src/components/ship/ShipBay.tsx`, `src/components/ship/Helm.tsx`), and so does the System section's "Fly there" (`navigate`, `src/components/system/ShipPanel.tsx:111-116`) and its Docked / Orbit switch (`:85-94`); a course drawn on the map sends nothing.
- Contract accept / fulfill (payout) `src/components/contracts/ContractsPanel.tsx:78-87`.
- Autopilot arm, no default mode: Arm… opens the dialog on Shadow, Go live… on Live, Resume re-arms in the status's mode (`src/components/autopilot/AutopilotButton.tsx:25-58,98-121`, `src/components/autopilot/ArmDialog.tsx`).
- Knob set and Replan now need `planner:advise`, not `fleet:control` (`src/components/autopilot/KnobsTab.tsx:125-136,140`, `src/components/autopilot/AutopilotSection.tsx:33-39,62`); neither asks for a confirmation.
- Controls render disabled, not hidden (`src/components/autopilot/AutopilotButton.tsx:96,145`).

## Calls (all from `src/api/`)
- agent-service: GET `/current-agent`, `/agent`, `/ships`, `/ships/:s`, `/contracts`, `/contracts/:id`; POST `/contracts/:id/{accept,fulfill}`, `/ships/:s/{purchase,sell}`, `/ships/purchase` (`src/api/agentService.ts:17-49`).
- navigation-service: GET `/waypoints/:sym`, `/systems/:id/waypoints`, `/waypoints/:sym/{market,shipyard}`; generated client since meta#173; token optional, an anonymous call sends no headers (`src/api/navigationService.ts:22-24,30-54`).
- fleet-service: POST `/ships/:s/{orbit,dock,navigate,extract,extract/survey,survey,refuel,transfer}`, `/contracts/:id/deliver`; PATCH `/ships/:s/nav`; GET `/ships/:s/{cooldown,cargo}` (`src/api/fleetService.ts:21-78`).
- automation-service: GET `/autopilot/status`, `/autopilot/ships/:s` (404 = unmanaged), `/metrics/context`, `/anomalies/digest` (404 = not enabled), `/planner/knobs`, `/planner/model`, `/autopilot/events` (`limit`, 200 asked); POST `/autopilot/{arm,pause,abort}`, `/planner/replan` (404 = no fleet scheduler); PUT `/planner/knobs/:name` (`src/api/automationService.ts:60-121`).
- Health only: `<origin>/api/{agent,navigation,fleet,automation,auth,st-gateway}/health`, ai-service bare `/health`; 5 s timeout; on an https page non-https targets are dropped (`src/api/healthService.ts:33-54,69-77,90-99`).
- Called by: nothing, it is a static SPA with no server (`README.md:7-8`). Port 3000 is the backends' default CORS origin (`vite.config.js:6-9`; e.g. `../automation-service/src/config.ts:193`).

## Persistence
- None: no localStorage / sessionStorage / indexedDB / cookie in `src` (verified 2026-10-29 @ 562e1303: grep 0). Surveys memory-only, lost on reload (`CLAUDE.md:368-369`).
- React Query in memory, `retry: 1`, `refetchOnWindowFocus: false` (`src/main.tsx:13-20`).

## Build / run
- `npm run dev` = vite on 3000, `strictPort` (`package.json:8`, `vite.config.js:6-9`); preview config `.claude/launch.json:1-11`.
- `npm test` = `vitest run`, jsdom, `src/**/*.test.{ts,tsx}`, `restoreMocks` (`package.json:11`, `vite.config.js:14-18`). One dir: `npx vitest run src/map` (`CLAUDE.md:20`).
- `typecheck` = `tsc --noEmit` (only type check; esbuild strips types), `lint` = `eslint . --max-warnings 0`, `build`, `preview` (`package.json:9-13`, `CLAUDE.md:17`).
- Env: git-ignored `.env.local`, `.env.*.local` (`.gitignore:20-21`); template `.env.example:1-24`; other `VITE_*` fall back to localhost (`src/api/config.ts:3-13`).
- Node 24 in CI; jsdom 30 needs Node >= 22.22 (`.github/workflows/deploy.yml:41-44,59`).

## CI / deploy
- Workflow "Deploy Website": push main, pull_request (no branch filter), workflow_dispatch (`.github/workflows/deploy.yml:1-11`).
- Workflow `spec-drift.yml`, job `spec-drift`: pull_request, push main, workflow_dispatch; runs `node scripts/openapi-drift.mjs`, no `npm ci` (`.github/workflows/spec-drift.yml:11-39`). Never in `deploy`'s `needs`: a drift blocks the PR merge (required check), it does not stop a deploy of `main`.
- Workflow `openapi-refresh.yml`: daily cron + dispatch, main only; `generate` (read token, `npm run openapi:refresh -- <meta sha>`) → `propose` (write token, fixed branch `openapi-refresh`, one PR, never merged by the workflow). A PR pushed with `GITHUB_TOKEN` starts no checks: a human closes and reopens it (`.github/workflows/openapi-refresh.yml:8,22-23,36-37,84-90,197`). Prerequisite: the Actions setting "Allow GitHub Actions to create and approve pull requests".
- Job `test`: `npm ci` → typecheck → lint (`if: always()`) → test (`if: always()`) (`.github/workflows/deploy.yml:45-82`). Build is not in `test`; it runs in `deploy` (`.github/workflows/deploy.yml:157-158`).
- Job `deploy` (not on PRs, `needs: test`): tip-of-main check → build → assume `command-interface-deploy` → `aws s3 sync ./dist s3://spacetraders-radomskyi-com --delete` → CloudFront invalidation `/*` (`.github/workflows/deploy.yml:84-175`).
- Deploy env: agent/navigation/fleet/automation = `https://spacetraders.radomskyi.com/api/<svc>/v1`; auth/st-gateway bare origin; Clerk key from repo var; `VITE_AI_SERVICE_URL` deliberately absent (`.github/workflows/deploy.yml:98-114`).
- Main-run concurrency group, `cancel-in-progress: false` (`.github/workflows/deploy.yml:32-34`).
- Deploy role trusts `repo:V-M-Pioneer-Trading/command-interface:ref:refs/heads/main` (`mradomsky/infrastructure projects/spacetraders/main.tf`, lines 381-387; verified 2026-10-29 @ 9fae0a1: `gh api repos/mradomsky/infrastructure/contents/projects/spacetraders/main.tf` → line 381 is that trust value).
- `main` protected, required checks `test` and `spec-drift` (the latter since 2026-11-30, meta#174), enforce_admins on (verified 2026-11-30: `gh api repos/V-M-Pioneer-Trading/command-interface/branches/main/protection/required_status_checks/contexts` → `["test","spec-drift"]`).

## Patterns
- Backend call = one function in `src/api/*Service.ts`; no `fetch` outside `src/api/` (`CLAUDE.md:411-413`; holds, verified 2026-11-15 @ 583f2008: grep `fetch(` outside tests hits only `src/api/serviceClient.ts:19`, `src/api/healthService.ts:98`, plus the `devMap.tsx` stub).
- Cache keys only from `src/hooks/queryKeys.ts`, no array literals (`CLAUDE.md:125-126`).
- Signed-in reads via `useGatedQuery`, intervals as named `*_POLL_MS` (`src/hooks/queries.ts:12-24,54-67`).
- Mutation: call with `await getToken()` → invalidate keys (table `CLAUDE.md:302-310`) → `pushAlert` on error (`src/components/autopilot/AutopilotButton.tsx:25-58`).
- `@clerk/clerk-react` imported only by `main.tsx`, `src/context/OperatorProvider.tsx`, `OperatorBadge.tsx` (+1 test) (`CLAUDE.md:118-122`).
- `undefined` / `null` / rejection stay distinct through `QueryState` (`src/components/common/QueryState.tsx:16-61`, `CLAUDE.md:185-189`).
- Toggle panel = 4 edits: `PANEL_ORDER` `src/utils/togglePanelLayout.ts:6`, `PANEL_WIDTH_REM` `:17-19`, `PANEL_LABELS` `:11-13`, branch `src/components/layout/Frame.tsx:74`; CSS width = rem entry (Contracts is the only panel left, `src/components/contracts/ContractsPanel.css:5`).
- New `VITE_*` = 4 edits: `config.ts`, `vite-env.d.ts`, `.env.example`, `.github/workflows/deploy.yml` (`CLAUDE.md:443-445`).
- Shared lint config from release tarball eslint-config v1.1.0 (`package.json:25`, `eslint.config.mjs:1-7`).

## Traps
- Map positions resolve by symbol through the layout index, never route x/y (`CLAUDE.md:147-150`).
- Never `setPointerCapture` in `pointerdown` (`CLAUDE.md:172-176`).
- Sprite grid writes need integer indices (`CLAUDE.md:134-137`).
- automation-service GETs stay CORS-simple: no headers at all when unauthenticated (`src/api/automationService.ts:26-57`).
- `getToken()` per request, never cached (`src/api/automationService.ts:22-24`).
- 404 on ship task / metrics / anomalies is normal (`src/api/automationService.ts:71-87`).
- Refuel `units === 0` = full tank or no tank (`CLAUDE.md:365-367`, `src/hooks/useShipActions.ts:116-123`).
- jsdom lacks `ResizeObserver` and measures every element as 0 x 0: a test that renders a map calls `installMapSize()` first (`src/testing/mapSize.ts`, `CLAUDE.md:394-397`); it also lacks `HTMLDialogElement.showModal`, so `ArmDialog` tests stub it on the prototype (`src/components/autopilot/AutopilotButton.test.tsx`).
- A `VITE_*` missing from .github/workflows/deploy.yml ships a localhost URL to production (`CLAUDE.md:322`); deliberate only for `VITE_AI_SERVICE_URL`, whose localhost health probe https pages drop (`src/api/healthService.ts:69-77`).
- Stale code comments: `accent.ts` says `lcars-accent-*` live in src/styles/theme.css, they live in `src/components/common/Panel.css:45-59` / `src/components/common/PillButton.css:23-46` (`src/components/common/accent.ts:1`); the `unwrap` Boundary comment is circular (`src/api/serviceClient.ts:58-59`); fleet's header comment says "not through `bearer`" though `authHeader` is built from it (`src/api/fleetService.ts:21-22`); `errorMessage`'s comment says "Both are handled" after naming three shapes, ProblemDetail not read (`src/api/client.ts:16`).
