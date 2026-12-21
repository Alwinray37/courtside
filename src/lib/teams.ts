/* Teams: roster parsing, new teams, the sample team, and backup files. */
import type { Backup, DBState, Game, Lineup, Player, Role, Team } from '../domain/types';
import { GLOSSARY, POS_LABEL, ROSTER14, SAMPLE_IDS, SAMPLE_LINEUP, SAMPLE_LINEUP_62, SAMPLE_ROSTER, SEASON_DEFAULT, SIX_MAP } from './constants';
import { clone } from './helpers';
import { relInit, subInit } from './setTarget';

const POS: Record<string, Role> = { S: 'S', SETTER: 'S', OH: 'OH', OUTSIDE: 'OH', LS: 'OH', M: 'M', MB: 'M', MH: 'M', MIDDLE: 'M', OPP: 'OPP', RS: 'OPP', RH: 'OPP', OPPOSITE: 'OPP', RIGHTSIDE: 'OPP', L: 'L', LIB: 'L', LIBERO: 'L', DS: 'DS' };
const HAND_L = ['LEFTY', 'LEFT', 'LEFTHANDED', 'LEFT-HANDED', 'LH', '(L)'];
const HAND_R = ['RIGHTY', 'RIGHT', 'RIGHTHANDED', 'RIGHT-HANDED', '(R)'];
const BR = ['BR', 'BACKROW', 'BACK-ROW', 'PIPE'];
const PASS = ['P', 'PASSER', 'PASSING', 'SR'];

export function newPlayer(o: Partial<Player>): Player {
  return { id: '', first: '', last: '', roles: [], backRow: false, passer: false, jersey: '', height: '', hand: 'R', notes: '', calls: [], ...o };
}
export function assignIds(list: Player[], taken?: string[]) {
  const used = new Set(taken || []);
  list.forEach(p => {
    const f = (p.first || '?').replace(/[^A-Za-z]/g, '') || 'X', l = (p.last || '').replace(/[^A-Za-z]/g, '');
    let id = (f[0] + (l[0] || f[1] || 'X')).toUpperCase(), n = 2;
    while (used.has(id)) id = (f[0] + (l[0] || '')).toUpperCase() + n++;
    used.add(id); p.id = id;
  });
  return list;
}
export function parseRoster(text: string): { players: Player[]; skipped: string[] } {
  const lines = String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const out: Player[] = [], skipped: string[] = [];
  if (!lines.length) return { players: out, skipped };
  const split = (l: string) => l.split(/\t|,|;|\|/).map(c => c.trim());
  // spreadsheet with a header row
  let head: Record<string, number> | null = null;
  const h0 = split(lines[0]).map(c => c.toLowerCase());
  if (h0.length > 1 && h0.some(c => /^(name|first|first name|player|position|pos|jersey|#|number|no\.?|hand)$/.test(c))) {
    const hd: Record<string, number> = {};
    h0.forEach((c, i) => {
      if (/^(first|first name|firstname)$/.test(c)) hd.first = i;
      else if (/^(last|last name|lastname|surname)$/.test(c)) hd.last = i;
      else if (/^(name|player|full name)$/.test(c)) hd.name = i;
      else if (/^(#|jersey|number|no\.?|num)$/.test(c)) hd.jersey = i;
      else if (/^(pos|position|positions)$/.test(c)) hd.pos = i;
      else if (/hand/.test(c)) hd.hand = i;
      else if (/back/.test(c)) hd.br = i;
      else if (/pass/.test(c)) hd.pass = i;
    });
    head = hd;
    lines.shift();
  }
  const yes = (v: string) => /^(y|yes|x|true|1|✓)$/i.test(String(v || '').trim());
  lines.forEach(line => {
    const p = newPlayer({});
    const cells = split(line);
    const words: string[] = [];
    const kw = (tok: string) => {
      const u = tok.toUpperCase().replace(/\.$/, '');
      if (POS[u]) { if (!p.roles.includes(POS[u])) p.roles.push(POS[u]); return true; }
      if (HAND_L.includes(u)) { p.hand = 'L'; return true; }
      if (HAND_R.includes(u)) { p.hand = 'R'; return true; }
      if (BR.includes(u)) { p.backRow = true; return true; }
      if (PASS.includes(u)) { p.passer = true; return true; }
      return false;
    };
    if (head) {
      const hd = head;
      const g = (k: string) => hd[k] !== undefined ? (cells[hd[k]] || '').trim() : '';
      if (hd.first !== undefined) { p.first = g('first'); p.last = g('last'); }
      else { const n = g('name').split(/\s+/).filter(Boolean); p.first = n[0] || ''; p.last = n.slice(1).join(' '); }
      p.jersey = g('jersey').replace(/^#/, '');
      g('pos').split(/[/\s,&+]+/).filter(Boolean).forEach(kw);
      const handv = g('hand').toUpperCase(); if (/^L/.test(handv)) p.hand = 'L';
      if (yes(g('br'))) p.backRow = true;
      if (yes(g('pass'))) p.passer = true;
    } else {
      cells.forEach(cell => {
        const toks = cell.replace(/back[\s-]?row/ig, 'BACKROW').split(/\s+/).filter(Boolean);
        toks.forEach(tok => {
          if (/^#?\d{1,3}$/.test(tok) && !p.jersey) { p.jersey = tok.replace('#', ''); return; }
          if (tok.includes('/') && tok.split('/').every(x => POS[x.toUpperCase()])) { tok.split('/').forEach(kw); return; }
          if (words.length && kw(tok)) return;
          if (!words.length && tok.length <= 3 && kw(tok)) return;
          words.push(tok);
        });
      });
      p.first = words[0] || ''; p.last = words.slice(1).join(' ');
    }
    if (!p.first) { skipped.push(line); return; }
    out.push(p);
  });
  return { players: out, skipped };
}
export function teamFrom({ name, season, players, source }: { name: string; season?: string; players: Player[]; source?: Team['source'] }): Team {
  return { id: 't' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), name, season: season || '', source: source || 'custom',
    players, glossary: clone(GLOSSARY), subLimit: 15, createdAt: new Date().toISOString() };
}

/* v7: players and position tokens are separate. t.players = the tokens used by lineups (S1, OH1, MB1...), t.roster = the real players. */
function toRosterV7(t: Team, lineups: Lineup[]) {
  const inUse = new Set(lineups.flatMap(L => ([] as string[]).concat(L.order || [], L.setters || [], L.liberos || [], (L.swaps || []).flatMap(x => [x.starter, x.sub]), (L.subs || []).flatMap(x => [x.in, x.out]))));
  t.players = t.players.filter(p => !['OH3', 'MB3', 'S3'].includes(p.id) || inUse.has(p.id));
  const tot: Record<string, number> = {}, seen: Record<string, number> = {}, pre = (p: Player) => POS_LABEL[(p.roles || [])[0]] || 'P';
  t.players.forEach(p => { tot[pre(p)] = (tot[pre(p)] || 0) + 1; });
  t.players.forEach(p => { const x = pre(p); seen[x] = (seen[x] || 0) + 1; p.first = tot[x] > 1 ? x + seen[x] : x; p.last = ''; p.jersey = ''; p.hand = 'R'; });
  t.roster = ROSTER14.map(([id, first, last, jersey, roles]) => ({ id: 'r-' + id, first, last, jersey, roles: (roles || []).slice(), backRow: false, passer: false, height: '', hand: 'R', notes: '', calls: [] }));
  t.sixMap = clone(SIX_MAP); t.liveName = t.liveName || ''; t.sampleV = 7;
}
function buildSampleLineups(): Lineup[] {
  const now = Date.now();
  const a = clone(SAMPLE_LINEUP); a.id = 'l' + now.toString(36); a.source = 'Sample lineup'; a.sort = now;
  const b = clone(SAMPLE_LINEUP_62); b.id = 'l' + now.toString(36) + 'b'; b.source = 'Sample lineup'; b.sort = now + 1;
  return [a, b];
}
/** Add the made-up sample team to the (draft) saved data. */
export function seedSample(db: DBState) {
  try {
    const { players } = parseRoster(SAMPLE_ROSTER);
    const roles: Record<string, Role[]> = { SS: ['S'], OH: ['OH'], MB: ['M'], RS: ['OPP'], OH2: ['OH'], MB2: ['M'], LL: ['L'], DS: ['DS'], OH3: ['OH'], MB3: ['M'], S2: ['S'], S3: ['S'] };
    players.forEach(p => { p.id = SAMPLE_IDS[p.jersey || ''] || p.id; p.last = ''; if (roles[p.id]) p.roles = roles[p.id]; });
    const t = teamFrom({ name: 'Sample Team', season: SEASON_DEFAULT, source: 'sample', players }); t.sampleV = 6;
    relInit(t); subInit(t);
    t.setterX = 0.71; t.glossary.forEach(g => { if (g.rel && typeof g.off === 'number') g.x = +(0.71 + g.off).toFixed(2); });
    db.teams[t.id] = t; db.lineups[t.id] = buildSampleLineups(); toRosterV7(t, db.lineups[t.id]); db.seeded = true;
  } catch { db.seeded = true; }
}

/* ---------- backups ---------- */
export function backupJSON(db: DBState, ids: string[]): string {
  const teams: Record<string, Team> = {}, lineups: Record<string, Lineup[]> = {};
  const games: Record<string, Game[]> = {};
  ids.forEach(id => { teams[id] = db.teams[id]; lineups[id] = db.lineups[id] || []; const done = ((db.games && db.games[id]) || []).filter(g => g.status === 'final'); if (done.length) games[id] = done; });
  const b: Backup = { app: 'courtside', v: 1, exportedAt: new Date().toISOString(), teams, lineups };
  // finished games only (a game in progress is like the live set: it stays on this device). No games, no key: those backups are what they always were.
  if (Object.keys(games).length) b.games = games;
  return JSON.stringify(b);
}
export const backupFileName = (label: string) => `${label.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'lineups'}-${new Date().toISOString().slice(0, 10)}.json`;

/** Restore a backup into the (draft) saved data. Teams in it are added; a team you already have (same id) is replaced. */
export function restoreBackup(db: DBState, text: string): { ok: boolean; msg: string; ids: string[] } {
  let d: Partial<Backup> | null;
  try { d = JSON.parse(text); } catch { return { ok: false, msg: 'That file isn’t a lineup backup.', ids: [] }; }
  if (!d || !['courtside', 'sunshine-lineup-builder'].includes(d.app as string) || !d.teams) return { ok: false, msg: 'That file isn’t a lineup backup.', ids: [] };
  let add = 0, upd = 0; const ids: string[] = [];
  Object.entries(d.teams).forEach(([id, t]) => {
    if (!t || !Array.isArray(t.players)) return;
    t.id = id; t.glossary = t.glossary || clone(GLOSSARY); if (t.source === 'sample') { t.source = 'backup'; delete t.sampleV; }
    if (db.teams[id]) upd++; else add++;
    db.teams[id] = t; db.lineups[id] = (d!.lineups && d!.lineups[id]) || []; ids.push(id);
    if (d!.games && Array.isArray(d!.games[id])) {   // a backup without games keeps the games you have; one with games adds them (same id: the file's copy)
      const have = (db.games || (db.games = {}))[id] || [], ids2 = new Set(d!.games[id].map(g => g.id));
      db.games[id] = d!.games[id].concat(have.filter(g => !ids2.has(g.id))).sort((a, b) => b.date.localeCompare(a.date));
    }
  });
  return { ok: true, msg: `Restored ${add + upd} team${add + upd === 1 ? '' : 's'}${upd ? ` (${upd} replaced)` : ''}.`, ids };
}
