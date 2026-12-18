# Fixtures

Real data from the current static app. This is how coaches' teams are stored and moved today. **The React app must read all of it without losing anything**, and changes to the static app must keep reading it too.

| File | What it is |
| --- | --- |
| `backups/sample-team.json` | Backup from a first visit: the sample team, a 5-1 and a 6-2 (with a DS sub), and a libero |
| `backups/custom-four-systems.json` | A coach's own team, made through the UI: 12 players pasted as a roster, one lineup in each system (5-1, 5-2, 6-2, 4-2) and two liberos. The 5-1 has a dragged spot, an attack line, "libero for OH" saved, and a remembered starting six (`liveStart`). The team was renamed after creation |
| `backups/all-teams.json` | "All my teams": both teams above in one file |
| `local-storage/courtside-v1.json` | The raw `localStorage` value for both teams, as a returning visitor has it |
| `local-storage/courtside-live.json` | The raw `localStorage` value for a live set in progress (score 1–1) |

## Regenerating

```sh
npm run build && npm run fixtures
```

Regenerate only on purpose, e.g. when a new field is added. Never edit these files by hand to make a failing test pass. Commit new fixtures next to the old ones rather than replacing them, so old data stays covered.

## Expected behavior

These cases are checked by `tests/e2e/backups.spec.js` and `saved-data.spec.js`:

- **Restore, then export:**
  - Every team, player, lineup and rotation comes back unchanged, and ids are kept.
  - The sample team's `source` becomes `"backup"` and its `sampleV` is dropped.
  - `updatedAt` and `exportedAt` change.
- **Restoring a team you already have** (same id) replaces it. Other teams aren't touched.
- **App names:** both `"app": "courtside"` and the older `"sunshine-lineup-builder"` are accepted.
  - Anything else is refused, and saved data stays unchanged.
- **A live set in progress is not in backups.** It lives only under `courtside-live`.
  - A lineup's remembered starting six (`liveStart`) *is* in the backup, because it's part of the lineup.
- **A returning visitor** with `courtside-v1` and `courtside-live` reopens their last team, mid-set, with every team intact.
  - Data saved under the older `svbc-lineup-builder-v1` key is also read.

## Backup format (v1)

```json
{
  "app": "courtside",
  "v": 1,
  "exportedAt": "ISO time",
  "teams":   { "<teamId>": { "id": "...", "name": "...", "players": [ ... ], "glossary": [ ... ], "...": "..." } },
  "lineups": { "<teamId>": [ { "id": "...", "system": "5-1", "order": [ ... ], "rotations": [ ... ], "...": "..." } ] }
}
```

Players are embedded in their team, and lineups are grouped by team id. The Convex backend will store players separately, so it must map them back to this shape on export (see project-plan.md, Phase 3).
