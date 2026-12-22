/* ---------- live stats: outcomes, set/game rules, stats ----------
   Pure functions over a game's rally events (no DOM), so they can be unit tested.
   Each event carries who was on court, so nothing here replays the rotation engine. */
import type { Game, GameFormat, RallyEvent, SetRec, Side } from '../domain/types';

export interface Outcome { code: string; label: string; short: string; to: Side; team?: boolean; other?: boolean }

/** Every outcome a rally can end with. Add new ones here: the modal and the stats read this list. */
export const OUTCOMES: Outcome[] = [
  { code: 'ace', label: 'Ace', short: 'Ace', to: 'us' },
  { code: 'kill', label: 'Kill', short: 'K', to: 'us' },
  { code: 'block_kill', label: 'Block kill', short: 'BK', to: 'us' },
  { code: 'tip', label: 'Tip / roll shot', short: 'Tip', to: 'us' },
  { code: 'dump', label: 'Setter dump', short: 'Dump', to: 'us' },
  { code: 'aced', label: 'Aced (pass)', short: 'Aced', to: 'them' },
  { code: 'serve_err', label: 'Serve error', short: 'SE', to: 'them' },
  { code: 'hit_err', label: 'Hitting error', short: 'HE', to: 'them' },
  { code: 'blocked', label: 'Got blocked', short: 'Blkd', to: 'them' },
  { code: 'shank', label: 'Touch / shank', short: 'Shank', to: 'them' },
  { code: 'net_line', label: 'Net or line fault', short: 'Net', to: 'them' },
  { code: 'unforced', label: 'Unforced error', short: 'UE', to: 'them' },
  // no player on our side to credit
  { code: 'opp_error', label: 'Their error', short: 'Opp err', to: 'us', team: true },
  { code: 'opp_kill', label: 'Their kill (untouched)', short: 'Opp kill', to: 'them', team: true },
  // the big score buttons: a point with no detail
  { code: 'us_other', label: 'Point (no detail)', short: 'Other', to: 'us', team: true, other: true },
  { code: 'them_other', label: 'Point (no detail)', short: 'Other', to: 'them', team: true, other: true },
];
/** Retired codes still in saved games, read as the code that replaced them. */
const ALIAS: Record<string, string> = { ball_handling: 'unforced' };
export const canon = (code: string) => ALIAS[code] || code;
export const OUT = Object.fromEntries([...OUTCOMES.map(o => [o.code, o]), ...Object.entries(ALIAS).map(([a, c]) => [a, OUTCOMES.find(o => o.code === c)])]) as Record<string, Outcome>;
export const WIN_CODES = OUTCOMES.filter(o => o.to === 'us' && !o.team).map(o => o.code);
export const LOSS_CODES = OUTCOMES.filter(o => o.to === 'them' && !o.team).map(o => o.code);
export const labelOf = (code: string) => (OUT[code] && OUT[code].label) || code;

/* ---------- rules ---------- */
export const DEFAULT_FORMAT: GameFormat = { bestOf: 3, setTo: [25, 25, 15], winBy: 2 };
export const targetFor = (f: GameFormat, n: number) => f.setTo[Math.min(n, f.setTo.length) - 1];

/** Who has won the set at this score, if anyone: target reached and a lead of winBy or more (no cap). */
export function setWinner(us: number, them: number, target: number, winBy = 2): Side | null {
  if (us >= target && us - them >= winBy) return 'us';
  if (them >= target && them - us >= winBy) return 'them';
  return null;
}
export function setsWon(g: Game): { us: number; them: number } {
  const w = { us: 0, them: 0 };
  g.sets.forEach(s => { if (s.winner) w[s.winner]++; });
  return w;
}
/** The game's winner once one side has won a majority of bestOf sets. */
export function gameWinner(g: Game): Side | null {
  const w = setsWon(g), need = Math.floor(g.format.bestOf / 2) + 1;
  return w.us >= need ? 'us' : w.them >= need ? 'them' : null;
}
/** Score of a set: its final score, else the last event's. */
export const setScore = (s: SetRec) => s.final || (s.events.length ? s.events[s.events.length - 1].scoreAfter : { us: 0, them: 0 });
export const resultLine = (g: Game) => {
  const w = setsWon(g);
  return `${g.winner === 'us' ? 'W' : g.winner === 'them' ? 'L' : g.status === 'live' ? 'Live' : '–'} ${w.us}-${w.them}`;
};
export const setScores = (g: Game) => g.sets.filter(s => s.events.length || s.final).map(s => { const sc = setScore(s); return `${sc.us}-${sc.them}`; }).join(', ');

/* ---------- stats ---------- */
export interface PlayerStats { id: string; codes: Record<string, number>; won: number; gave: number; net: number; played: number; front: number; back: number }
export interface RotStats { r: number; won: number; lost: number; net: number; recv: number; recvWon: number; sideout: number | null; topLoss: { code: string; n: number; phase: 'serve receive' | 'serving' } | null }
export interface Stats {
  rallies: number;
  us: number;
  them: number;
  /** points we earned / gave away, by code (team codes included) */
  earned: Record<string, number>;
  gave: Record<string, number>;
  sideout: { won: number; n: number; pct: number | null };
  pointScoring: { won: number; n: number; pct: number | null };
  runs: { us: number; them: number };
  players: PlayerStats[];
  rotations: RotStats[];
  /** the rotation with the most points lost (ties: worst net) */
  worst: RotStats | null;
}
const pct = (won: number, n: number) => n ? Math.round(won / n * 100) : null;
const inc = (o: Record<string, number>, k: string, n = 1) => { o[k] = (o[k] || 0) + n; };

/** Stats over a list of sets (one set, or the whole game). Runs never carry across sets. */
function statsOf(sets: SetRec[]): Stats {
  const st: Stats = { rallies: 0, us: 0, them: 0, earned: {}, gave: {}, sideout: { won: 0, n: 0, pct: null }, pointScoring: { won: 0, n: 0, pct: null }, runs: { us: 0, them: 0 }, players: [], rotations: [], worst: null };
  const P: Record<string, PlayerStats> = {};
  const pl = (id: string) => P[id] || (P[id] = { id, codes: {}, won: 0, gave: 0, net: 0, played: 0, front: 0, back: 0 });
  const R = [1, 2, 3, 4, 5, 6].map(r => ({ r, won: 0, lost: 0, net: 0, recv: 0, recvWon: 0, sideout: null as number | null, losses: {} as Record<string, number>, topLoss: null as RotStats['topLoss'] }));
  sets.forEach(set => {
    let run: Side | null = null, len = 0;
    set.events.forEach((e: RallyEvent) => {
      st.rallies++;
      const won = e.pointTo === 'us';
      if (won) { st.us++; inc(st.earned, canon(e.code)); } else { st.them++; inc(st.gave, canon(e.code)); }
      if (e.serving === 'them') { st.sideout.n++; if (won) st.sideout.won++; } else { st.pointScoring.n++; if (won) st.pointScoring.won++; }
      len = run === e.pointTo ? len + 1 : 1; run = e.pointTo; if (len > st.runs[run]) st.runs[run] = len;
      e.onCourt.forEach(id => { const p = pl(id); p.played++; if (e.frontRow.includes(id)) p.front++; else p.back++; });
      if (e.playerId) { const p = pl(e.playerId); inc(p.codes, canon(e.code)); if (won) p.won++; else p.gave++; }
      const rr = R[e.rotation - 1];
      if (rr) {
        if (won) rr.won++; else { rr.lost++; inc(rr.losses, `${e.serving}|${canon(e.code)}`); }
        if (e.serving === 'them') { rr.recv++; if (won) rr.recvWon++; }
      }
    });
  });
  st.sideout.pct = pct(st.sideout.won, st.sideout.n); st.pointScoring.pct = pct(st.pointScoring.won, st.pointScoring.n);
  st.players = Object.values(P).map(p => ({ ...p, net: p.won - p.gave }));
  st.rotations = R.map(({ losses, ...r }) => {
    const top = Object.entries(losses).sort((a, b) => b[1] - a[1])[0];
    const [sv, code] = top ? top[0].split('|') : ['', ''];
    return { ...r, net: r.won - r.lost, sideout: pct(r.recvWon, r.recv), topLoss: top ? { code, n: top[1], phase: sv === 'them' ? 'serve receive' : 'serving' } : null };
  });
  const lost = st.rotations.filter(r => r.lost > 0).sort((a, b) => b.lost - a.lost || a.net - b.net);
  st.worst = lost[0] || null;
  return st;
}
export const forSet = (set: SetRec) => statsOf([set]);
export const forGame = (g: Game) => statsOf(g.sets);
export const STATS = { forSet, forGame };

/* ---------- CSV export ---------- */
const csvCell = (v: unknown) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csvRows = (rows: unknown[][]) => rows.map(r => r.map(csvCell).join(',')).join('\n');
export function gameCSV(g: Game, name: (id: string) => string): string {
  const ev = csvRows([['set', 'rally', 'time', 'code', 'outcome', 'player', 'point_to', 'serving', 'rotation', 'score_us', 'score_them', 'on_court', 'front_row'],
    ...g.sets.flatMap(s => s.events.map(e => [s.n, e.i + 1, e.t, e.code, labelOf(e.code), e.playerId ? name(e.playerId) : '', e.pointTo, e.serving, e.rotation, e.scoreAfter.us, e.scoreAfter.them, e.onCourt.map(name).join(' '), e.frontRow.map(name).join(' ')]))]);
  const st = forGame(g);
  const pc = [...WIN_CODES, ...LOSS_CODES];
  const pt = csvRows([['player', ...pc, 'won', 'gave', 'net', 'points_played', 'front', 'back'],
    ...st.players.map(p => [name(p.id), ...pc.map(c => p.codes[c] || 0), p.won, p.gave, p.net, p.played, p.front, p.back])]);
  return `${ev}\n\n${pt}\n`;
}
