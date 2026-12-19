# Architecture

## Overview

Courtside is a single-page app in React 19 and TypeScript (strict), bundled by Vite. Styles are the plain CSS in `src/styles.css`. All state is in one store (React context + `useReducer` with Immer) and is written to `localStorage` after every change.

```
index.html            Entry page (fonts, icons, #root mount point)
src/main.tsx          Imports CSS and renders <StoreProvider><App/></StoreProvider>
src/store.tsx         The store: state shape, reducer, selectors, boot, saving to localStorage
src/App.tsx           Header, tabs, toasts, the "New version available" bar, open dialogs, keyboard shortcuts
src/views/            One file per screen: Home (team picker, team and backup dialogs), Board, Rotations
                      (serving order view), LiveSet, Roster, SetLibrary, Editor (rotation editor), LineupDialog
src/components/       Court (the court SVG with dragging), AnimCourt (play animation), NInput
src/lib/              Pure helpers the views share: constants and sample data, player/lineup helpers,
                      lineup building, live-set logic, setter target, backups, animation drawing
src/domain/types.ts   Types for everything saved: Team, Player, Lineup, Rotation, LiveSet, Backup
src/engine.ts         Pure volleyball logic: rotations, overlap rules, formations, set calls
src/styles.css        All styles; colors are CSS variables on :root with dark-mode overrides
src/base.css          Safe-area padding for phones
public/               Static files copied as-is (favicon, PWA icons)
tests/                Vitest engine and parity tests, Playwright browser tests, fixtures
vite.config.ts        Base path (/courtside/), React plugin, PWA manifest + service worker config
pwa-assets.config.js  Icon generator config (npm run icons)
.github/workflows/deploy.yml  Build, test and deploy to GitHub Pages on push to main
```

## The engine

`engine.ts` holds pure functions that never touch the DOM or storage, so it's the part to unit-test. It exports `ENG` (court positions per rotation, overlap checks, formations, set-call recommendations, auto-fix), `allP` and `RT` (runtime state for the live set).
- Zones follow volleyball numbering: 1 = right back, 2 = right front, 3 = middle front, 4 = left front, 5 = left back, 6 = middle back.
- Court coordinates run from 0 to 1: `x` from left to right and `y` from the net (0) to the end line (1).
- `tests/parity/` compares it with a frozen copy of the original JavaScript engine (`engine.legacy.js`) on every fixture lineup. Change the engine on purpose? Update the expectations there in the same change.

## State and updates

- `useStore()` returns `{ s, up, get }`. `s` is the current state; `up(d => { ... })` changes it by mutating an Immer draft `d`; `get()` reads the latest state from event listeners.
- `s.db` is everything saved (the `DB` object below), `s.ui` is the screen state (team, lineup, tab, open dialogs), `s.live` is the live set.
- Saving is explicit: call `saveLineup(d, L)` / `saveTeam(d)` (or `persist(d)`) after changing saved data, and `liveSave(d)` after changing the live set. They bump a counter; the provider writes `localStorage` after 250 ms (immediately for the live set, and on `pagehide`).
- Toasts: `toast(d, 'message')`.
- Inputs that save (names, notes, sliders) use `NInput`, which commits on the native `change` event (blur, Enter, slider release), like the original app.
- Animations (the play, the board slide, the auto-fix slide) and drags change SVG attributes directly in effects and pointer listeners, then commit once through `up` on release. React never re-renders mid-drag.
- `RT.liveEff` (who plays which position during the live set) is set while the live view renders and cleared right after its tree.

## Views (tabs)

| Tab | `ui.view` | What it does |
| --- | --- | --- |
| Board | `board` | Per rotation: Serve receive (drag, legality shown live), Rotation base, and Defense (`defenseSpots`, temporary drag + Reset). Rule-problem summary with Fix all, and Edit rotation opens the rotation editor |
| Live set | `live` | Run a match: score, rotate, subs, libero, log, undo. Picking another lineup mid-set (6-2 → 5-1) keeps the set and only changes the formation |
| Roster | `roster` | Players, positions, jersey numbers |
| Set library | `calls` | The team's set-call glossary |

The home screen (team picker) shows when `ui.home` is true.

## Data model

Everything is stored as one JSON object:

```js
DB = {
  v: 1,
  teams:   { [teamId]: Team },
  lineups: { [teamId]: Lineup[] },
  cur:     teamId | null,     // last opened team
  seeded:  bool,              // sample team already added
  savedAt: ISO string
}
```

**Team:** `{ id, name, season, source ('custom' | 'sample' | 'backup'), players[], roster[]?, glossary[], subLimit, createdAt, updatedAt, ... }`
- `players`: `{ id, first, last, jersey, roles: ['S'|'OH'|'M'|'OPP'|'L'|'DS'], backRow, passer, ... }`
- `glossary`: set calls `{ code, desc, roles, row: 'F'|'B', tempo: 1|2|3, x, h, ... }`

**Lineup:** `{ id, name, system ('5-1' etc.), order[6] (player ids in serve order), setters[], swaps[], subs[], liberos[], rotations[6], sort, updatedAt }`
- `rotations[i]`: `{ r, spots: { [playerId]: [x, y] }, calls: { [playerId]: setCode }, libero, lines, note }`

**Live set:** this is stored separately because it's per device and per match:
`{ lu (lineup id), r, serving, us, them, subs, slots[6], tie, partner, plans, log[], hist[] (undo) }`

## Storage keys

| Key | Contents |
| --- | --- |
| `courtside-v1` | The `DB` object: all teams and lineups |
| `courtside-live` | The live set in progress |
| `svbc-lineup-builder-v1`, `svbc-lineup-builder-live` | Old keys from the artifact version. Read once if the new keys are empty |

Saves are debounced by 250 ms (see `StoreProvider` in `src/store.tsx`). If `localStorage` throws (quota, private mode), the header badge switches to "Not saving · download a backup".

## Offline / PWA

`vite-plugin-pwa` generates `manifest.webmanifest` and `sw.js` at build time.
- The service worker precaches every built file, so the app loads with no connection.
- Google Fonts are cached at runtime the first time they load.
- When a new deploy is detected, `UpdateBar` in `src/App.tsx` shows a "New version available · Reload" bar. It never reloads on its own, so a live set isn't interrupted. Data is safe either way because it's in `localStorage`, not in the cache.
- The service worker only runs in `build`/`preview` builds, not in `npm run dev`.
