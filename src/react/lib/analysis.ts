/* Combo analysis for a rotation (cached: recommendTop is the slowest thing the app does). */
import { ENG, type ComboOption, type Evaluation } from '../../engine';
import type { Lineup, Team } from '../../domain/types';
import { spotted } from './helpers';

export interface Analysis { opts: ComboOption[]; cur: Evaluation & { score: number }; calls: Record<string, string> }
const cache = new Map<string, Analysis>();
const teamKey = (t: Team) => JSON.stringify([t.glossary, t.players.map(p => [p.id, p.roles, p.hand, p.backRow, p.passer, p.calls, p.cant]), t.setterX]);

export function analysis(L: Lineup, r: number, team: Team): Analysis {
  const rot = spotted(L, r), c = ENG.court(L, r);
  const key = [L.id, r, teamKey(team), JSON.stringify([rot.spots, rot.calls, rot.libero, rot.passers, rot.sr, L.order, L.swaps, L.subs, L.setters, L.system])].join('|');
  const hit = cache.get(key); if (hit) return hit;
  const opts = ENG.recommendTop(L, r, team, rot, { n: 3 });
  const onCourt = Object.fromEntries(Object.entries(rot.calls).filter(([id, code]) => code && c.zoneOf[id] !== undefined));
  const ev = ENG.evaluate(L, r, team, rot, onCourt);
  const top = Math.max(opts.length ? opts[0].top : 0, ev.raw);
  const cur = { ...ev, score: ENG.scale(ev.raw, top) };
  const out: Analysis = { opts: opts.map(o => ({ ...o, score: ENG.scale(o.raw, top) })), cur, calls: onCourt };
  if (cache.size > 300) cache.clear();
  cache.set(key, out);
  return out;
}
