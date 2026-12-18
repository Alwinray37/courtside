/* New / edit lineup dialog: positions → serving order, setters, liberos, DS subs, and building the six rotations.
   Ported from the legacy app.js. The dialog state D is a plain object kept in the store (ui.dlg). */
import { ENG } from '../../engine';
import type { Lineup, Player, System, Team } from '../../domain/types';
import type { LineupDlg } from '../store';
import { ROMAN } from './constants';
import { clone, helpers, rotOf } from './helpers';
import { applySampleTemplate, relineup } from './lineupOps';

export const two8 = (sys: System) => sys === '6-2' || sys === '4-2';
export function posKeys(D: LineupDlg) { return D.midFirst ? ['S', 'MB1', 'OH1', 'OPP', 'MB2', 'OH2'] : ['S', 'OH1', 'MB1', 'OPP', 'OH2', 'MB2']; }
export function posLabel(D: LineupDlg, k: string) {
  return ({ S: two8(D.system) ? 'Setter A' : 'Setter', OH1: 'Outside 1', OH2: 'Outside 2', MB1: 'Middle 1', MB2: 'Middle 2', OPP: two8(D.system) ? 'Setter B (opposite)' : 'Opposite' } as Record<string, string>)[k];
}
export function posRole(D: LineupDlg, k: string) { return k === 'S' || (k === 'OPP' && two8(D.system)) ? 'S' : k === 'OPP' ? 'OPP' : k.startsWith('OH') ? 'OH' : 'M'; }
/* positions → serving order. "Rotation N" = setter (A) in zone N; that rotation becomes R1 */
export function posOrder(D: LineupDlg) { const cyc = posKeys(D).map(k => D.pos[k] || ''), i0 = (D.start || 1) - 1, o: string[] = []; cyc.forEach((id, k) => { o[(i0 + k) % 6] = id; }); return o; }
export function syncPos(D: LineupDlg) {
  D.order = posOrder(D); D.setterA = D.pos.S || '';
  if (two8(D.system)) D.setterB = D.pos.OPP || ''; else if (D.setterB && D.setterB === D.pos.OPP) D.setterB = '';
}
/* players who can take a court spot in this lineup: everyone but the liberos named for it */
export function dlgCourt(D: LineupDlg, team: Team): Player[] { return team.players.filter(p => p.id !== D.l1 && p.id !== D.l2); }
export function autoPos(D: LineupDlg, team: Team) {
  const court = dlgCourt(D, team).sort((a, b) => (a.roles.includes('L') ? 1 : 0) - (b.roles.includes('L') ? 1 : 0)), used = new Set<string>(), pos: Record<string, string> = {};
  const take = (k: string, role: string) => { const pick = court.find(p => !used.has(p.id) && p.roles[0] === role) || court.find(p => !used.has(p.id) && (p.roles as string[]).includes(role)); if (pick) { pos[k] = pick.id; used.add(pick.id); } };
  take('S', 'S'); if (two8(D.system)) take('OPP', 'S'); else take('OPP', 'OPP');
  take('MB1', 'M'); take('MB2', 'M'); take('OH1', 'OH'); take('OH2', 'OH');
  if (D.system === '5-2') { const b = court.find(p => !used.has(p.id) && p.roles.includes('S')); if (b) { D.setterB = b.id; used.add(b.id); } }
  ['S', 'OH1', 'MB1', 'OPP', 'OH2', 'MB2'].forEach(k => { if (!pos[k]) { const p = court.find(q => !used.has(q.id) && !q.roles.includes('S')) || court.find(q => !used.has(q.id)); if (p) { pos[k] = p.id; used.add(p.id); } } });
  D.pos = pos; D.start = 1; D.midFirst = false; return true;
}
export function posFromOrder(D: LineupDlg, team: Team) {
  const P = helpers(team).P;
  const i0 = D.order.indexOf(D.setterA); if (i0 < 0 || D.order.length !== 6) return false;
  const cyc = [0, 1, 2, 3, 4, 5].map(k => D.order[(i0 + k) % 6]), has = (id: string, r: string) => !!id && (P(id).roles as string[]).includes(r);
  D.midFirst = has(cyc[1], 'M') && !has(cyc[1], 'OH') && (has(cyc[2], 'OH') || !has(cyc[2], 'M'));
  D.start = i0 + 1; D.pos = {}; posKeys(D).forEach((k, i) => { D.pos[k] = cyc[i]; }); return true;
}
/* 6-2: a hitter can sub in for each setter while she's in the front row */
export function hitSwaps(D: LineupDlg) {
  return D.system !== '6-2' ? [] : ([[D.setterA, D.hitA], [D.setterB, D.hitB]] as [string, string][]).filter(([s, h]) => s && h && !D.order.includes(h)).map(([starter, sub]) => ({ starter, sub }));
}
/* the lineup the dialog would build, for previews (no spots or calls) */
export function dlgLineup(D: LineupDlg): Lineup {
  const swaps = D.system === '5-2' && D.setterA && D.setterB && !D.order.includes(D.setterB) ? [{ starter: D.setterA, sub: D.setterB }] : hitSwaps(D);
  const setters = D.system === '5-1' ? [D.setterA].filter(Boolean) : [D.setterA, D.setterB].filter(Boolean);
  return { id: '', name: '', system: D.system, order: D.order.slice(), setters, swaps, liberos: [], subs: (D.subs || []).filter(s => s.in && s.out), rotations: [1, 2, 3, 4, 5, 6].map(r => ({ r, spots: {}, calls: {}, libero: null })) };
}
export function libBack(D: LineupDlg, r: number) { const c = ENG.court(dlgLineup(D), r); return [5, 6, 1].map(z => c.zones[z]).filter(id => id && id !== c.setter); }
export function libDefault(D: LineupDlg, r: number, team: Team) {
  const P = helpers(team).P;
  const ds = new Set((D.subs || []).map(s => s.in)), b = libBack(D, r), nb = b.filter(id => !ds.has(id));
  return nb.find(id => P(id).roles.includes('M')) || nb.find(id => P(id).roles.includes('OH')) || nb.find(id => !P(id).roles.includes('S')) || b[0] || '';
}
export function normalizePlan(D: LineupDlg, team: Team) {
  const libs = [D.l1, D.l2].filter(Boolean);
  for (let r = 1; r <= 6; r++) {
    const p = D.plan[r] || (D.plan[r] = { lib: '', rep: '' });
    if (p.lib && !libs.includes(p.lib)) p.lib = libs[0] || '';
    if (p.lib && !libBack(D, r).includes(p.rep)) p.rep = libDefault(D, r, team);
  }
}
/** What the legacy readDlg did after every change: keep the serving order in step with positions, and the libero plan valid. */
export function settle(D: LineupDlg, team: Team) { if (!D.manual) syncPos(D); normalizePlan(D, team); }

/* DS subs: who comes in, for whom, in which rotations */
export const ZNAME: Record<number, string> = { 1: 'right back', 6: 'middle back', 5: 'left back', 4: 'left front', 3: 'middle front', 2: 'right front' };
export const ZSHORT: Record<number, string> = { 1: 'RB', 6: 'MB', 5: 'LB', 4: 'LF', 3: 'MF', 2: 'RF' };
export function dsBench(D: LineupDlg, team: Team) { const sb = D.system === '5-2' ? D.setterB : null, hs = hitSwaps(D).map(x => x.sub); return team.players.filter(p => !D.order.includes(p.id) && p.id !== sb && !hs.includes(p.id) && p.id !== D.l1 && p.id !== D.l2); }
export function dsZone(D: LineupDlg, out: string, r: number): number | undefined { const c = ENG.court({ ...dlgLineup(D), subs: [] }, r); return c.zoneOf[out]; }
export function dsBackRs(D: LineupDlg, out: string) { return [1, 2, 3, 4, 5, 6].filter(r => { const z = dsZone(D, out, r); return z !== undefined && !ENG.isFront(z); }); }
export function dsSummary(D: LineupDlg, s: { in: string; out: string; rs: number[] }, team: Team) {
  if (!s.in || !s.out || !s.rs.length) return '';
  const h = helpers(team);
  const role = h.P(s.out).roles.filter(x => x !== 'S')[0] || '';
  const parts = s.rs.slice().sort((a, b) => a - b).map(r => { const z = dsZone(D, s.out, r); return `R${r} ${z ? ZNAME[z] : '(not on court)'}`; });
  const allBack = s.rs.every(r => { const z = dsZone(D, s.out, r); return z && !ENG.isFront(z); });
  return `${allBack ? 'DS ' : ''}${h.nm(s.in)} in for ${role ? role + ' ' : ''}${h.nm(s.out)}: ${parts.join(', ')}`;
}

/** Start the dialog. Returns null when the team can't make a lineup yet (with the reason). */
export function openDlg(mode: 'new' | 'edit', team: Team, L: Lineup | null): { D: LineupDlg } | { err: string } {
  const court = team.players.filter(p => !p.roles.includes('L'));
  if (team.players.length - Math.min(2, team.players.length - court.length) < 6) return { err: `A lineup needs 6 players who aren’t liberos. ${team.name} has ${court.length}. Add players or fix positions on the Roster tab.` };
  const setters = court.filter(p => p.roles.includes('S')).map(p => p.id);
  const rest = court.filter(p => !setters.includes(p.id)).map(p => p.id);
  let order = setters.slice(0, 1).concat(rest).slice(0, 6), sys: System = '5-1';
  if (setters.length >= 2 && rest.length >= 4) { order = [setters[0], rest[0], rest[1], setters[1], rest[2], rest[3]]; sys = '6-2'; }
  const base = L ? clone(L) : { name: '', system: sys, order, setters: setters.slice(0, sys === '6-2' ? 2 : 1), swaps: [] as Lineup['swaps'], liberos: [] as string[] };
  const libs = team.players.filter(p => p.roles.includes('L')).map(p => p.id);
  const used = L ? [...new Set(L.rotations.map(x => x && x.libero && x.libero.id).filter(Boolean) as string[])] : [];
  const l1 = (L ? (L.liberos || [])[0] || used[0] : libs[0]) || '', l2 = (L ? (L.liberos || [])[1] || used.find(x => x !== l1) : libs[1]) || '';
  const plan: LineupDlg['plan'] = {};
  for (let r = 1; r <= 6; r++) { const lb = L && L.rotations[r - 1] && L.rotations[r - 1].libero; plan[r] = lb ? { lib: lb.id, rep: lb.replaces } : { lib: L ? '' : l1, rep: '' }; }
  const sw = base.swaps || [];
  const D: LineupDlg = { mode, name: mode === 'new' ? '' : base.name, system: base.system, order: base.order.slice(),
    setterA: (base.system === '5-2' && sw[0] && sw[0].starter) || base.setters[0] || '', setterB: (base.system === '5-2' && sw[0] && sw[0].sub) || base.setters[1] || '',
    hitA: base.system === '6-2' ? (sw.find(x => x.starter === base.setters[0]) || { sub: '' }).sub || '' : '', hitB: base.system === '6-2' ? (sw.find(x => x.starter === base.setters[1]) || { sub: '' }).sub || '' : '',
    l1, l2, plan, subs: L ? clone(L.subs || []).map(s => ({ in: s.in, out: s.out, rs: s.rs })) : [], passers: 3, err: '', manual: false, start: 1, midFirst: false, pos: {} };
  if (!(L ? posFromOrder(D, team) : autoPos(D, team))) D.manual = true;
  if (!D.manual) syncPos(D);
  normalizePlan(D, team);
  return { D };
}

/** Switching offense keeps players where they make sense (a second setter moves to the opposite spot, and back). */
export function switchSystem(D: LineupDlg, sys: System, team: Team) {
  const was = D.system, P = helpers(team).P; D.system = sys; D.err = '';
  if (!D.manual && two8(D.system) !== two8(was)) {
    if (two8(D.system)) {
      const b = D.setterB && D.setterB !== D.pos.S ? D.setterB : (team.players.find(p => p.roles.includes('S') && p.id !== D.pos.S) || { id: '' }).id;
      if (b) { const k = posKeys(D).find(k => D.pos[k] === b); if (k) D.pos[k] = D.pos.OPP; D.pos.OPP = b; }
    } else {
      D.setterB = '';
      if (D.pos.OPP && P(D.pos.OPP).roles[0] === 'S') {
        const o = team.players.find(p => !p.roles.includes('L') && p.roles.includes('OPP') && !Object.values(D.pos).includes(p.id));
        if (o) { if (D.system === '5-2') D.setterB = D.pos.OPP; D.pos.OPP = o.id; }
      }
    }
  }
  settle(D, team);
}

/** Build (or rebuild) the lineup. Returns an error message, or the new lineup. */
export function buildFromDlg(D: LineupDlg, team: Team, existing: Lineup | null): string | Lineup {
  const nm = helpers(team).nm;
  if (!D.name.trim()) return 'Give the lineup a name.';
  if (!D.manual && !D.order.every(Boolean)) return 'Pick a player for every position.';
  if ([D.l1, D.l2].some(x => x && D.order.includes(x))) return `${nm([D.l1, D.l2].find(x => x && D.order.includes(x))!)} is named as a libero and also has a court position. Pick one.`;
  if (new Set(D.order).size !== 6) return D.manual ? 'Each player can only be in the serving order once.' : 'The same player is in two positions.';
  const ia = D.order.indexOf(D.setterA), ib = D.order.indexOf(D.setterB);
  let setters: string[] = [], swaps: Lineup['swaps'] = [];
  if (D.system === '5-1') { if (ia < 0) return 'Put the setter in the serving order.'; setters = [D.setterA]; }
  else if (D.system === '5-2') {
    if (ia < 0) return 'Setter A has to be in the serving order.';
    if (!D.setterB || ib >= 0) return 'Setter B has to be on the bench, not in the serving order.';
    setters = [D.setterA, D.setterB]; swaps = [{ starter: D.setterA, sub: D.setterB }];
  } else {
    if (ia < 0 || ib < 0) return 'Both setters have to be in the serving order.';
    if (Math.abs(ia - ib) !== 3) return `The two setters need to be opposite each other: three spots apart (now ${ROMAN[ia]} and ${ROMAN[ib]}).`;
    setters = [D.setterA, D.setterB];
    if (D.system === '6-2') {
      if (D.hitA && D.hitA === D.hitB) return `${nm(D.hitA)} can’t sub for both setters. A sub can only go back in for the player she replaced, so pick two different hitters.`;
      if ([D.hitA, D.hitB].some(h => h && D.order.includes(h))) return 'A front-row hitter sub has to come off the bench, not from the positions above.';
      swaps = hitSwaps(D);
    }
  }
  const subs = (D.subs || []).filter(s => s.in && s.out && s.rs.length).map(s => ({ in: s.in, out: s.out, rs: s.rs.slice().sort() }));
  if (subs.some(s => D.order.includes(s.in))) return 'A DS has to come off the bench, not from the serving order.';
  const L: Lineup = { id: D.mode === 'edit' && existing ? existing.id : 'l' + Date.now().toString(36), name: D.name.trim(), system: D.system, order: D.order.slice(), setters, swaps, subs,
    liberos: [D.l1, D.l2].filter(Boolean), rotations: [], source: `Built ${new Date().toLocaleDateString()}`, sort: D.mode === 'edit' && existing ? (existing.sort || 0) : Date.now() };
  for (let r = 1; r <= 6; r++) {
    L.rotations.push({ r, spots: {}, calls: {}, libero: null, note: '' });
    const pl = D.plan[r];
    if (pl && pl.lib) {
      const c = ENG.court(L, r), back = [5, 6, 1].map(z => c.zones[z]).filter(id => id !== c.setter);
      if (back.includes(pl.rep)) L.rotations[r - 1].libero = { id: pl.lib, replaces: pl.rep };
    }
    const R = L.rotations[r - 1];
    R.passers = ENG.defaultPassers(L, r, team, D.passers);
    R.spots = ENG.formation(L, r, team, D.passers).spots;
    R.calls = ENG.defaultCalls(L, r, team);
    R.spots = ENG.formationFor(L, r, team, R.calls, ENG.passersOf(L, r, team, R), R);
    applySampleTemplate(L, r, R, team);
  }
  return L;
}

/** Edit without rebuilding: apply DS subs; re-line the rotations that changed. Returns the rotations changed. */
export function applySubs(L: Lineup, D: LineupDlg, team: Team) {
  const subs = (D.subs || []).filter(s => s.in && s.out && s.rs.length && !L.order.includes(s.in)).map(s => ({ in: s.in, out: s.out, rs: s.rs.slice().sort() }));
  const before = [1, 2, 3, 4, 5, 6].map(r => ENG.court(L, r));
  L.subs = subs;
  const changed: number[] = [];
  for (let r = 1; r <= 6; r++) {
    const c0 = before[r - 1], c1 = ENG.court(L, r), rot = rotOf(L, r);
    const gone = Object.values(c0.zones).filter(id => c1.zoneOf[id] === undefined), came = Object.values(c1.zones).filter(id => c0.zoneOf[id] === undefined);
    if (!gone.length && !came.length) continue;
    changed.push(r);
    gone.forEach(id => {
      const z = c0.zoneOf[id], nu = c1.zones[z];
      if (rot.spots[id] && nu) rot.spots[nu] = rot.spots[id].slice() as [number, number];
      delete rot.spots[id]; delete rot.calls[id];
      if (rot.passers) rot.passers = rot.passers.map(x => x === id ? nu : x).filter(Boolean);
      if (rot.libero && rot.libero.replaces === id && nu) rot.libero.replaces = nu;
    });
    relineup(L, r, rot, team);
  }
  return changed;
}
/** Edit without rebuilding: apply the libero plan. Returns how many rotations changed. */
export function applyLiberoPlan(L: Lineup, D: LineupDlg, team: Team) {
  let n = 0;
  L.liberos = [D.l1, D.l2].filter(Boolean);
  for (let r = 1; r <= 6; r++) {
    const rot = rotOf(L, r), pl = D.plan[r] || { lib: '', rep: '' }, cur = rot.libero;
    const base = ENG.court({ ...L, rotations: L.rotations.map((x, i) => i === r - 1 ? { ...x, libero: null } : x) }, r);
    const back = [5, 6, 1].map(z => base.zones[z]).filter(id => id !== base.setter);
    const want = pl.lib && back.includes(pl.rep) ? { id: pl.lib, replaces: pl.rep } : null;
    if (JSON.stringify(want) === JSON.stringify(cur || null)) continue;
    n++;
    if (cur && cur.id && (!want || want.id !== cur.id)) delete rot.spots[cur.id];
    rot.libero = want;
    if (want) { delete rot.calls[want.id]; if (rot.calls[want.replaces]) delete rot.calls[want.replaces]; if (rot.passers) rot.passers = rot.passers.filter(x => x !== want.replaces); if (rot.spots[want.replaces]) rot.spots[want.id] = rot.spots[want.replaces].slice() as [number, number]; }
    relineup(L, r, rot, team);
  }
  return n;
}
