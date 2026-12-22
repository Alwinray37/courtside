/* App state: one useReducer at the root, shared through context.
   Every change is an Immer recipe, so update code reads like plain mutation but state stays immutable.
   Saved data uses the same localStorage keys and format as the legacy app, so users' data carries over unchanged. */
import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, type ReactNode } from 'react';
import { produce, type Draft } from 'immer';
import { ENG } from './engine';
import type { DBState, Game, Lineup, LiveSet, Pt, Rotation, SetRec, Sub, System, Team } from './domain/types';
import { GLOSSARY } from './lib/constants';
import { clone } from './lib/helpers';
import { relInit, subInit, UNREL_V2, type Retarget } from './lib/setTarget';
import { seedSample } from './lib/teams';

export const STORE_KEY = 'courtside-v1', OLD_STORE_KEY = 'svbc-lineup-builder-v1';
export const LIVE_KEY = 'courtside-live', OLD_LIVE_KEY = 'svbc-lineup-builder-live';

export type View = 'board' | 'serve' | 'live' | 'games' | 'roster' | 'calls';

export interface BoardUI {
  r: number;
  base?: boolean;
  def?: boolean;
  /** temporary Defense positions (never saved) and their undo */
  defOv?: Record<string, Pt>;
  defHist?: Record<string, Pt>[];
  srConfirm?: number | null;
  /** libero mode being previewed, for lineup libFor */
  lib?: string;
  libFor?: string;
  /** token slide animation to run after the next render */
  anim?: { mode: string; seq: number } | null;
}
export interface Applied {
  label: string;
  prev: Record<string, string>;
  prevSpots?: Record<string, Pt>;
  prevRecv?: { calls: Record<string, string>; spots: Record<string, Pt>; passers: string[] | null; sr: Rotation['sr'] | null };
  prevSubs?: Sub[];
  prevRotAll?: Rotation;
}
export interface EdUI { r: number; view: 'anim' | 'edit'; opt?: 'cur' | number; applied?: Applied | null; changedMsg?: string }
export interface FixItem { r: number; changes: string[]; remaining: string[]; prev: Rotation; moves: Record<string, [Pt, Pt]> }
export interface FixLog { lu: string; items: FixItem[]; seq: number }
export interface DsRow { in: string; out: string; rs: number[] }
export interface LineupDlg {
  mode: 'new' | 'edit'; name: string; system: System; order: string[];
  setterA: string; setterB: string; hitA: string; hitB: string; l1: string; l2: string;
  plan: Record<number, { lib: string; rep: string }>; subs: DsRow[]; passers: number; err: string;
  manual: boolean; start: number; midFirst: boolean; pos: Record<string, string>; pvR?: number;
}
export interface LiveSetup { lu: string; r: number; slots: string[]; lib: string | null; them: string; plans: { in: string; out: string; r: number }[]; sel: { id: string; from: string; k?: number } | null }

export interface UI {
  home: boolean;
  teamId: string | null;
  cur: string | null;
  view: View;
  bd: BoardUI;
  /** board undo history per lineup:rotation, this session only */
  bdHist: Record<string, { spots: Record<string, Pt>; lines: Rotation['lines'] | null }[]>;
  ed: EdUI | null;
  sug: { lu: string; r: number; calls: Record<string, string>; why: Record<string, string[]> } | null;
  dlg: LineupDlg | null;
  confirmDel: boolean;
  fixLog: FixLog | null;
  retarget: Retarget | null;
  lib: { f: string; who: string; sel: string | null };
  tdlg: { editId?: string; name: string; season: string; text: string; err: string } | null;
  bk: { msg: string; ok?: boolean; text: string; file?: string } | null;
  confirmTeamDel: string | null;
  liveSetup: LiveSetup | null;
  /** the player modal: a court slot (k), or the libero (k = -1) */
  liveSub: { k: number; block?: string | null } | null;
  liveRot: { r: number; serving: 'us' | 'them' } | null;
  liveRename: 'us' | 'them' | null;
  lastSet: LiveSet | null;
  /** the game whose stats are open (f: 0 = whole match, else set number) */
  game: { id: string; f: number; open?: string | null } | null;
  confirmGameDel: string | null;
  gameOpp: string | null;
}

export interface State {
  db: DBState;
  ui: UI;
  live: LiveSet | null;
  /** bumped to ask for a (debounced) write of db / an immediate write of live */
  saveSeq: number;
  liveSeq: number;
  save: { state: 'idle' | 'saved' | 'error'; msg?: string; at?: string };
  storeOk: boolean | null;
  toast: { msg: string; id: number } | null;
}
export type D = Draft<State>;

/* ---------- selectors ---------- */
export const teamOf = (s: State | D): Team | null => (s.ui.teamId && s.db.teams[s.ui.teamId]) || null;
export const lineupsOf = (s: State | D): Lineup[] => (s.ui.teamId && s.db.lineups[s.ui.teamId]) || [];
export const curOf = (s: State | D): Lineup | null => lineupsOf(s).find(l => l.id === s.ui.cur) || null;
export const gamesOf = (s: State | D): Game[] => (s.ui.teamId && s.db.games && s.db.games[s.ui.teamId]) || [];
/** the team's game in progress (only one at a time) */
export const liveGameOf = (s: State | D): Game | null => gamesOf(s).find(g => g.status === 'live') || null;
export const gameOfLive = (s: State | D): Game | null => (s.live && s.live.gameId && gamesOf(s).find(g => g.id === s.live!.gameId)) || null;
export const setOfLive = (s: State | D): SetRec | null => { const g = gameOfLive(s); return (g && s.live && s.live.setN && g.sets[s.live.setN - 1]) || null; };

/* ---------- writes (mirror the legacy writeStore / persist / saveLineup) ---------- */
export const writeStore = (d: D) => { d.saveSeq++; };
export function persist(d: D) {
  const t = teamOf(d);
  if (t) t.updatedAt = new Date().toISOString();
  d.db.cur = t ? t.id : null;
  writeStore(d);
}
export function saveLineup(d: D, L: Lineup) { L.updatedAt = new Date().toISOString(); persist(d); }
export const saveTeam = persist;
export const liveSave = (d: D) => { d.liveSeq++; };
/** a rally was logged on a game: write the live set and the saved games now, not after the usual debounce */
export const gameSave = (d: D) => { persist(d); liveSave(d); };
let toastN = 0;
export const toast = (d: D, msg: string) => { d.toast = { msg, id: ++toastN }; };

/* ---------- opening a team ---------- */
function liveLoad(): LiveSet | null {
  try { const v = JSON.parse(localStorage.getItem(LIVE_KEY) || localStorage.getItem(OLD_LIVE_KEY) || 'null'); if (v && v.slots) return v; } catch { /* unreadable: no live set */ }
  return null;
}
export function openTeam(d: D, id: string, quiet = false) {
  const t = d.db.teams[id]; if (!t) return;
  if (t.glossary && !t.glossary.some(g => g.code === '4')) { const g4 = clone(GLOSSARY.find(g => g.code === '4')!); g4.rel = false; t.glossary.push(g4); writeStore(d); }   // older teams get the 4 set too
  const relFixed = relInit(t as Team); subInit(t as Team);
  const lineups = d.db.lineups[id] || (d.db.lineups[id] = []);
  if (relFixed) {     // re-line the rotations where someone runs a set that just moved back to its seam
    lineups.forEach(L => L.rotations.forEach((rot, i) => { if (rot && Object.values(rot.calls || {}).some(c => UNREL_V2.includes(c))) rot.spots = ENG.formationFor(L, i + 1, t, rot.calls, ENG.passersOf(L, i + 1, t, rot), rot); }));
    writeStore(d);
  }
  lineups.sort((a, b) => (a.sort || 0) - (b.sort || 0));
  const u = d.ui;
  u.teamId = id; u.cur = lineups[0] ? lineups[0].id : null; u.home = false; u.ed = null; u.dlg = null; u.confirmDel = false;
  u.view = lineups.length ? 'board' : 'roster'; u.liveSetup = null;
  if (d.live && lineups.some(l => l.id === d.live!.lu)) { u.cur = d.live.lu; if (quiet) u.view = 'live'; }   // reopening mid-set lands back on the live set
  if (!quiet) { d.db.cur = id; writeStore(d); }
}
export function goHome(d: D) {
  const u = d.ui;
  u.home = true; u.ed = null; u.dlg = null; u.teamId = null; u.cur = null; d.db.cur = null; writeStore(d);
}

/* ---------- boot ---------- */
const emptyUI = (): UI => ({ home: true, teamId: null, cur: null, view: 'board', bd: { r: 1 }, bdHist: {}, ed: null, sug: null, dlg: null, confirmDel: false,
  fixLog: null, retarget: null, lib: { f: 'all', who: '', sel: null }, tdlg: null, bk: null, confirmTeamDel: null,
  liveSetup: null, liveSub: null, liveRot: null, liveRename: null, lastSet: null, game: null, confirmGameDel: null, gameOpp: null });

export function boot(): State {
  const s: State = { db: { v: 1, teams: {}, lineups: {}, cur: null }, ui: emptyUI(), live: liveLoad(), saveSeq: 0, liveSeq: 0, save: { state: 'idle' }, storeOk: null, toast: null };
  try {
    const v = JSON.parse(localStorage.getItem(STORE_KEY) || localStorage.getItem(OLD_STORE_KEY) || 'null');
    if (v && v.teams) s.db = { ...s.db, v: 1, lineups: {}, ...v };
    s.storeOk = true;
  } catch { s.storeOk = false; }
  return produce(s, d => {
    if (!Object.keys(d.db.teams).length && !d.db.seeded) { seedSample(d.db as DBState); writeStore(d); }   // first visit: a ready-made team so nobody starts from a blank page
    if (d.db.cur && d.db.teams[d.db.cur]) openTeam(d, d.db.cur, true); else d.ui.home = true;
  });
}

/* ---------- context ---------- */
type Action = { fn: (d: D) => void };
const reducer = (s: State, a: Action) => produce(s, a.fn);
interface Ctx { s: State; up: (fn: (d: D) => void) => void; get: () => State }
const StoreCtx = createContext<Ctx | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [s, dispatch] = useReducer(reducer, undefined, boot);
  const ref = useRef(s); ref.current = s;
  const up = useCallback((fn: (d: D) => void) => dispatch({ fn }), []);
  const get = useCallback(() => ref.current, []);

  // saved data: debounced like the legacy app, flushed when the page is hidden or closed
  const timer = useRef<number | null>(null);
  const write = useCallback(() => {
    timer.current = null;
    const at = new Date().toISOString();
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ ...ref.current.db, savedAt: at }));
      dispatch({ fn: d => { d.storeOk = true; d.save = { state: 'saved', at }; } });
    } catch {
      dispatch({ fn: d => { d.storeOk = false; d.save = { state: 'error', msg: 'This browser won’t let the page save. Download a backup so you don’t lose your work.' }; } });
    }
  }, []);
  useEffect(() => {
    if (!s.saveSeq) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = window.setTimeout(write, 250);
  }, [s.saveSeq, write]);
  useEffect(() => {
    const flush = () => {
      if (!timer.current) return;
      clearTimeout(timer.current); timer.current = null;
      try { localStorage.setItem(STORE_KEY, JSON.stringify({ ...ref.current.db, savedAt: new Date().toISOString() })); } catch { /* nothing more to do on the way out */ }
    };
    const vis = () => { if (document.visibilityState === 'hidden') flush(); };
    addEventListener('pagehide', flush); document.addEventListener('visibilitychange', vis);
    return () => { removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', vis); };
  }, []);
  // the live set is written right away: it's the one thing a coach can't redo
  useEffect(() => {
    if (!s.liveSeq) return;
    try { localStorage.setItem(LIVE_KEY, JSON.stringify(ref.current.live)); } catch { /* best effort, like the legacy app */ }
    if (timer.current) { clearTimeout(timer.current); write(); }   // a game's rallies are saved with the live set, so a reload finds both
  }, [s.liveSeq, write]);

  const value = useMemo(() => ({ s, up, get }), [s, up, get]);
  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>;
}

export function useStore() {
  const c = useContext(StoreCtx);
  if (!c) throw new Error('useStore outside StoreProvider');
  return c;
}
