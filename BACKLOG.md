# Backlog

## Now (v0.1, static site)

- [x] GitHub Pages hosting, no login, data in `localStorage`
- [x] Fictional sample team for new visitors
- [x] Backup/restore by file or pasted text
- [x] Installable PWA with offline support (service worker), so it works in gyms with bad Wi-Fi
- [x] Split `src/app.js` into modules: board, rotations, live set, roster, set library, storage
- [x] End-to-end tests with Playwright in CI
- [x] Remove dead code left from the Claude artifact version (AI review, club feedback, old migrations)
- [x] Privacy note in the app footer (what's stored, where)

## Next: full-stack React app (v1.0)

**Goal:** a React + TypeScript app with real accounts, so your teams sync across your devices. It can still be used without an account, and the live set works offline in a gym with no Wi-Fi.

v1 is for **you first**. Sharing with other coaches comes after v1. The data model has room for it from day one, so adding it later needs no migration.

### Decisions

| Area | Choice | Notes |
| --- | --- | --- |
| Frontend | React 19 + TypeScript (strict) + Vite | Same build tool as today |
| Styling | Tailwind CSS v4 | Theme tokens copied from today's CSS variables, so the colors and light/dark modes match |
| Routing | React Router v7 | Each view gets a real URL |
| UI state | Zustand | Board mode, undo history, open dialogs (today's `S` object) |
| Backend + DB | Convex | TypeScript server functions, real-time sync, no server to run |
| Auth | Convex Auth: Google + email/password | Password reset emails go through Resend (free tier) |
| Local storage | IndexedDB (Dexie) | Guest mode, the offline cache and the offline live set |
| Hosting | Vercel, free `*.vercel.app` URL | Preview URL for every pull request. A custom domain comes later |
| Migration | Rebuild alongside, in `web/` in this repo | The current app stays live on GitHub Pages until the React app reaches parity |
| Tests | Vitest, React Testing Library, Playwright, `convex-test` | |
| Monitoring | Sentry (free tier) | Added in the launch phase |

### What v1 includes

- **Every current feature:**
  - Teams, roster, set library
  - Lineups for 5-1, 5-2, 6-2 and 4-2, with the rotation editor and auto-fix
  - Board: serve receive, rotation base and defense, plus drag, attack lines, reset and undo
  - Rotations view, live set, backup and restore, PWA install
- **Guest mode:** works with no account, on the sample team and local data.
- **Sign-in:** Google, or email + password with password reset.
- **Your data on every device:** after you sign in, your local teams upload once, then sync everywhere you're signed in.
- **Offline live set:** scoring, rotating, subs and undo all work offline and sync when you're back online.
- **Delete my account:** removes all your data. **Export** downloads the same backup file as today.

**Not in v1:** sharing, roles and invites; editing lineups offline (the board is read-only offline); a custom domain; stats.

### Branches and deploys

The static site on GitHub Pages keeps working, unchanged, until cutover. The React work never lands on `main` before then.

| Branch | What goes there | Deploys |
| --- | --- | --- |
| `main` | The current static site only: fixes, small features, docs | GitHub Pages (`deploy.yml` runs only on `main`) |
| `feature/*`, `fix/*` (from `main`) | Changes to the static site | Nothing until merged into `main` |
| `react` (from `main`) | The long-lived integration branch for the React app. All of `web/` lives here | Vercel production (Vercel's "Production branch" is set to `react`) |
| `react/<phase>-<topic>` (from `react`) | One branch per piece of work, e.g. `react/p1-scaffold`, `react/p2-engine-ts`, `react/p4-board`, `react/p5-auth`. Merged into `react` by pull request | A Vercel preview URL for every pull request |

Rules:

- Never merge `react` or `react/*` into `main` before cutover. Pull requests into `main` come only from `feature/*` and `fix/*`.
- Keep `react` current: after anything lands on `main` (especially backup-format or engine fixes), merge `main` into `react`.
- `web.yml` (the React CI) runs only on `react` and on pull requests into it. `deploy.yml` (Pages) runs only on `main`. Neither touches the other.
- Optional: turn on branch protection for `main` and `react`, so every merge needs a green CI run.
- **Cutover** (Phase 7):
  1. Merge `react` into `main`.
  2. Move the static app to `legacy/` and point `deploy.yml` at it, so Pages keeps serving it with a "Courtside has moved" banner.
  3. Switch Vercel's production branch to `main`.
  4. Delete `react` once things are stable.

### Architecture

```
web/
  src/
    engine/        Port of src/engine.js to TS (pure, no DOM)
    domain/        Types (Team, Player, Lineup, Rotation, LiveSet) + backup format + migrations
    data/          Repo interface with LocalRepo (IndexedDB) and ConvexRepo, plus the sync outbox
    state/         Zustand stores (UI state, board undo, live set)
    components/    Court SVG, tokens, dialogs, menus, tabs
    features/      board/ rotations/ live-set/ roster/ set-library/ home/ backup/ auth/
    routes.tsx
  convex/          schema.ts, auth.ts, teams.ts, lineups.ts, liveSets.ts, account.ts
  tests/           unit + e2e
src/               Current app, unchanged until cutover, then deleted
```

**Data flow**

- **Views:** each view gets its data through a `useTeam()` / `useLineups()` hook backed by a **Repo** interface. Views never touch IndexedDB or Convex directly.
  - In **guest mode**, data comes from `LocalRepo`, which keeps it in IndexedDB.
  - When **signed in**, data comes from `ConvexRepo`, which uses Convex queries and mutations with optimistic updates. Every snapshot it reads is also saved to IndexedDB, so the app opens and shows teams offline. Writes to teams and lineups need a connection in v1; when offline, the board shows "Offline · view only".
- **Live set** (local first, in both modes):
  - Every point, rotation, sub and undo is written to IndexedDB first, so it never waits on the network.
  - When signed in, each change also goes into an **outbox**. The outbox sends `liveSets.save({ id, rev, state })` whenever the device is online.
  - The server keeps the highest `rev`, so retries and duplicate sends are safe. v1 has one scorer per set, so "highest revision wins" is enough. Shared scoring comes later.
- **Conflicts:** for teams and lineups, the last write wins, per document, by `updatedAt`. That's fine for one user on several devices.
- **Board undo:** stays in memory per lineup and rotation, as it is today.

### Data model (Convex)

| Table | Fields | Indexes |
| --- | --- | --- |
| Auth tables | Provided by Convex Auth | |
| `users` | `name`, `email`, `image`, `createdAt` | `by_email` |
| `teams` | `ownerId`, `name`, `season`, `glossary[]` (set calls), `subLimit`, `setterX`, `liveName`, `createdAt`, `updatedAt` | `by_owner` |
| `memberships` | `teamId`, `userId`, `role` (`owner` \| `coach` \| `viewer`) | `by_user`, `by_team_user` |
| `players` | `teamId`, `first`, `last`, `jersey`, `roles[]`, `backRow`, `passer`, `hand`, `cant[]`, `calls[]` | `by_team` |
| `lineups` | `teamId`, `name`, `system`, `order[6]`, `setters[]`, `swaps[]`, `subs[]`, `liberos[]`, `rotations[6]`, `liveStart`, `sort`, `updatedAt` | `by_team` |
| `liveSets` | `teamId`, `lineupId`, `clientId`, `rev`, `state` (score, slots, ties, plans, log, history), `updatedAt`, `endedAt` | `by_lineup`, `by_client_id` |

Notes on the model:

- **`memberships` exists from day one.** In v1 the only row is the owner's, so sharing later needs no migration.
- **Rotations are embedded in the lineup.** Each rotation is `{ spots, calls, passers, libero, lines, note }`. Six small rotations fit easily in one document, and saving them together keeps every lineup save atomic.
- **Ids:** the client creates its own ids (`clientId`) for teams, lineups and live sets, so guest data and backups upload without clashing.
- **Migrations:** every document has a `schemaVersion`. A migration function in `domain/` upgrades old backups and local data before they're used.

### Security (v1)

- **Server checks:** every query and mutation calls `requireRole(ctx, teamId, 'owner')`. It loads the signed-in user, then their membership row. Team ids sent by the client are never trusted on their own.
- **Validated input:** every function's arguments use Convex validators. Lineup and backup payloads are size-capped, and so is the length of a rotation's `lines`.
- **Passwords:** minimum 10 characters. Failed sign-ins are rate-limited by Convex Auth. Reset links are single-use and expire after 1 hour.
- **Google:** an OAuth client in Google Cloud, with redirect URLs for the Vercel production URL, the preview URLs and localhost.
- **No secrets in the browser:** Resend and Google secrets live only in Convex environment variables.
- **Minimal player data:** players are often minors, so the app keeps only name, jersey and positions. No birthdays or contacts.
- **Data rights:** "Delete my account" removes the user's teams, players, lineups, live sets and memberships. A privacy page goes live before anyone else signs up.

### Phases

Size: **S** ≈ an evening, **M** ≈ a few evenings, **L** ≈ a week or more.

**Phase 0: Prep (S)**
- [ ] Merge `refactor/es-modules` into `main`
- [ ] Create the `react` branch from `main` and push it. Set Vercel's production branch to `react`
- [ ] Create accounts and projects: Vercel (root directory `web/`), Convex (dev + prod deployments), a Google Cloud OAuth client, Resend (sending domain or test address)
- [ ] Agree on the folder layout above. Add a `web/` README

*Done when* the accounts exist and the plan is final.

**Phase 1: Scaffold `web/` (M)**
- [ ] Vite + React 19 + TypeScript (strict), ESLint (including `no-undef`), Prettier
- [ ] Tailwind v4. Map `--bg`, `--card`, `--ink*`, `--sun`, `--lib`, the `--r-*` colors and the rest from `styles.css` to `@theme` tokens, light and dark
- [ ] React Router with the routes `/`, `/t/:teamId`, `/t/:teamId/board/:lineupId`, `/rotations`, `/live`, `/roster`, `/calls`, `/sign-in`, `/account`
- [ ] PWA: `vite-plugin-pwa` and the same icons and manifest, with root base path `/`
- [ ] CI: a new `web.yml` workflow, run on pushes and pull requests to `react`, that typechecks, lints and runs unit + e2e tests. Vercel deploys a preview for every pull request and production from `react`
- [ ] The current Pages workflow stays as it is, running only on `main` and deploying `src/`

*Done when* an empty shell deploys to Vercel with dark mode working, and CI is green.

**Phase 2: Engine in TypeScript (M)**
- [ ] Port `src/engine.js` to `web/src/engine/`. Type `Lineup`, `Court`, `Team` and `Glossary`. Remove the `RT.liveEff` global by passing it as a parameter
- [ ] Port `tests/engine.test.js`
- [ ] **Parity test:** run the old JS engine and the new TS engine on the sample team, all 4 systems × 6 rotations. Compare `court`, `callCheck`, `formationFor`, `autoFix`, `recommendTop` and `blockRead`. They must match exactly
- [ ] Move `defenseSpots` and `defaultSpots` out of the UI and into the engine, with tests

*Done when* the parity tests pass and engine coverage is at least 80%.

**Phase 3: Domain + local data + guest mode (M)**
- [ ] `domain/` types, plus a backup reader for the `courtside` and `sunshine-lineup-builder` formats with migrations
- [ ] `Repo` interface and `LocalRepo` on Dexie
- [ ] Seed the sample team on first visit
- [ ] **Import backup:** a file or pasted text. This is how data moves from today's app. The new app is on a different URL, so it can't read today's `localStorage`
- [ ] Export backup, in the same format so the old and new apps can swap files
- [ ] Undo stores: board (per lineup + rotation) and live set

*Done when* unit tests cover import, export and migrations, and a backup from today's app round-trips unchanged.

**Phase 4: Rebuild the views (L)**

Build them in this order, porting each one's e2e test as it's done:

1. [ ] App shell: header, tabs, save badge, toasts, the "New version available" bar, privacy footer
2. [ ] Home: team cards, add team (with pasting a roster), rename team, delete, backup dialog
3. [ ] Roster: players, positions, jersey numbers, back row, passer, hand, can't-run sets
4. [ ] Set library: calls, roles, tempo, setter target, sub limit
5. [ ] `<Court>` SVG component: zones, net, 10-foot line, tokens and role colors, plus a pointer-drag hook (mouse + touch, `touch-action: none`)
6. [ ] New lineup / edit setup dialog: system, order, setters, liberos, DS subs, building the six rotations
7. [ ] Board: rotation stepper; Rotation base · Serve receive · Defense; drag with live overlap rings; attack lines and their handles; libero preview and save; Reset positions; Reset defense; multi-step Undo with Cmd/Ctrl+Z; the slide animation between modes
8. [ ] Rotation editor: passers, set calls, combo designer and animation, auto-fix with its fix panel, notes
9. [ ] Rotations + serving order views
10. [ ] Live set: setup (starting six, libero, starting rotation, opponent, planned subs, remembered between sets); scoring and rotating; subs and re-entry ties; log; undo; new set

*Done when* every view matches today's app on phone and desktop, all e2e tests pass in guest mode, and there are no console errors.

**Phase 5: Convex backend + auth (L)**
- [ ] `convex/schema.ts` (the tables above) and the `requireRole` helper
- [ ] Functions: `teams.list/get/create/update/remove`, `players.upsert/remove`, `lineups.list/upsert/remove/reorder`, `account.export/delete`
- [ ] Convex Auth with Google and Password providers, password reset email through Resend, and sign-in/sign-up/reset screens
- [ ] `ConvexRepo` with optimistic updates, plus an IndexedDB snapshot cache for offline reading
- [ ] **First sign-in:** "Upload your N local teams?" Upload them, then switch to the account data. Local guest data is kept until the upload is confirmed
- [ ] `convex-test` tests: every function rejects other users' team ids and bad arguments
- [ ] Production Convex deploys from CI (`CONVEX_DEPLOY_KEY`). Vercel previews use a Convex preview deployment

*Done when* you can sign in on two devices and see edits on one appear on the other in real time, and the security tests pass.

**Phase 6: Offline live set (M)**
- [ ] Live set state in IndexedDB as the source of truth, plus the outbox (`liveSets.save` with `rev`, retries with backoff, `online` events)
- [ ] An online/offline/syncing badge on the live set
- [ ] The team, lineups and roster are cached so a live set can start offline
- [ ] e2e: go offline mid-set, score 10 points with subs and undo, reload, come back online, then check the server matches

*Done when* that e2e test passes, and a hand test in airplane mode on iPhone and Android works.

**Phase 7: Harden and launch v1 (M)**

This phase follows the cutover steps in *Branches and deploys*.
- [ ] Sentry in the web app and Convex, with source maps
- [ ] Privacy page, an account page with "Delete my account" and Export
- [ ] Accessibility pass: keyboard on the board and dialogs, contrast, screen reader labels. Performance pass on a mid-range phone
- [ ] **Cutover:**
  - The old GitHub Pages app shows a banner: "Courtside has moved. Download your backup, then import it at the new link."
  - Move `src/` → `legacy/` (or delete it once you've moved your own data)
  - Update `README` and `docs/`

*Done when* you've used it for a full match without problems.

**After v1 (backlog)**
- Sharing: invite links (random, expiring, revocable, stored hashed), the coach and viewer roles, a read-only viewer mode, rate-limited invites
- Offline lineup editing (an outbox for lineup edits too)
- Shared live scoring by several devices (an event log in place of `rev` snapshots)
- A custom domain
- Stats per rotation, a printable lineup sheet, match history (see Ideas)

### Costs

| Service | Plan | Cost |
| --- | --- | --- |
| Vercel | Hobby | Free (for personal, non-commercial use; Pro is $20/month if that changes) |
| Convex | Free | Free at this scale |
| Resend | Free | 3,000 emails/month |
| Google OAuth | | Free |
| Sentry | Developer | Free |
| Domain | Later | About $12/year |

### Risks and open questions

- **Convex Auth is newer than Clerk.** Check that password reset and Google sign-in work in Phase 5 before building more on them. If they don't, switching to Clerk changes only `convex/auth.ts` and the sign-in screens.
- **Tailwind means rewriting all the markup.** The court SVG keeps a little plain CSS for its strokes and animations.
- **Drag on touch** has to feel as good as today. Test it on a real phone early in Phase 4, step 5.
- **iOS storage:** IndexedDB can be cleared for sites not added to the Home Screen. Signed-in users are safe, because their data is in Convex. Guests see the same "back up / install" advice as today.
- **Old backups:** the backup format is the compatibility contract. Never break it, and keep sample backups in the tests.

## Ideas

- Stats per rotation during a live set (points won/lost by rotation)
- Print/export a lineup sheet (PDF) for the scorer's table
- Per-set lineup history and match summary
- Multiple liberos per match
