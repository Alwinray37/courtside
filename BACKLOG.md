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

v1 is for **you first**. Sharing with other coaches comes after v1. The data model includes memberships from day one, but shared editing and scoring will still need new authorization and conflict rules.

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
- **Offline live set:** one scoring device per set; scoring, rotating, subs and undo work offline on that device and sync when it reconnects. Other devices can view the last synced state. Handoff requires both devices online.
- **Delete my account:** removes the account, sessions and cloud data. **Export** downloads teams and lineups in today's backup format and clearly notes that active live sets are excluded, as they are today.

**Not in v1:** sharing, roles and invites; editing lineups offline (the board is read-only offline); a custom domain; stats.

### Branches and deploys

The static site on GitHub Pages keeps working, unchanged, until cutover. The React work never lands on `main` before then.

| Branch | What goes there | Deploys |
| --- | --- | --- |
| `main` | The current static site only: fixes, small features, docs | GitHub Pages (`deploy.yml` runs only on `main`) |
| `feature/*`, `fix/*` (from `main`) | Changes to the static site | Nothing until merged into `main` |
| `react` (branched from `main` with this plan) | The long-lived integration branch for the React app. All of `web/` lives here | Vercel production once the project is configured |
| `react-<phase>-<topic>` (from `react`) | One branch per piece of work, e.g. `react-p0-fixtures`, `react-p1-scaffold`, `react-p2-engine-ts`, `react-p4-board`, `react-p5-auth`. Merged into `react` by pull request. (Git can't have `react` and `react/...` branches at once, hence the dash.) | A Vercel preview URL for every pull request |

Rules:

- Never merge `react` or `react-*` into `main` before cutover. Pull requests into `main` come only from `feature/*` and `fix/*`.
- Keep `react` current: after anything lands on `main` (especially backup-format or engine fixes), merge `main` into `react`.
- `web.yml` (the React CI) runs only on `react` and on pull requests into it. `deploy.yml` (Pages) runs only on `main`. Neither touches the other.
- Turn on branch protection for `main` and `react` when the new CI exists, so every merge needs a green CI run.
- **Cutover** (Phase 7):
  1. Add a migration banner and backup link to the static app, then verify that a real backup imports at the new URL.
  2. Merge `react` into `main` with the Pages workflow changed to build the legacy app from `legacy/`.
  3. Switch Vercel's production branch to `main` and verify both URLs, auth and offline loading.
  4. Keep `react` until the rollback window ends; then delete it.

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
src/               Current app, moved to legacy/ at cutover
```

**Data flow**

- **Views:** each view gets its data through a `useTeam()` / `useLineups()` hook backed by a **Repo** interface. Views never touch IndexedDB or Convex directly.
  - In **guest mode**, data comes from `LocalRepo`, which keeps it in IndexedDB.
  - When **signed in**, data comes from `ConvexRepo`, which uses Convex queries and mutations with optimistic updates. Every snapshot it reads is also saved to IndexedDB, so the app opens and shows teams offline. The cache is partitioned by signed-in account and cleared on sign-out. Writes to teams and lineups need a connection in v1; when offline, the board shows "Offline · view only".
- **Live set** (local first, in both modes):
  - Every point, rotation, sub and undo is committed to IndexedDB with an outbox entry in one transaction before the UI reports it saved.
  - Each set has one `scorerDeviceId`. Other devices are view-only. An online handoff changes the scorer and starts a new scoring generation. An offline device may continue only while it still owns that generation.
  - The outbox sends the set id, scorer device id, generation, revision and state. The server accepts the next revision for the current scorer and generation, treats an identical retry as success, and rejects stale or divergent writes. The client keeps rejected local data for export and shows a conflict instead of silently overwriting it.
- **Conflicts:** team and lineup mutations include the server version last read. The server accepts a write only if that version still matches, then increments it. A stale editor must reload or deliberately replace the newer version; client clocks never decide the winner.
- **Board undo:** stays in memory per lineup and rotation, as it is today.

### Data model (Convex)

| Table | Fields | Indexes |
| --- | --- | --- |
| Auth tables | Provided by Convex Auth | |
| `users` | `name`, `email`, `image`, `createdAt` | `by_email` |
| `teams` | `clientId`, `ownerId`, `name`, `season`, `glossary[]` (set calls), `subLimit`, `setterX`, `liveName`, `version`, `createdAt`, `updatedAt` | `by_owner`, `by_owner_client_id` |
| `memberships` | `teamId`, `userId`, `role` (`owner` \| `coach` \| `viewer`) | `by_user`, `by_team_user` |
| `players` | `clientId`, `teamId`, `first`, `last`, `jersey`, `roles[]`, `backRow`, `passer`, `hand`, `cant[]`, `calls[]` | `by_team`, `by_team_client_id` |
| `lineups` | `clientId`, `teamId`, `name`, `system`, `order[6]`, `setters[]`, `swaps[]`, `subs[]`, `liberos[]`, `rotations[6]`, `liveStart`, `sort`, `version`, `updatedAt` | `by_team`, `by_team_client_id` |
| `liveSets` | `teamId`, `lineupId`, `clientId`, `scorerDeviceId`, `generation`, `rev`, `state` (score, slots, ties, plans, log, history), `updatedAt`, `endedAt` | `by_lineup`, `by_team_client_id` |

Notes on the model:

- **`memberships` exists from day one.** In v1 the only row is the owner's. Sharing will still need role checks, invite flows and a review of data access rules.
- **Rotations are embedded in the lineup.** Each rotation is `{ spots, calls, passers, libero, lines, note }`. Six small rotations fit easily in one document, and saving them together keeps every lineup save atomic.
- **Ids:** preserve legacy ids as `clientId` for teams, players, lineups and live sets. The server uses Convex ids for references and scopes each client id to an owner or team, so repeated uploads are idempotent and another user's ids cannot collide.
- **Backup mapping:** today's backup embeds players inside each team and stores lineups by team id. Import creates separate player documents and remaps all player and lineup references. Export reconstructs the v1 backup shape and preserves legacy ids. Live sets are outside the legacy backup format.
- **Migrations:** every document has a `schemaVersion`. A migration function in `domain/` upgrades old backups and local data before they're used.

### Security (v1)

- **Server checks:** every query and mutation calls `requireRole(ctx, teamId, 'owner')`. It loads the signed-in user, then their membership row. Team ids sent by the client are never trusted on their own.
- **Validated input:** every function's arguments use Convex validators. Lineup and backup payloads are size-capped, and so is the length of a rotation's `lines`.
- **Passwords:** configure the supported minimum length and use Convex Auth's rate limits. The current email/password flow uses single-use reset links that expire after 10 minutes; test the actual configured behavior in Phase 0.
- **Google:** register the callback on each Convex deployment's `CONVEX_SITE_URL` (`/oauth/google/callback`), including preview deployments used for sign-in tests. The app's Vercel URL is configured separately as an allowed site URL.
- **No secrets in the browser:** Resend and Google secrets live only in Convex environment variables.
- **Minimal player data:** players are often minors, so the app keeps only name, jersey and positions. No birthdays or contacts.
- **Data rights:** "Delete my account" removes the user's cloud documents, auth account and sessions, and clears that account's local cache and outbox. A privacy page goes live before anyone else signs up.

### Phases

> **Status (Dec 2026):** the conversion was done in place instead of in a separate `web/` app. The React + TypeScript app replaced the static app at the same URL and reads and writes the same `localStorage` keys and backup format, so current users keep their data with no import step. Done: Phase 0, Phase 1–2 (TypeScript toolchain, engine port with a parity test), and Phase 4 (all views rebuilt, same e2e tests pass). Phase 3's Dexie/import-only plan is replaced by keeping `localStorage`. Next: feature updates, then Convex (Phase 5), Convex Auth, and hosting on Vercel.

Size: **S** ≈ an evening, **M** ≈ a few evenings, **L** ≈ a week or more.

**Phase 0: Prep and feasibility (M)**
- [x] Bring `refactor/es-modules` into `react` after reviewing its diff. Keep `main` on the working static app until that change is ready for a separate static-site merge.
- [x] Create the local `react` branch with this plan. Push it when a remote branch is wanted; configure Vercel's production branch only after the project exists.
- [ ] Create Vercel (root directory `web/`) and Convex dev, preview and production deployments. Identify a verified sending domain for Resend; email/password signup and reset require it.
- [ ] Build a small auth spike: Google sign-in, email signup and verification, password reset, sign-out and account deletion. Test the Convex callback and site URLs locally and on a preview deployment. Keep the spike on `react`, then build the real auth UI in Phase 5.
- [x] Write fixture backups from the current app: sample team, custom team with all four systems, edited rotations, subs and libero. Record expected import/export behavior and the active-live-set exclusion. (`tests/fixtures/`, generated by `npm run fixtures`; behavior in its README.)
- [x] Add or extend browser tests for a complete live-set workflow, board edits with undo, and restore replacing an existing team. The current three e2e tests do not cover those paths. (`backups.spec.js`, `saved-data.spec.js`, `workflows.spec.js`.)
- [ ] Add a `web/` README with the layout, environment setup and deploy commands.

*Done when* the auth spike works end to end, the backup fixtures and critical workflow tests exist, and the local `react` branch is ready for implementation. Vercel and Convex setup may remain external prerequisites for a local-only start.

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
- [ ] **Parity test:** run the old JS engine and the new TS engine on sample and fixture teams, all 4 systems × 6 rotations, plus libero and substitution cases. Compare `court`, `callCheck`, `formationFor`, `autoFix`, `recommendTop` and `blockRead`. They must match exactly
- [ ] Move `defenseSpots` and `defaultSpots` out of the UI and into the engine, with tests

*Done when* the parity tests pass and engine coverage is at least 80%.

**Phase 3: Domain + local data + guest mode (M)**
- [ ] `domain/` types, plus a backup reader for the `courtside` and `sunshine-lineup-builder` formats with migrations
- [ ] `Repo` interface and `LocalRepo` on Dexie
- [ ] Seed the sample team on first visit
- [ ] **Import backup:** a file or pasted text. This is how data moves from today's app. The new app is on a different URL, so it can't read today's `localStorage`
- [ ] Map embedded team players to player documents on import; preserve their ids and all lineup references. Export teams and lineups in the legacy v1 format, including embedded players, so the old and new apps can swap files
- [ ] Keep a legacy backup import separate from account sync. Uploading the same guest data twice must not duplicate teams or players; a failed upload must leave guest data intact
- [ ] Undo stores: board (per lineup + rotation) and live set

*Done when* fixture backups from today's app import and export without losing team, player or lineup meaning; old and new apps can each read the other's export. Differences in timestamps and the sample-team source flag are expected and tested.

**Phase 4: Rebuild the views (L)**

Build them in this order, adding meaningful e2e coverage for each completed workflow:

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
- [ ] Turn the Phase 0 auth spike into sign-in/sign-up/reset/account screens, including verification and failure states
- [ ] `ConvexRepo` with optimistic updates and server-version preconditions, plus an account-scoped IndexedDB snapshot cache for offline reading
- [ ] **First sign-in:** "Upload your N local teams?" Upload them idempotently, including player id mapping, then switch to account data. Keep guest data until upload confirmation and offer a retry if it fails
- [ ] `convex-test` tests: every function rejects other users' team ids and bad arguments; stale version writes fail without data loss; account deletion removes auth and cloud data
- [ ] Production Convex deploys from CI (`CONVEX_DEPLOY_KEY`). Vercel previews use a Convex preview deployment

*Done when* you can sign in on two devices and see edits on one appear on the other in real time, stale edits produce a visible conflict, guest upload is retry-safe, and the security tests pass.

**Phase 6: Offline live set (M)**
- [ ] Live set state and outbox in one IndexedDB transaction, with one scorer device, generation and revision; retry on reconnect and app start, not only on `online` events
- [ ] An online/offline/syncing badge on the live set
- [ ] The team, lineups and roster are cached so a live set can start offline
- [ ] e2e: go offline mid-set, score 10 points with subs and undo, reload, come back online, then check the server matches; also test duplicate sends, stale scorer rejection, account switch and a failed IndexedDB write

*Done when* those tests pass, and a hand test in airplane mode on iPhone and Android works. A rejected outbox remains exportable and visibly unsynced.

**Phase 7: Harden and launch v1 (M)**

This phase follows the cutover steps in *Branches and deploys*.
- [ ] Sentry in the web app and Convex, with source maps
- [ ] Privacy page, an account page with "Delete my account" and Export
- [ ] Accessibility pass: keyboard on the board and dialogs, contrast, screen reader labels. Performance pass on a mid-range phone
- [ ] Rehearse cutover with a real old-site backup: import it at the new URL, verify player references and all four systems, finish a live set offline, reconnect, export, and verify account deletion
- [ ] Prepare rollback: retain the old Pages app and its backup flow until the new site survives the agreed trial period
- [ ] **Cutover:**
  - The old GitHub Pages app shows a banner: "Courtside has moved. Download your backup, then import it at the new link."
  - Move `src/` → `legacy/` and update `deploy.yml` and Vite's base path so Pages continues to build and serve the old app at its current URL
  - Update `README` and `docs/`

*Done when* the migration rehearsal, auth/deletion checks, offline recovery, both deployment URLs and a full-match trial pass; the old app remains available during the rollback window.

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
| Email sending domain | Required for email/password auth; an existing verified domain may work | Depends on domain |
| App custom domain | Later | About $12/year |

### Risks and open questions

- **Auth and email are early dependencies.** Run the Phase 0 spike before the rebuild. The current Convex Auth documentation covers Google and email/password, but setup, callbacks, sending-domain verification and deletion need testing in this project. Changing providers would also affect user ids, sessions, deployment settings and account data.
- **Tailwind means rewriting all the markup.** The court SVG keeps a little plain CSS for its strokes and animations.
- **Drag on touch** has to feel as good as today. Test it on a real phone early in Phase 4, step 5.
- **iOS storage:** IndexedDB can be cleared for sites not added to the Home Screen. Signed-in users are safe, because their data is in Convex. Guests see the same "back up / install" advice as today.
- **Old backups:** the backup format is the compatibility contract. Never break it, and keep sample backups in the tests.
- **Single-device scoring:** a scorer that loses ownership while offline can have unsynced work rejected. Preserve and export that work, show the conflict, and require an online handoff before another device scores.

### Implementation references

- [Convex Auth overview](https://docs.convex.dev/auth/convex-auth)
- [Convex email/password and reset flow](https://docs.convex.dev/auth/convex-auth/methods/email-password)
- [Convex Google OAuth callback setup](https://docs.convex.dev/auth/convex-auth/methods/oauth)

## Ideas

- Stats per rotation during a live set (points won/lost by rotation)
- Print/export a lineup sheet (PDF) for the scorer's table
- Per-set lineup history and match summary
- Multiple liberos per match
