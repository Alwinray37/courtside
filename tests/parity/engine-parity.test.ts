// The TS engine must give exactly the same answers as the JS engine it replaced (frozen in engine.legacy.js),
// on real saved data: every team and lineup in the fixtures, all six rotations.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ENG as NEW, RT as RT_NEW } from '../../src/engine';
import { ENG as OLD_ENG, RT as RT_OLD_ } from './engine.legacy.js';
import type { DBState, Lineup, Team } from '../../src/domain/types';

const db: DBState = JSON.parse(readFileSync(new URL('../fixtures/local-storage/courtside-v1.json', import.meta.url), 'utf8'));
const cases: [string, Team, Lineup][] = Object.values(db.teams).flatMap(t => (db.lineups[t.id] || []).map(L => [`${t.name} / ${L.system} ${L.name}`, t, L] as [string, Team, Lineup]));
// plain JS, kept only for this comparison
const OLD = OLD_ENG as unknown as typeof NEW;
const RT_OLD = RT_OLD_ as typeof RT_NEW;
const clone = <T>(o: T): T => JSON.parse(JSON.stringify(o));
// run both engines on their own copies, so a mutation in one can't leak into the other
const both = <T>(f: (E: typeof NEW) => T): [T, T] => [clone(f(NEW)), clone(f(OLD))];

describe('engine parity', () => {
  it('has fixture lineups in all four systems', () => {
    expect(new Set(cases.map(c => c[2].system))).toEqual(new Set(['5-1', '5-2', '6-2', '4-2']));
  });

  for (const [name, team, L] of cases) {
    describe(name, () => {
      for (let r = 1; r <= 6; r++) {
        it(`rotation ${r}`, () => {
          const rot = L.rotations[r - 1];
          const eq = <T>(f: (E: typeof NEW) => T) => { const [a, b] = both(f); expect(a).toEqual(b); };
          eq(E => E.court(clone(L), r));
          eq(E => E.callCheck(clone(L), r, clone(team), clone(rot)));
          eq(E => E.passersOf(clone(L), r, clone(team), clone(rot)));
          eq(E => E.srOpts(clone(L), r, clone(rot)));
          eq(E => E.defaultCalls(clone(L), r, clone(team)));
          eq(E => E.defaultPassers(clone(L), r, clone(team), 3, [], clone(rot)));
          eq(E => E.formation(clone(L), r, clone(team), 3));
          eq(E => E.formationFor(clone(L), r, clone(team), clone(rot.calls), E.passersOf(clone(L), r, clone(team), clone(rot)), clone(rot)));
          eq(E => E.blockRead(clone(L), r, clone(team), clone(rot.calls)));
          eq(E => E.evaluate(clone(L), r, clone(team), clone(rot), clone(rot.calls)));
          eq(E => E.grade(clone(L), r, clone(team), clone(rot.calls), clone(rot.spots)));
          eq(E => E.autoFix(clone(L), r, clone(team)));
          eq(E => E.recommendTop(clone(L), r, clone(team), clone(rot), { n: 3 }));
          eq(E => E.recommend(clone(L), r, clone(team), clone(rot)));
          eq(E => E.overlap(E.court(clone(L), r), clone(rot.spots), (x: string) => x));
          eq(E => E.repair(E.court(clone(L), r), clone(rot.spots), new Set(), 0.06));
        });
      }
      it('cycle and setter target', () => {
        const [a, b] = both(E => [E.cycle(clone(L), clone(team)), E.setterX(clone(team))]);
        expect(a).toEqual(b);
      });
    });
  }

  it('matches with live-set position overrides (RT.liveEff)', () => {
    const team = Object.values(db.teams).find(t => t.roster) || Object.values(db.teams)[0];
    const L = db.lineups[team.id][0];
    const real = (team.roster || team.players).slice(0, 6);
    const eff = Object.fromEntries(real.map((p, k) => [p.id, team.players.find(q => q.id === L.order[k]) || p]));
    RT_NEW.liveEff = eff; RT_OLD.liveEff = eff;
    try {
      for (let r = 1; r <= 6; r++) {
        const [a, b] = both(E => [E.callCheck(clone(L), r, clone(team), clone(L.rotations[r - 1])), E.defaultCalls(clone(L), r, clone(team))]);
        expect(a).toEqual(b);
      }
    } finally { RT_NEW.liveEff = null; RT_OLD.liveEff = null; }
  });
});
