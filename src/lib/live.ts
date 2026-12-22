/* ---------- live set ----------
   The set is tracked by serving-order spot ("slot" 0-5, the lineup's order). Each slot keeps its position (S1, OH1, MB1...),
   so whoever stands in a slot plays that position: spots, calls and lines follow the slot, not the player.
   Rule: once a player has played a slot this set she can only come back into that slot (override for injuries).
   Ported from the legacy live-set.js; these work on Immer drafts. */
import type { Game, GameFormat, Lineup, LiveSet, LiveSubDue, Rotation, SetRec, Side, Team } from '../domain/types';
import type { LiveSetup } from '../store';
import { ENG } from '../engine';
import { clone, helpers, isF } from './helpers';
import { DEFAULT_FORMAT, OUT, labelOf, setWinner, targetFor } from './stats';

export const zoneOfSlot = (k: number, r: number) => [1, 2, 3, 4, 5, 6][((k - (r - 1)) % 6 + 6) % 6];
export const slotInZone = (z: number, r: number) => [0, 1, 2, 3, 4, 5].find(k => zoneOfSlot(k, r) === z)!;

export function histPush(st: LiveSet) { const snap = clone(st) as Partial<LiveSet>; delete snap.hist; st.hist.push(snap as Omit<LiveSet, 'hist'>); if (st.hist.length > 80) st.hist.shift(); }

// the position a slot plays in rotation r. The lineup's own changes move with the spot (in a 6-2 the OP spot plays S2 in R4-6),
// whoever is standing there. Subs are only made by you, by hand or from your planned subs.
function labAt(L: Lineup, k: number, r: number) {
  const t = L.order[k];
  const sw = (L.swaps || []).find(x => x.starter === t);
  if (sw && isF(zoneOfSlot(k, r))) return sw.sub;
  const sb = (L.subs || []).find(x => x.in && x.out === t && (x.rs || []).includes(r));
  return sb ? sb.in : t;
}
export function syncLab(L: Lineup, st: LiveSet) { st.lab = [0, 1, 2, 3, 4, 5].map(k => labAt(L, k, st.r)); }
export const labsFor = (L: Lineup, r: number) => [0, 1, 2, 3, 4, 5].map(k => labAt(L, k, r));

/** The rotation across from r (1↔4, 2↔5, 3↔6), where a planned sub is reversed. */
export const oppositeRot = (r: number) => (r + 2) % 6 + 1;

// your planned subs ("P1 for P2 in R1") that are due in this rotation, then their reversals ("P2 back for P1" in R4).
// A reversal only comes up when the sub was made (the player who came in is still on court and the starter is on the bench).
function liveDue(L: Lineup, st: LiveSet, team: Team): LiveSubDue[] {
  const ev: LiveSubDue[] = [], seen = new Set<number>(), h = helpers(team);
  const plans = st.plans || [], back = plans.map(p => ({ in: p.out, out: p.in, r: oppositeRot(p.r) }));
  plans.concat(back).forEach(p => {
    if (p.r !== st.r) return;
    const k = st.slots.indexOf(p.out);
    if (k < 0 || seen.has(k) || st.slots.includes(p.in) || p.in === st.lib) return;
    seen.add(k); const tie = st.tie[p.in];
    ev.push({ k, inId: p.in, outId: p.out, blocked: tie !== undefined && tie !== k, tieName: tie !== undefined ? h.lblBase(L.order[tie]) : '' });
  });
  return ev;
}
function pairUp(st: LiveSet, a: string, b: string) { st.partner = st.partner || {}; st.partner[a] = b; st.partner[b] = a; }

// the lineup as it really is on court this set
export function liveLineup(L: Lineup, st: LiveSet): Lineup {
  const slotOfT = (t: string) => {
    const k = L.order.indexOf(t); if (k >= 0) return k;
    const sb = (L.subs || []).find(x => x.in === t); if (sb) return L.order.indexOf(sb.out);
    const sw = (L.swaps || []).find(x => x.sub === t); if (sw) return L.order.indexOf(sw.starter);
    return -1;
  };
  const libT = new Set(L.liberos || []);
  const mapId = (t: string | null | undefined): string | null => !t ? null : libT.has(t) ? st.lib : (k => k >= 0 ? st.slots[k] : null)(slotOfT(t));
  const mapObj = <T>(o: Record<string, T> | undefined) => { const out: Record<string, T> = {}; Object.entries(o || {}).forEach(([t, v]) => { const id = mapId(t); if (id && out[id] === undefined) out[id] = clone(v); }); return out; };
  const rotations = L.rotations.map((R): Rotation => {
    if (!R) return R;
    const spots = mapObj(R.spots);
    let libero: Rotation['libero'] = null;
    if (R.libero) { const rep = mapId(R.libero.replaces); if (st.lib && rep) libero = { id: st.lib, replaces: rep }; else if (rep && R.spots[R.libero.id]) spots[rep] = R.spots[R.libero.id].slice() as [number, number]; }
    return { ...R, spots, calls: mapObj(R.calls), lines: R.lines ? mapObj(R.lines) : undefined, passers: (R.passers || []).map(mapId).filter(Boolean) as string[], libero,
      sr: R.sr ? { showGo: mapId(R.sr.showGo), hide: (R.sr.hide || []).map(mapId).filter(Boolean) as string[] } : undefined };
  });
  const setters = st.slots.filter((_, k) => (L.setters || []).includes(st.lab[k]));
  return { ...L, order: st.slots.slice(), swaps: [], subs: [], setters, liberos: st.lib ? [st.lib] : [], rotations };
}
export function liveOverrides(L: Lineup, st: LiveSet, team: Team) {
  const h = helpers(team, L), lo: Record<string, string> = {}, ro: Record<string, string> = {};
  st.slots.forEach((id, k) => { lo[id] = h.lblBase(st.lab[k]); ro[id] = h.roleOf(L, st.lab[k]); });
  if (st.lib) lo[st.lib] = h.lblBase((L.liberos || [])[0] || '') || 'L';
  return { lblOv: lo, roleOv: ro, liveTok: true };
}

/* starting six (before the set) */
export function setupFor(L: Lineup, team: Team, live: LiveSet | null, lastSet: LiveSet | null): LiveSetup {
  // last set's setup: the one in progress or just ended, else the last one started with this lineup (saved on the lineup)
  const prev = live && live.lu === L.id ? live : lastSet && lastSet.lu === L.id ? lastSet : L.liveStart || null;
  const h = helpers(team);
  const ok = !!prev && prev.start && prev.start.length === 6 && prev.start.every(id => h.pool().some(p => p.id === id));
  return { lu: L.id, r: prev ? prev.startR || 1 : 1, slots: ok ? prev!.start.slice() : L.order.map(h.tokP), lib: prev && ok ? prev.lib : h.tokP((L.liberos || [])[0] || '') || null,
    them: prev && prev.names ? prev.names.them : 'Them', plans: prev && prev.plans ? clone(prev.plans) : [], sel: null };
}
export function liveNew(L: Lineup, U: LiveSetup, serving: 'us' | 'them'): LiveSet {
  const st: LiveSet = { lu: L.id, r: U.r, startR: U.r, serving, us: 0, them: 0, subs: 0, start: U.slots.slice(), slots: U.slots.slice(), lab: [], lib: U.lib,
    tie: {}, partner: {}, plans: clone(U.plans || []), names: { them: U.them || 'Them' }, log: [], hist: [], pending: null };
  st.slots.forEach((id, k) => { st.tie[id] = k; });
  syncLab(L, st);
  st.log.unshift(`Start: ${serving === 'us' ? 'we serve' : 'we receive'} in rotation ${U.r}`);
  return st;
}
function afterRotate(L: Lineup, st: LiveSet, why: string, team: Team) {
  syncLab(L, st);
  const ev = liveDue(L, st, team), nm = helpers(team).nm;
  st.log.unshift(`${st.us}-${st.them} ${why}${ev.length ? `. Planned sub: ${ev.map(e => `${nm(e.inId)} for ${nm(e.outId)}`).join(', ')}` : ''}`);
  if (ev.length) st.pending = { ev };
}
export function livePoint(L: Lineup, st: LiveSet, us: boolean, team: Team) {
  if (st.pending) return;
  histPush(st);
  if (us) {
    st.us++;
    if (st.serving === 'them') { st.r = st.r % 6 + 1; st.serving = 'us'; afterRotate(L, st, `Side out → rotation ${st.r}`, team); }
    else st.log.unshift(`${st.us}-${st.them} Point on our serve`);
  } else {
    st.them++;
    if (st.serving === 'us') { st.serving = 'them'; st.log.unshift(`${st.us}-${st.them} Lost serve. Receiving in rotation ${st.r}`); }
    else st.log.unshift(`${st.us}-${st.them} Their point`);
  }
}
export function liveSetRot(L: Lineup, st: LiveSet, r: number, serving: 'us' | 'them', team: Team) {
  histPush(st);
  st.r = r; st.serving = serving;
  afterRotate(L, st, `Rotation set to ${r} (${serving === 'us' ? 'we serve' : 'we receive'})`, team);
}
export function liveSubAnswer(st: LiveSet, picked: Set<number>, team: Team) {
  if (!st.pending) return;
  const h = helpers(team);
  histPush(st);
  const made: string[] = [], skipped: string[] = [];
  st.pending.ev.forEach(e => {
    const text = `${h.nm(e.inId)} in for ${h.nm(e.outId)} at ${h.lblBase(st.lab[e.k])}`;
    if (picked.has(e.k)) { st.slots[e.k] = e.inId; if (st.tie[e.inId] === undefined) st.tie[e.inId] = e.k; pairUp(st, e.inId, e.outId); st.subs++; made.push(text + (e.blocked ? ' (override)' : '')); }
    else skipped.push(text);
  });
  if (made.length) st.log.unshift(`Sub: ${made.join(', ')}`);
  if (skipped.length) st.log.unshift(`Sub skipped: ${skipped.join(', ')}`);
  st.pending = null;
}
export function liveManualSub(st: LiveSet, k: number, id: string, override: boolean, team: Team) {
  const h = helpers(team);
  histPush(st);
  const out = st.slots[k];
  st.slots[k] = id;
  if (st.tie[id] === undefined) st.tie[id] = k;
  pairUp(st, id, out);
  st.subs++;
  st.log.unshift(`Sub: ${h.nm(id)} in for ${h.nm(out)} at ${h.lblBase(st.lab[k])}${override ? ' (override, injury)' : ''}`);
}

/* ---------- games: one event per rally, logged on the game's current set ---------- */
export function newGame(teamId: string, opponent: string, lineupId: string, format: GameFormat = DEFAULT_FORMAT): Game {
  return { id: 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), teamId, opponent: opponent || 'Them', date: new Date().toISOString(), lineupId,
    format: clone(format), sets: [], winner: null, status: 'live' };
}
export function newSetRec(g: Game, startRotation: number, startServe: Side): SetRec {
  const n = g.sets.length + 1;
  return { n, target: targetFor(g.format, n), startRotation, startServe, events: [], subs: [], final: null, winner: null };
}
/** Our six actually on court right now (subs and libero applied; the libero never serves) and the three in the front row. */
export function onCourtOf(L: Lineup, st: LiveSet): { onCourt: string[]; frontRow: string[] } {
  const c = ENG.court(liveLineup(L, st), st.r), z: Record<number, string> = { ...c.zones };
  if (st.serving === 'us' && c.libero && c.libero.zone === 1) z[1] = c.libero.replaces;
  return { onCourt: [1, 2, 3, 4, 5, 6].map(k => z[k]).filter(Boolean), frontRow: [2, 3, 4].map(k => z[k]).filter(Boolean) };
}
/** The rotation and server after a rally, from the rally before it (for resuming a set). */
export function afterEvent(e: { pointTo: Side; serving: Side; rotation: number }) {
  return { r: e.pointTo === 'us' && e.serving === 'them' ? e.rotation % 6 + 1 : e.rotation, serving: e.pointTo };
}
export const setOver = (st: LiveSet, set: SetRec | null, winBy = 2) => !!set && !set.final && !!setWinner(st.us, st.them, set.target, winBy);
const syncCounts = (st: LiveSet, set: SetRec | null) => { if (set) { st.evN = set.events.length; st.subN = set.subs.length; } };

/** A rally ends with `code` (credited to playerId, or null for a team outcome): score it with the usual live set rules and log the event. */
export function liveRally(L: Lineup, st: LiveSet, set: SetRec | null, code: string, playerId: string | null, team: Team, winBy = 2): boolean {
  const o = OUT[code]; if (!o || st.pending || setOver(st, set, winBy)) return false;
  syncLab(L, st);
  const before = { serving: st.serving, rotation: st.r, ...onCourtOf(L, st) };
  syncCounts(st, set);
  livePoint(L, st, o.to === 'us', team);
  const sc = `${st.us}-${st.them} `, i = st.log.findIndex(l => l.startsWith(sc));
  if (!o.other && i >= 0) { const h = helpers(team); st.log[i] = sc + labelOf(code) + (playerId ? ` (${h.jer(playerId) ? '#' + h.jer(playerId) + ' ' : ''}${h.nm(playerId)})` : '') + '. ' + st.log[i].slice(sc.length); }
  if (set) {
    set.events.push({ i: set.events.length, t: new Date().toISOString(), code, playerId, pointTo: o.to, ...before, scoreAfter: { us: st.us, them: st.them } });
    st.evN = set.events.length;
  }
  return true;
}
/** Run a sub (manual or planned) and log who came in for whom on the game's set. */
export function withSubLog(st: LiveSet, set: SetRec | null, run: () => void) {
  syncCounts(st, set);
  const before = st.slots.slice();
  run();
  if (!set) return;
  st.slots.forEach((id, k) => { if (id !== before[k]) set.subs.push({ at: set.events.length, out: before[k], in: id }); });
  st.subN = set.subs.length;
}
/** Undo the last thing done in the set: the live state steps back, and the set's events and subs are trimmed to match. */
export function liveUndo(st: LiveSet, set: SetRec | null): LiveSet | null {
  const prev = st.hist.pop(); if (!prev) return null;
  if (set && !set.final) {
    if (prev.evN !== undefined && set.events.length > prev.evN) set.events.splice(prev.evN);
    if (prev.subN !== undefined && set.subs.length > prev.subN) set.subs.splice(prev.subN);
  }
  return { ...prev, hist: st.hist, plans: st.plans, lu: st.lu } as LiveSet;   // undo never switches the lineup back
}
