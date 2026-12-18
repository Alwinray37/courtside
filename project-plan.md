# Project plan

Courtside is moving from a static site to a full-stack app with accounts. The work is in five phases, done in this order:

| # | Phase | Status |
| --- | --- | --- |
| 1 | Convert to React + Vite + TypeScript | **Done** (on branches; not yet live, see below) |
| 2 | Feature updates | **Up next** |
| 3 | Convex database | Not started |
| 4 | Sign-in with Convex Auth | Not started |
| 5 | Host on Vercel | Not started |

**Rule for every phase: current users' data is never lost.** Their teams live in their browser's `localStorage` (`courtside-v1`, `courtside-live`) and in backup files. Every phase must keep reading both, and the backup format (v1, `app: 'courtside'` or `'sunshine-lineup-builder'`) is a compatibility contract that never breaks. The fixtures in `tests/fixtures/` and the e2e tests in `tests/e2e/` check this.

## Up next

1. **Finish Phase 1:** hand test on a phone (dragging on the Board and in the live-set starting six, play animations), then merge `react-p1-scaffold` → `react-p2-store` → `react-p3-cutover` into `react`, then `react` into `main`. Because the app stays at the same URL with the same storage keys, that merge is the release: users get the React app on their next visit with their data in place.
2. **Start Phase 2:** list the feature updates (see the Phase 2 section) and build them on the React app.

## Phase 1: Convert to React + Vite + TypeScript (done)

Converted in place: same repo, same URL (GitHub Pages, `/courtside/`), same `localStorage` keys, same CSS.

| Area | Choice |
| --- | --- |
| UI | React 19 + TypeScript (strict) + Vite 6 |
| State | One store: React context + `useReducer` with Immer (`src/store.tsx`) |
| Styling | The existing CSS (`src/styles.css`), unchanged |
| Saved data | `localStorage`, same keys and format as before |
| Tests | Vitest (engine + parity), Playwright e2e |

- [x] TypeScript toolchain; engine ported to `src/engine.ts` with types in `src/domain/types.ts`
- [x] Parity test: the TS engine matches the original JS engine on every fixture lineup × 6 rotations (`tests/parity/`)
- [x] Store, all views and dialogs rebuilt in React: home, roster, set library, board, rotation editor, lineup dialog, rotations, serving order, live set, backup
- [x] The original e2e tests pass unchanged, including opening saved data from the old app, a set in progress, and old backups; a smoke test covers every view
- [x] React is the default app; the old view code is removed; docs updated
- [ ] Hand test on a phone, then merge into `react` and `main` (see *Up next*)

Commits: `844d4a3` (toolchain + engine), `36d76a5` (store + views), `95b6f61` (cutover).

## Phase 2: Feature updates (up next)

Feature work on the React app, before the backend. It ships to GitHub Pages like any other change.

- [ ] *To decide: the list of feature updates.* Candidates from earlier ideas:
  - Stats per rotation during a live set (points won/lost by rotation)
  - Print/export a lineup sheet (PDF) for the scorer's table
  - Per-set lineup history and match summary
  - Multiple liberos per match

Rules while building features:

- Any new saved field must be optional and read old data without it. Upgrade old shapes in `openTeam()` in `src/store.tsx`.
- Keep backups working both ways: new fields go into backups, and old backups still restore.
- Add an e2e test for each new workflow.

## Phase 3: Convex database

**Goal:** teams and lineups stored in Convex, so they can later sync across devices.

Data is still owned by nobody until Phase 4 adds accounts, so this phase builds and tests the backend and the data layer without moving anyone's data into it. `localStorage` stays the source of truth until sign-in exists.

- [ ] Add Convex to the repo (`convex/`), with dev and production deployments
- [ ] `convex/schema.ts` with the tables below
- [ ] Functions: `teams.list/get/create/update/remove`, `players.upsert/remove`, `lineups.list/upsert/remove/reorder`, `liveSets.get/save`, `account.export`
- [ ] A `Repo` interface in the app: `LocalRepo` (today's `localStorage`) and `ConvexRepo`. Views read through hooks and never touch storage directly
- [ ] Backup mapping: import creates separate player documents and remaps player and lineup references, preserving legacy ids as `clientId`. Export rebuilds the v1 backup shape, so old and new versions can swap files
- [ ] `convex-test` tests for every function, plus import/export round trips of every fixture backup

*Done when* every fixture backup imports to Convex and exports back without losing team, player or lineup meaning, and the app still runs unchanged on `localStorage`.

### Data model

| Table | Fields | Indexes |
| --- | --- | --- |
| `users` | `name`, `email`, `image`, `createdAt` (from Convex Auth in Phase 4) | `by_email` |
| `teams` | `clientId`, `ownerId`, `name`, `season`, `glossary[]`, `subLimit`, `setterX`, `liveName`, `version`, `createdAt`, `updatedAt` | `by_owner`, `by_owner_client_id` |
| `memberships` | `teamId`, `userId`, `role` (`owner` \| `coach` \| `viewer`) | `by_user`, `by_team_user` |
| `players` | `clientId`, `teamId`, `first`, `last`, `jersey`, `roles[]`, `backRow`, `passer`, `hand`, `cant[]`, `calls[]` | `by_team`, `by_team_client_id` |
| `lineups` | `clientId`, `teamId`, `name`, `system`, `order[6]`, `setters[]`, `swaps[]`, `subs[]`, `liberos[]`, `rotations[6]`, `liveStart`, `sort`, `version`, `updatedAt` | `by_team`, `by_team_client_id` |
| `liveSets` | `teamId`, `lineupId`, `clientId`, `scorerDeviceId`, `generation`, `rev`, `state`, `updatedAt`, `endedAt` | `by_lineup`, `by_team_client_id` |

- **Rotations stay embedded in the lineup**, so every lineup save is atomic.
- **Ids:** legacy ids are kept as `clientId`, scoped to an owner or team, so uploading the same data twice doesn't duplicate it.
- **Conflicts:** team and lineup writes include the version last read; the server rejects stale writes. Client clocks never decide the winner.
- **`memberships` exists from day one**; in v1 the only row is the owner's.
- **Migrations:** every document has a `schemaVersion`.

## Phase 4: Sign-in with Convex Auth

**Goal:** real accounts, so your teams follow you to every device. The app still works without an account.

- [ ] Convex Auth with Google and email + password (with verification and password reset; reset emails through Resend, which needs a verified sending domain)
- [ ] Sign-in, sign-up, reset and account screens, including failure states
- [ ] Every query and mutation checks the signed-in user's membership (`requireRole(ctx, teamId, 'owner')`); team ids from the client are never trusted on their own
- [ ] **Guest mode:** no account needed; data stays in `localStorage` as today
- [ ] **First sign-in:** "Upload your N local teams?" Upload them once, safely (a retry never duplicates; a failure leaves local data intact), then use account data. Keep the local copy until the upload is confirmed
- [ ] Signed-in data is cached locally so the app opens and shows teams offline; the cache is per account and cleared on sign-out
- [ ] Offline live set: points, rotations, subs and undo save locally first and sync when back online. One scoring device per set
- [ ] Account page: Export (today's backup format) and Delete my account (removes cloud data, auth account and sessions)
- [ ] Privacy page before anyone else signs up
- [ ] Security tests: every function rejects other users' team ids and bad arguments; stale writes fail without data loss

*Done when* you can sign in on two devices and see edits on one appear on the other, guest upload is retry-safe, an offline live set syncs after reconnecting, and the security tests pass.

**Security notes:** Convex validators on every argument, size caps on lineup and backup payloads, secrets only in Convex environment variables, Convex Auth rate limits on passwords. Players are often minors: keep only name, jersey and positions.

## Phase 5: Host on Vercel

**Goal:** the app served from Vercel, with a preview URL for every pull request.

**Data warning:** a new URL is a new origin, and browsers don't share `localStorage` across origins. Users who haven't signed in would see an empty app at the new URL. So:

- [ ] Before switching, the GitHub Pages app shows a banner: "Courtside has moved. Sign in to bring your teams, or download a backup and import it at the new link." Signing in on the old URL uploads local teams (Phase 4), so they appear at the new one
- [ ] Keep the Pages app running (with its backup flow) through a rollback window
- [ ] Rehearse with a real backup: import at the new URL, check all four systems, finish a live set offline, reconnect, export

Setup:

- [ ] Vercel project; change Vite's `base` from `/courtside/` to `/` and the PWA manifest's `start_url`/`scope`
- [ ] Production deploys from `main`; previews for pull requests use a Convex preview deployment
- [ ] Convex production deploys from CI (`CONVEX_DEPLOY_KEY`)
- [ ] Google OAuth callbacks registered for each Convex deployment; the Vercel URL added as an allowed site
- [ ] Sentry for errors (web app and Convex)
- [ ] Accessibility and phone performance pass
- [ ] Update `README` and `docs/`

*Done when* both URLs work during the rollback window, a real backup and a signed-in user both arrive at the new URL with their data, and a full-match trial passes.

## Branches

| Branch | What goes there |
| --- | --- |
| `main` | What's live on GitHub Pages (`deploy.yml` runs only on `main`) |
| `react` | Integration branch for the React work until it's merged into `main` (`react-ci.yml` runs here) |
| `react-<phase>-<topic>` | One branch per piece of Phase 1 work, merged into `react` |
| `feature/*`, `fix/*` (from `main`) | Phase 2 onward: one branch per change, merged into `main` by pull request |

After Phase 1 is merged into `main`, the `react` branches can be deleted and all work branches from `main`.

## Costs

| Service | Plan | Cost |
| --- | --- | --- |
| GitHub Pages | | Free |
| Convex | Free | Free at this scale |
| Resend | Free | 3,000 emails/month (needs a verified sending domain) |
| Google OAuth | | Free |
| Vercel | Hobby | Free for personal, non-commercial use ($20/month Pro if that changes) |
| Sentry | Developer | Free |
| Custom domain | Later | About $12/year |

## Risks

- **Moving to Vercel changes the URL**, which strands guest data in the old origin's `localStorage`. Phase 5's banner, sign-in upload and backup import are what keep users' data.
- **Auth and email setup** (callbacks, sending-domain verification, deletion) needs testing in this project early in Phase 4.
- **Old backups:** never break the format; keep the fixtures in the tests.
- **iOS storage** can be cleared for sites not added to the Home Screen. Signed-in users are safe in Convex; guests keep the "back up / install" advice.
- **Single-device scoring:** a scorer that loses ownership while offline can have unsynced work rejected. Keep it exportable and show the conflict.

## References

- [Convex Auth overview](https://docs.convex.dev/auth/convex-auth)
- [Convex email/password and reset flow](https://docs.convex.dev/auth/convex-auth/methods/email-password)
- [Convex Google OAuth callback setup](https://docs.convex.dev/auth/convex-auth/methods/oauth)

## Done before this plan (v0.1, static site)

- GitHub Pages hosting, no login, data in `localStorage`
- Fictional sample team for new visitors
- Backup/restore by file or pasted text
- Installable PWA with offline support
- End-to-end tests with Playwright in CI
- Privacy note in the app footer
