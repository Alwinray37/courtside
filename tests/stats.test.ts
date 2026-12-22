import { describe, it, expect } from 'vitest';
import type { DBState, Game, Lineup, LiveSet, SetRec, Team } from '../src/domain/types';
import { seedSample } from '../src/lib/teams';
import { liveManualSub, liveNew, liveRally, liveUndo, newGame, newSetRec, onCourtOf, setOver, setupFor, withSubLog } from '../src/lib/live';
import { DEFAULT_FORMAT, LOSS_CODES, OUTCOMES, WIN_CODES, forGame, forSet, gameWinner, labelOf, setWinner, targetFor } from '../src/lib/stats';

function sample() {
  const db = { v: 1, teams: {}, lineups: {}, cur: null } as DBState;
  seedSample(db);
  const team = Object.values(db.teams)[0] as Team;
  const L = db.lineups[team.id][0] as Lineup;
  return { team, L };
}
/** a set in progress on a new game, the way the live set view starts one */
function startSet(serving: 'us' | 'them' = 'us') {
  const { team, L } = sample();
  const g = newGame(team.id, 'Rivals', L.id);
  const U = setupFor(L, team, null, null);
  const st = liveNew(L, U, serving);
  const set = newSetRec(g, st.startR, serving); g.sets.push(set);
  st.gameId = g.id; st.setN = 1; st.evN = 0; st.subN = 0;
  return { team, L, g, set, st };
}
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
const playerCodes = OUTCOMES.filter(o => !o.team).map(o => o.code);
/** play random rallies until the set ends: player outcomes credited to someone on court, plus team outcomes */
function playOut(L: Lineup, st: LiveSet, set: SetRec, team: Team, max = 200) {
  for (let i = 0; i < max && !setOver(st, set); i++) {
    st.pending = null;   // planned subs: skipped
    if (rnd() < 0.2) liveRally(L, st, set, pick(['opp_error', 'opp_kill']), null, team);
    else liveRally(L, st, set, pick(playerCodes), pick(onCourtOf(L, st).onCourt), team);
  }
}

describe('set and game rules', () => {
  it('a set to 25 needs a 2-point lead: 25-24 goes on, 26-24 ends it', () => {
    expect(setWinner(24, 24, 25)).toBe(null);
    expect(setWinner(25, 24, 25)).toBe(null);
    expect(setWinner(26, 24, 25)).toBe('us');
    expect(setWinner(25, 23, 25)).toBe('us');
    expect(setWinner(30, 32, 25)).toBe('them');
  });
  it('the live set ends at 26-24 after 24-24, us, us', () => {
    const { L, set, st, team } = startSet();
    st.us = 24; st.them = 24;
    liveRally(L, st, set, 'kill', st.slots[0], team);
    expect(setOver(st, set)).toBe(false);
    liveRally(L, st, set, 'ace', st.slots[1], team);
    expect([st.us, st.them]).toEqual([26, 24]);
    expect(setOver(st, set)).toBe(true);
    expect(liveRally(L, st, set, 'kill', st.slots[0], team)).toBe(false);   // no more points once it's over
  });
  it('set 3 is played to 15: 15-13 ends it, 15-14 does not', () => {
    expect(targetFor(DEFAULT_FORMAT, 3)).toBe(15);
    expect(targetFor(DEFAULT_FORMAT, 1)).toBe(25);
    expect(setWinner(15, 13, 15)).toBe('us');
    expect(setWinner(15, 14, 15)).toBe(null);
    expect(setWinner(14, 16, 15)).toBe('them');
  });
  it('the game ends when a side has 2 sets: no set 3 after 2-0', () => {
    const g = newGame('t', 'Rivals', 'l') as Game;
    const done = (w: 'us' | 'them') => { const s = newSetRec(g, 1, 'us'); s.winner = w; s.final = w === 'us' ? { us: 25, them: 20 } : { us: 20, them: 25 }; g.sets.push(s); };
    done('us'); expect(gameWinner(g)).toBe(null);
    done('us'); expect(gameWinner(g)).toBe('us');
    const g2 = newGame('t', 'Rivals', 'l');
    const done2 = (w: 'us' | 'them') => { const s = newSetRec(g2, 1, 'us'); s.winner = w; g2.sets.push(s); };
    done2('us'); done2('them'); expect(gameWinner(g2)).toBe(null);
    expect(newSetRec(g2, 1, 'us').target).toBe(15);
    done2('them'); expect(gameWinner(g2)).toBe('them');
  });
});

describe('stats from rally events', () => {
  for (const serving of ['us', 'them'] as const) {
    it(`player and rotation totals add up to the set score (${serving === 'us' ? 'we serve' : 'we receive'} first)`, () => {
      const { L, set, st, team } = startSet(serving);
      playOut(L, st, set, team);
      expect(setOver(st, set)).toBe(true);
      const S = forSet(set);
      const sum = (f: (p: typeof S.players[0]) => number) => S.players.reduce((a, p) => a + f(p), 0);
      expect(sum(p => p.won) + (S.earned.opp_error || 0)).toBe(st.us);
      expect(sum(p => p.gave) + (S.gave.opp_kill || 0)).toBe(st.them);
      expect(S.rotations.reduce((a, r) => a + r.won, 0)).toBe(st.us);
      expect(S.rotations.reduce((a, r) => a + r.lost, 0)).toBe(st.them);
      expect(S.sideout.n + S.pointScoring.n).toBe(set.events.length);
      // per-player codes agree with won/gave
      S.players.forEach(p => {
        expect(WIN_CODES.reduce((a, c) => a + (p.codes[c] || 0), 0)).toBe(p.won);
        expect(LOSS_CODES.reduce((a, c) => a + (p.codes[c] || 0), 0)).toBe(p.gave);
        expect(p.front + p.back).toBe(p.played);
      });
    });
  }
  it('points played: a starter plays every rally except the ones the libero took', () => {
    const { L, set, st, team } = startSet('them');
    playOut(L, st, set, team);
    const S = forSet(set), N = set.events.length;
    st.start.forEach(id => {
      const libTook = set.events.filter(e => !e.onCourt.includes(id)).length;
      const p = S.players.find(x => x.id === id);
      expect(p ? p.played : 0).toBe(N - libTook);
    });
    if (st.lib) {
      const lp = S.players.find(x => x.id === st.lib);
      expect(lp && lp.front).toBe(0);   // the libero never plays the front row
    }
    expect(S.players.reduce((a, p) => a + p.played, 0)).toBe(6 * N);
  });
  it('points played: after a sub, the starter and the sub add up to every rally in that spot', () => {
    const { L, set, st, team } = startSet('us');
    const k = st.slots.findIndex(id => id !== st.lib), starter = st.slots[k];
    const bench = (team.roster || team.players).map(p => p.id).filter(id => !st.slots.includes(id) && id !== st.lib)[0];
    for (let i = 0; i < 6; i++) { st.pending = null; liveRally(L, st, set, i % 2 ? 'kill' : 'hit_err', onCourtOf(L, st).onCourt[0], team); }
    withSubLog(st, set, () => liveManualSub(st, k, bench, false, team));
    expect(set.subs).toEqual([{ at: 6, out: starter, in: bench }]);
    for (let i = 0; i < 8; i++) { st.pending = null; liveRally(L, st, set, i % 2 ? 'opp_error' : 'opp_kill', null, team); }
    const S = forSet(set), N = set.events.length;
    const played = (id: string) => (S.players.find(p => p.id === id) || { played: 0 }).played;
    const libTook = set.events.filter(e => !e.onCourt.includes(starter) && !e.onCourt.includes(bench)).length;
    expect(played(starter) + played(bench)).toBe(N - libTook);
    expect(played(bench)).toBeGreaterThan(0);
  });
  it('game stats sum the sets; runs never carry across sets', () => {
    const { L, g, set, st, team } = startSet('us');
    playOut(L, st, set, team);
    set.final = { us: st.us, them: st.them }; set.winner = setWinner(st.us, st.them, 25);
    const st2 = liveNew(L, setupFor(L, team, null, null), 'them'), s2 = newSetRec(g, 1, 'them'); g.sets.push(s2);
    playOut(L, st2, s2, team);
    const G = forGame(g), a = forSet(set), b = forSet(s2);
    expect(G.us).toBe(a.us + b.us);
    expect(G.rallies).toBe(set.events.length + s2.events.length);
    expect(G.runs.us).toBe(Math.max(a.runs.us, b.runs.us));
  });
  it('the worst rotation is the one with the most points lost (ties: worst net)', () => {
    const ev = (rotation: number, pointTo: 'us' | 'them') => ({ i: 0, t: '', code: pointTo === 'us' ? 'kill' : 'aced', playerId: 'a', pointTo, serving: 'them' as const, rotation, onCourt: ['a'], frontRow: [], scoreAfter: { us: 0, them: 0 } });
    const set = { n: 1, target: 25, startRotation: 1, startServe: 'us', subs: [], final: null, winner: null,
      events: [ev(2, 'them'), ev(2, 'them'), ev(2, 'us'), ev(5, 'them'), ev(5, 'them'), ev(5, 'them'), ev(5, 'us'), ev(5, 'us'), ev(5, 'us'), ev(4, 'them'), ev(4, 'them'), ev(4, 'them')] } as SetRec;
    const S = forSet(set);
    expect(S.worst!.r).toBe(4);   // 3 lost each in R4 and R5; R4's net is worse
    expect(S.rotations[3].topLoss).toEqual({ code: 'aced', n: 3, phase: 'serve receive' });
  });
  it('old ball-handling points count as unforced errors', () => {
    const ev = (code: string) => ({ i: 0, t: '', code, playerId: 'a', pointTo: 'them' as const, serving: 'us' as const, rotation: 1, onCourt: ['a'], frontRow: [], scoreAfter: { us: 0, them: 0 } });
    const S = forSet({ n: 1, target: 25, startRotation: 1, startServe: 'us', subs: [], final: null, winner: null, events: [ev('ball_handling'), ev('unforced')] } as SetRec);
    expect(S.gave.unforced).toBe(2);
    expect(S.players.find(p => p.id === 'a')!.codes.unforced).toBe(2);
    expect(labelOf('ball_handling')).toBe('Unforced error');
  });
});

describe('undo', () => {
  it('undo after a set-ending point reopens the set with the right score, server and rotation', () => {
    const { L, set, st, team } = startSet('them');
    st.us = 24; st.them = 23;
    const before = { us: st.us, them: st.them, serving: st.serving, r: st.r, n: set.events.length };
    liveRally(L, st, set, 'kill', onCourtOf(L, st).onCourt[2], team);   // sideout: we rotate and win the set
    expect(setOver(st, set)).toBe(true);
    expect(st.r).not.toBe(before.r);
    const nx = liveUndo(st, set)!;
    expect({ us: nx.us, them: nx.them, serving: nx.serving, r: nx.r, n: set.events.length }).toEqual(before);
    expect(setOver(nx, set)).toBe(false);
  });
  it('undo of a sub takes it off the set as well', () => {
    const { set, st, team } = startSet('us');
    const bench = (team.roster || team.players).map(p => p.id).filter(id => !st.slots.includes(id) && id !== st.lib)[0];
    withSubLog(st, set, () => liveManualSub(st, 0, bench, false, team));
    expect(set.subs.length).toBe(1);
    const nx = liveUndo(st, set)!;
    expect(set.subs.length).toBe(0);
    expect(nx.subs).toBe(0);
  });
});

describe('backups', () => {
  it('include finished games (not one in progress) and restore them; old backups keep the games you have', async () => {
    const { backupJSON, restoreBackup } = await import('../src/lib/teams');
    const { team, L } = sample();
    const fin = newGame(team.id, 'Rivals', L.id); fin.status = 'final';
    const live = newGame(team.id, 'Other', L.id);
    const db = { v: 1, teams: { [team.id]: team }, lineups: { [team.id]: [L] }, cur: null, games: { [team.id]: [fin, live] } } as DBState;
    const out = JSON.parse(backupJSON(db, [team.id]));
    expect(out.games[team.id].map((g: Game) => g.id)).toEqual([fin.id]);
    const db2 = { v: 1, teams: {}, lineups: {}, cur: null } as DBState;
    expect(restoreBackup(db2, JSON.stringify(out)).ok).toBe(true);
    expect(db2.games![team.id].map(g => g.id)).toEqual([fin.id]);
    // a backup without games (made before games existed) leaves your games alone
    const old = JSON.parse(backupJSON({ ...db, games: {} }, [team.id]));
    expect(Object.keys(old).sort()).toEqual(['app', 'exportedAt', 'lineups', 'teams', 'v']);
    restoreBackup(db2, JSON.stringify(old));
    expect(db2.games![team.id].map(g => g.id)).toEqual([fin.id]);
  });
});
