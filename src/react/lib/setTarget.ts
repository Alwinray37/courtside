/* Setter target and set lanes that move with it (from the legacy set-library.js). */
import { ENG } from '../../engine';
import type { Lineup, Pt, Team } from '../../domain/types';
import { ensureSpots } from './helpers';

/* front-row sets that key off the setter (quicks, the 2, Back 1, Back Gap, Slide) move with the setter target.
   Pin sets stay at the antennas, and back-row sets (30, 40, Bic, Pipe, A, D) stay put: they're aimed at seams in their block, not at the setter */
const REL_CODES = ['3', 'Push 1', '1', 'Meter', '2', 'Back 1', 'Back Gap', 'Slide'];
export const UNREL_V2 = ['30', '40', 'Bic'];
const DEFAULT_SX = 0.67;

export function applyTarget(team: Team) {
  const sx = ENG.setterX(team);
  (team.glossary || []).forEach(g => { if (g.rel && typeof g.off === 'number') g.x = +Math.min(0.97, Math.max(0.03, sx + g.off)).toFixed(3); });
}
/** One-time upgrades of a team's set lanes. Returns true when sets moved back to their seams (rotations need re-lining). */
export function relInit(team: Team): boolean {
  let fixed = false;
  if (team.glossaryRel && !team.relV2) {     // earlier versions moved the 30, 40 and Bic with the setter: put them back on their seams
    (team.glossary || []).forEach(g => { if (UNREL_V2.includes(g.code) && g.rel) { g.rel = false; if (typeof g.off === 'number') g.x = +(DEFAULT_SX + g.off).toFixed(3); fixed = true; } });
  }
  team.relV2 = 1;
  if (team.glossaryRel) return fixed;
  (team.glossary || []).forEach(g => { if (g.rel === undefined) g.rel = REL_CODES.includes(g.code); if (g.rel && typeof g.off !== 'number') g.off = +(g.x - DEFAULT_SX).toFixed(3); });   // lanes were drawn for the default target
  team.glossaryRel = 1; applyTarget(team); return false;
}
export function subInit(team: Team) { if (!team.subV) { if (!team.subLimit || team.subLimit === 12) team.subLimit = 15; team.subV = 1; } }

export interface Retarget { prevSx: number | undefined; prevSpots: (Record<string, Pt> | null)[][]; prevGl: string; n: number }

/** Move the setter target (draft team and lineups). Everyone's receive spot follows. Returns how many sets moved, and the undo record. */
export function setTarget(team: Team, lineups: Lineup[], x: number): { moved: number; retarget: Retarget | null } {
  const before = team.glossary.filter(g => g.rel).map(g => g.x).join();
  const prevSx = team.setterX, prevSpots = lineups.map(L => L.rotations.map(rr => rr && JSON.parse(JSON.stringify(rr.spots))));
  team.setterX = +(+x).toFixed(2); applyTarget(team);
  let n = 0;
  lineups.forEach(L => {
    for (let r = 1; r <= 6; r++) { const rot = ensureSpots(L, r); rot.spots = ENG.formationFor(L, r, team, rot.calls, ENG.passersOf(L, r, team, rot), rot); n++; }
    L.updatedAt = new Date().toISOString();
  });
  const moved = team.glossary.filter(g => g.rel);
  return { moved: before !== moved.map(g => g.x).join() ? moved.length : 0, retarget: n ? { prevSx, prevSpots, prevGl: before, n } : null };
}

const SX_PRESETS: [number, string][] = [[0.5, 'Zone 3 (middle)'], [0.67, 'Between 2 and 3'], [0.8, 'Zone 2']];
export { SX_PRESETS };
export function sxLabel(x: number) { const p = SX_PRESETS.find(q => Math.abs(q[0] - x) < 0.005); return `${p ? p[1] + ' · ' : ''}${(x * 9).toFixed(1)} m from the left sideline`; }
