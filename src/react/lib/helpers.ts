/* Helpers that read a team: player lookup, names and token labels, position colors, rotation spots.
   They take the team explicitly (the legacy app read them from a global). */
import { ENG } from '../../engine';
import type { Issue } from '../../engine';
import type { Lineup, Player, Pt, Rotation, Team } from '../../domain/types';
import { POS_LABEL } from './constants';

export const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));
export const isF = (z: number | undefined) => ENG.isFront(z as number);
export const titleOf = (L: Lineup) => `${L.system} – ${L.name}`;

/** Live-set display overrides: the position label and color each real player is playing. */
export interface Overrides { lblOv?: Record<string, string> | null; roleOv?: Record<string, string> | null; liveTok?: boolean }

export type H = ReturnType<typeof helpers>;

export function helpers(team: Team, cur: Lineup | null = null, ov: Overrides = {}) {
  const P = (id: string): Player => team.players.find(p => p.id === id) || (team.roster || []).find(p => p.id === id) || { id, first: id, last: '', roles: [] };
  const pool = (): Player[] => team.roster || team.players;
  const tokP = (t: string) => (team.sixMap && team.sixMap[t]) || t;
  // what goes on a player's token: her jersey number, or her initials if she has no number
  const jer = (id: string) => {
    const p = P(id);
    if (p && p.jersey) return String(p.jersey).replace(/^#/, '').trim();
    const R = team.roster;
    return R && R.includes(p) ? (((p.first || '')[0] || '') + ((p.last || '')[0] || '')).toUpperCase() : '';
  };
  const nm = (id: string) => {
    const p = P(id), R = team.roster;
    if (R && R.includes(p) && p.last && R.some(q => q !== p && q.first === p.first)) return p.first + ' ' + p.last[0] + '.';
    return p.first || id;
  };
  const full = (id: string) => `${P(id).first || id} ${P(id).last || ''}`.trim();
  /* positional labels shown in the circles: S1, OH1, OH2, MB1, MB2, OP, L, DS (numbered in roster order, so a second setter is S2) */
  let labels: Record<string, string> | null = null;
  const lblBase = (id: string) => {
    if (!labels) {
      const ps = team.players || [], n: Record<string, number> = {}, tot: Record<string, number> = {}, out: Record<string, string> = {};
      ps.forEach(p => { const pre = POS_LABEL[(p.roles || [])[0]] || 'P'; tot[pre] = (tot[pre] || 0) + 1; });
      ps.forEach(p => { const pre = POS_LABEL[(p.roles || [])[0]] || 'P'; n[pre] = (n[pre] || 0) + 1; out[p.id] = tot[pre] > 1 ? pre + n[pre] : pre; });
      labels = out;
    }
    return labels[id] || String(id);
  };
  const lbl = (id: string) => (ov.lblOv && ov.lblOv[id]) || lblBase(id);
  const tokTxt = (id: string) => (ov.liveTok && jer(id)) || lbl(id);
  /* position color: middle, outside, opposite (setter and libero keep their own colors) */
  const roleOf = (L: Lineup | null, id: string): string => {
    const ro = P(id).roles || [], lu = L || cur;
    if (ro.includes('M') && !ro.includes('OH') && !ro.includes('OPP')) return 'mid';
    if (ro.includes('S') && !ro.includes('OH') && !ro.includes('M')) return 'opp';
    const si = lu && lu.setters && lu.setters[0] ? lu.order.indexOf(lu.setters[0]) : -1, i = lu ? lu.order.indexOf(id) : -1;
    const k = si >= 0 && i >= 0 ? (i - si + 6) % 6 : -1;
    if (ro.includes('OPP') && !ro.includes('OH')) return 'opp';
    if (ro.includes('OH') && !ro.includes('OPP')) return 'out';
    if (ro.includes('OH') && ro.includes('OPP')) return k === 3 ? 'opp' : 'out';
    if (ro.includes('M')) return 'mid';
    return k === 3 ? 'opp' : (k === 2 || k === 5) ? 'mid' : (k === 1 || k === 4) ? 'out' : '';
  };
  const roleCls = (L: Lineup | null, id: string) => { const r = ov.roleOv && id in ov.roleOv ? ov.roleOv[id] : roleOf(L, id); return r ? 'role-' + r : ''; };
  const G = (code: string) => team.glossary.find(g => g.code === code);
  const shortName = () => { const n = team.name || 'Us'; const w = n.replace(/^\d+(\/\d+)?\s*/, ''); return (w || n).slice(0, 14); };
  return { team, cur, ov, P, pool, tokP, jer, nm, full, lbl, lblBase, tokTxt, roleOf, roleCls, G, shortName };
}

/* ---------- rotations ---------- */
const blankRot = (r: number): Rotation => ({ r, spots: {}, calls: {}, libero: null, note: '' });

/** The rotation, creating it on the (draft) lineup when it's missing. Only call this on data you mean to change. */
export function rotOf(L: Lineup, r: number): Rotation {
  L.rotations[r - 1] = L.rotations[r - 1] || blankRot(r);
  return L.rotations[r - 1];
}
/** The rotation for display, never changing the lineup. */
export const rotView = (L: Lineup, r: number): Rotation => L.rotations[r - 1] || blankRot(r);

/** Default spots for anyone on court without one (zone centers; a libero takes the spot of the player she replaces). */
function missingSpots(L: Lineup, r: number, rot: Rotation): Record<string, Pt> {
  const c = ENG.court(L, r), add: Record<string, Pt> = {};
  Object.entries(c.zones).forEach(([z, id]) => {
    if (rot.spots[id] || add[id]) return;
    if (c.libero && id === c.libero.id && rot.spots[c.libero.replaces]) { add[id] = rot.spots[c.libero.replaces].slice() as Pt; return; }
    const zx = ({ 4: .17, 3: .5, 2: .83, 5: .17, 6: .5, 1: .83 } as Record<string, number>)[z];
    add[id] = [zx, isF(+z) ? .15 : .75];
  });
  return add;
}
/** Draft version: fills missing spots in place. */
export function ensureSpots(L: Lineup, r: number): Rotation {
  const rot = rotOf(L, r);
  Object.assign(rot.spots, missingSpots(L, r, rot));
  return rot;
}
/** Display version: a filled copy when anything is missing, else the rotation itself. */
export function spotted(L: Lineup, r: number): Rotation {
  const rot = rotView(L, r), add = missingSpots(L, r, rot);
  return Object.keys(add).length ? { ...rot, spots: { ...rot.spots, ...add } } : rot;
}
/** A lineup whose rotations all have spots, for display. */
export function spottedLineup(L: Lineup): Lineup {
  let changed = false;
  const rotations = [1, 2, 3, 4, 5, 6].map(r => { const s = spotted(L, r); if (s !== L.rotations[r - 1]) changed = true; return s; });
  return changed ? { ...L, rotations } : L;
}

export function issuesFor(L: Lineup, r: number, team: Team): Issue[] { return ENG.callCheck(L, r, team, spotted(L, r)); }
export function statusOf(iss: Issue[]) {
  const e = iss.filter(i => i.level === 'error').length, w = iss.filter(i => i.level === 'warn').length;
  return e ? { cls: 'err', t: `${e} to fix` } : w ? { cls: 'warn', t: `${w} to check` } : { cls: 'ok', t: 'Legal' };
}
export function lineupStatus(L: Lineup, team: Team) {
  let e = 0, w = 0;
  for (let r = 1; r <= 6; r++) issuesFor(L, r, team).forEach(i => { if (i.level === 'error') e++; else if (i.level === 'warn') w++; });
  return { e, w };
}
export const SXT = (team: Team) => ENG.setterX(team);
