/* Operations that change a lineup: subs, libero plans, auto-fix, board lines, defense spots.
   They work on Immer drafts (plain mutation) and never touch the DOM. Ported from the legacy app.js and board.js. */
import { ENG } from '../../engine';
import type { AttackLine, Lineup, Pt, Rotation, Team } from '../../domain/types';
import { SAMPLE_LINEUP } from './constants';
import { clone, ensureSpots, helpers, isF, rotOf, rotView } from './helpers';

/* ---------- free attack lines (Board): one per player, stored per rotation as rot.lines[id] = { to: [x, y], off: [dx, dy] }.
   off bends the line: the curve's control point is the straight midpoint plus off. Until a rotation's lines are edited they come from the set calls. */
export function derivedLines(L: Lineup, r: number, team: Team, rot: Rotation = rotView(L, r)): Record<string, AttackLine> {
  const c = ENG.court(L, r), out: Record<string, AttackLine> = {};
  Object.values(c.zones).forEach(id => {
    const code = rot.calls[id], g = code && team.glossary.find(x => x.code === code), sp = rot.spots[id];
    if (!g || !sp || id === c.setter) return;
    const to: Pt = g.row === 'F' ? [g.x, 0.05] : [g.x, ENG.ATTACK_LINE + 0.07];
    const ctrl = [sp[0], to[1] + (sp[1] - to[1]) * 0.45], mid = [(sp[0] + to[0]) / 2, (sp[1] + to[1]) / 2];
    out[id] = { to, off: [+(ctrl[0] - mid[0]).toFixed(3), +(ctrl[1] - mid[1]).toFixed(3)] };
  });
  return out;
}
export const linesOf = (L: Lineup, r: number, team: Team, rot: Rotation = rotView(L, r)) => rot.lines || derivedLines(L, r, team, rot);
export function linesMat(L: Lineup, r: number, team: Team) { const rot = rotOf(L, r); if (!rot.lines) rot.lines = derivedLines(L, r, team, rot); return rot.lines; }
export function toggleLine(L: Lineup, r: number, team: Team, id: string) {
  const lines = linesMat(L, r, team), sp = rotOf(L, r).spots[id], z = ENG.court(L, r).zoneOf[id];
  if (lines[id]) delete lines[id];
  else if (sp) lines[id] = { to: [sp[0], isF(z) ? 0.05 : ENG.ATTACK_LINE + 0.07], off: [0, 0] };
}

/* ---------- sample template and default spots ---------- */
/* new lineups reuse the sample lineup's hand-tuned positions, passers and attack calls for every rotation where the setter is in the back row
   (zone 1 = the sample's rotation 1, zone 6 = rotation 2, zone 5 = rotation 3). That makes a 6-2 look like the 5-1 in those rotations. */
export function applySampleTemplate(L: Lineup, r: number, R: Pick<Rotation, 'spots' | 'calls' | 'passers'>, team: Team) {
  const c = ENG.court(L, r); if (!c.setter) return;
  const h = helpers(team);
  const sz = c.zoneOf[c.setter], tr = ({ 1: 1, 6: 2, 5: 3 } as Record<number, number>)[sz]; if (!tr) return;
  const T = SAMPLE_LINEUP, tc = ENG.court(T, tr), tR = T.rotations[tr - 1];
  const spots: Record<string, Pt> = {}, calls: Record<string, string> = {}, passers: string[] = [];
  for (let z = 1; z <= 6; z++) {
    const id = c.zones[z], tid = tc.zones[z];
    if (!id || !tid || !tR.spots[tid]) return;
    spots[id] = tR.spots[tid].slice() as Pt;
    const code = tR.calls[tid], g = code && team.glossary.find(x => x.code === code);
    if (g && isF(z) && id !== c.setter && !ENG.cantRun(h.P(id), g)) calls[id] = code;
    if ((tR.passers || []).includes(tid)) passers.push(id);
  }
  if (ENG.overlap(c, spots, h.nm).some(o => !o.tight)) return;       // never swap in an illegal formation
  R.spots = spots; R.calls = calls; if (passers.length >= 2) R.passers = passers;
}
/* default serve-receive spots for a rotation, as building the lineup would place them: the formation for its set calls,
   or the hand-tuned template when it fits and its calls match this rotation's calls (so set calls are never changed) */
export function defaultSpots(L: Lineup, r: number, rot: Rotation, team: Team) {
  const spots = ENG.formationFor(L, r, team, rot.calls, ENG.passersOf(L, r, team, rot), rot);
  const T = { spots, calls: clone(rot.calls || {}), passers: rot.passers };
  applySampleTemplate(L, r, T, team);
  const key = (o: object) => JSON.stringify(Object.entries(o || {}).sort());
  return T.spots !== spots && key(T.calls) === key(rot.calls) ? T.spots : spots;
}
export const relineup = (L: Lineup, r: number, rot: Rotation, team: Team) => { rot.spots = ENG.formationFor(L, r, team, rot.calls, ENG.passersOf(L, r, team, rot), rot); };

/* ---------- subs made right in a rotation (DS for passing, a new hitter for the front row) ---------- */
function migrateRot(L: Lineup, r: number, c0: ReturnType<typeof ENG.court>, team: Team) {
  const c1 = ENG.court(L, r), rot = rotOf(L, r), h = helpers(team);
  Object.entries(c0.zones).forEach(([z, oldId]) => {
    const nu = c1.zones[+z]; if (nu === oldId) return;
    if (rot.spots[oldId]) rot.spots[nu] = rot.spots[oldId].slice() as Pt;
    delete rot.spots[oldId];
    const code = rot.calls[oldId], g = code && h.G(code); delete rot.calls[oldId];
    if (g && (g.row === 'F' ? isF(+z) : (h.P(nu).backRow || isF(+z)))) rot.calls[nu] = code;     // she takes over the call if she can run it
    if (rot.passers) rot.passers = rot.passers.map(x => x === oldId ? nu : x);
    if (rot.cover) { const cv = rot.cover; if (cv[oldId]) { cv[nu] = cv[oldId]; delete cv[oldId]; } Object.keys(cv).forEach(k => { if (cv[k] === oldId) cv[k] = nu; }); }
    if (rot.sr) { if (rot.sr.showGo === oldId) rot.sr.showGo = nu; if (rot.sr.hide) rot.sr.hide = rot.sr.hide.map(x => x === oldId ? nu : x); }
  });
  if (rot.libero && c1.zoneOf[rot.libero.id] === undefined && c0.zoneOf[rot.libero.id] !== undefined) rot.libero = null;
  relineup(L, r, rot, team);
}
export function subIn(L: Lineup, r: number, out: string, inn: string, team: Team) {
  ensureSpots(L, r);
  const c0 = ENG.court(L, r), prev = clone(L.subs || []), prevRot = clone(rotOf(L, r));
  L.subs = L.subs || [];
  const cur = L.subs.find(s => s.in === out && s.rs.includes(r));                 // swapping one sub for another: the starter's spot
  const starter = cur ? cur.out : out;
  if (cur) cur.rs = cur.rs.filter(x => x !== r);
  let ex = L.subs.find(s => s.in === inn && s.out === starter);
  if (ex) { if (!ex.rs.includes(r)) ex.rs = ex.rs.concat(r).sort(); } else { ex = { in: inn, out: starter, rs: [r] }; L.subs.push(ex); }
  const code = rotOf(L, r).calls[starter]; if (code) { ex.keep = ex.keep || {}; ex.keep[r] = code; }     // remember her call for when she comes back
  L.subs = L.subs.filter(s => s.rs.length);
  migrateRot(L, r, c0, team);
  return { prev, prevRot };
}
export function subOut(L: Lineup, r: number, inn: string, team: Team) {
  ensureSpots(L, r);
  const c0 = ENG.court(L, r), prev = clone(L.subs || []), prevRot = clone(rotOf(L, r));
  let back: { id: string; code?: string } | null = null;
  (L.subs || []).forEach(s => { if (s.in === inn && s.rs.includes(r)) { s.rs = s.rs.filter(x => x !== r); back = { id: s.out, code: s.keep && s.keep[r] }; if (s.keep) delete s.keep[r]; } });
  L.subs = (L.subs || []).filter(s => s.rs.length);
  migrateRot(L, r, c0, team);
  const b = back as { id: string; code?: string } | null;
  if (b && b.code) { const rot = rotOf(L, r); rot.calls[b.id] = b.code; relineup(L, r, rot, team); }
  return { prev, prevRot };
}

/* ---------- auto-fix ---------- */
export function fixRotations(L: Lineup, rs: number[], team: Team) {
  const items: { r: number; changes: string[]; remaining: string[]; prev: Rotation; moves: Record<string, [Pt, Pt]> }[] = [];
  rs.forEach(r => {
    ensureSpots(L, r);
    const f = ENG.autoFix(L, r, team);
    if (!f.changes.length) return;
    const prevSpots = L.rotations[r - 1].spots, moves: Record<string, [Pt, Pt]> = {};
    Object.keys(f.rot.spots).forEach(id => { const a0 = prevSpots[id], b0 = f.rot.spots[id]; if (a0 && (Math.abs(a0[0] - b0[0]) + Math.abs(a0[1] - b0[1]) > 0.005)) moves[id] = [clone(a0), clone(b0)]; });
    items.push({ r, changes: f.changes, remaining: f.remaining, prev: clone(L.rotations[r - 1]), moves });
    L.rotations[r - 1] = f.rot;
  });
  return items;
}

/* ---------- Board libero modes: none, in for the back-row MB, in for the back-row OH (zones 5, 6, 1 only, never the setter).
   Spots are shared: the libero stands where the player she replaces stood, and that player gets the libero's spot back when she returns. */
export function libModeOf(L: Lineup, team: Team) {
  const R = L.rotations.find(x => x && x.libero && x.libero.id); if (!R || !R.libero) return 'none';
  return (helpers(team).P(R.libero.replaces).roles || []).includes('OH') ? 'oh' : 'mb';
}
function libIdOf(L: Lineup, team: Team) {
  const R = L.rotations.find(x => x && x.libero && x.libero.id);
  return (L.liberos || [])[0] || (R && R.libero && R.libero.id) || (team.players.find(p => (p.roles || []).includes('L')) || { id: null }).id || null;
}
export function withLibMode(L0: Lineup, mode: string, team: Team): Lineup {
  const L = clone(L0), lid = libIdOf(L, team), P = helpers(team).P;
  L.rotations.forEach((R, i) => {
    if (!R) return;
    R.spots = R.spots || {}; R.calls = R.calls || {};
    if (R.libero && R.libero.id) {           // take the libero off
      const x = R.libero.replaces, l = R.libero.id;
      if (R.spots[l]) R.spots[x] = R.spots[l]; delete R.spots[l];
      R.passers = (R.passers || []).map(q => q === l ? x : q);
      const k = R.libKeep && R.libKeep[x];
      if (k) { if (k.call) R.calls[x] = k.call; if (k.line) { R.lines = R.lines || {}; R.lines[x] = k.line; } delete R.libKeep![x]; }
    }
    R.libero = null;
    if (mode === 'none' || !lid) return;
    const c = ENG.court(L, i + 1), want = mode === 'oh' ? 'OH' : 'M';
    const y = [5, 6, 1].map(z => c.zones[z]).find(id => id && id !== c.setter && (P(id).roles as string[] || []).includes(want));
    if (!y) return;
    if (R.spots[y]) R.spots[lid] = R.spots[y]; delete R.spots[y];
    R.passers = (R.passers || []).map(q => q === y ? lid : q);
    if (R.calls[y] || (R.lines && R.lines[y])) { R.libKeep = R.libKeep || {}; R.libKeep[y] = { call: R.calls[y], line: R.lines && R.lines[y] }; delete R.calls[y]; if (R.lines) delete R.lines[y]; }
    R.libero = { id: lid, replaces: y };
  });
  if (lid && !(L.liberos || []).includes(lid)) L.liberos = [lid].concat(L.liberos || []);
  return L;
}

/* ---------- Defense: base defensive spots after the serve.
   Front row at the net: setter/opposite zone 2, middle zone 3, outside zone 4.
   Back row: setter/opposite zone 1 and zone 5 just behind the 10-foot line, zone 6 deep.
   The libero takes zone 5 first, so a back-row middle playing with her moves to zone 6. */
const DEF_XY: Record<number, Pt> = { 4: [0.13, 0.09], 3: [0.5, 0.09], 2: [0.87, 0.09], 5: [0.12, 0.43], 6: [0.5, 0.88], 1: [0.88, 0.43] };
const DEF_PREF: Record<'F' | 'B', Record<string, number[]>> = {
  F: { opp: [2, 3, 4], mid: [3, 4, 2], out: [4, 3, 2], '': [4, 3, 2] },
  B: { lib: [5, 6, 1], opp: [1, 6, 5], mid: [5, 6, 1], out: [6, 5, 1], '': [6, 5, 1] }
};
const DEF_ORDER = ['lib', 'opp', 'mid', 'out', ''];
export function defenseSpots(L: Lineup, r: number, team: Team): Record<string, Pt> {
  const c = ENG.court(L, r), out: Record<string, Pt> = {}, taken = new Set<number>(), h = helpers(team, L);
  const kindOf = (id: string) => c.libero && c.libero.id === id ? 'lib' : id === c.setter ? 'opp' : h.roleOf(L, id) || '';
  Object.entries(c.zones).map(([z, id]) => ({ id, row: (isF(+z) ? 'F' : 'B') as 'F' | 'B', k: kindOf(id) }))
    .sort((a, b) => DEF_ORDER.indexOf(a.k) - DEF_ORDER.indexOf(b.k))
    .forEach(p => { const z = (DEF_PREF[p.row][p.k] || DEF_PREF[p.row]['']).find(z => !taken.has(z))!; taken.add(z); out[p.id] = DEF_XY[z].slice() as Pt; });
  return out;
}
/** Rotation base (zones 4-3-2 / 5-6-1). */
export const BASE_XY: Record<number, Pt> = { 4: [0.17, 0.24], 3: [0.5, 0.24], 2: [0.83, 0.24], 5: [0.17, 0.68], 6: [0.5, 0.68], 1: [0.83, 0.68] };
