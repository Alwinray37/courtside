/* Games tab: the team's saved games, and one game's stats (team summary, by player with points played, rotation breakdown).
   Everything here is worked out from the game's rally events by src/lib/stats.ts. */
import { Fragment } from 'react';
import type { Game, Team } from '../domain/types';
import { gameSave, gamesOf, lineupsOf, teamOf, toast, useStore, type D } from '../store';
import { helpers } from '../lib/helpers';
import { LOSS_CODES, forGame, forSet, gameCSV, labelOf, resultLine, setScore, setScores, setsWon, type PlayerStats, type Stats } from '../lib/stats';
import { EARN_CODES, GAVE_CODES, RotStrip, worstLine } from './LiveSet';

const dateOf = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

function resumeGame(d: D, g: Game) {
  d.ui.view = 'live'; d.ui.game = null;
  if (d.live && d.live.gameId === g.id) { d.ui.cur = d.live.lu; return; }
  if (lineupsOf(d).some(l => l.id === g.lineupId) && !(d.live && lineupsOf(d).some(l => l.id === d.live!.lu))) d.ui.cur = g.lineupId;
}
function deleteGame(d: D, id: string) {
  const tid = d.ui.teamId; if (!tid || !d.db.games || !d.db.games[tid]) return;
  d.db.games[tid] = d.db.games[tid].filter(g => g.id !== id);
  if (d.live && d.live.gameId === id) { d.live = null; d.ui.liveSub = null; }
  d.ui.confirmGameDel = null; if (d.ui.game && d.ui.game.id === id) d.ui.game = null;
  gameSave(d); toast(d, 'Game deleted');
}
function downloadCSV(g: Game, team: Team) {
  const h = helpers(team);
  const blob = new Blob([gameCSV(g, id => `${h.jer(id) ? '#' + h.jer(id) + ' ' : ''}${h.full(id)}`)], { type: 'text/csv' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `${g.opponent.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase() || 'game'}-${g.date.slice(0, 10)}.csv`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function DelConfirm({ g }: { g: Game }) {
  const { s, up } = useStore();
  return s.ui.confirmGameDel === g.id
    ? <span className="confirm">Delete this game? <button className="btn danger" data-act="game-del-yes" onClick={() => up(d => deleteGame(d, g.id))}>Delete</button>
      <button className="btn ghost" data-act="game-del-no" onClick={() => up(d => { d.ui.confirmGameDel = null; })}>Keep</button></span>
    : <button className="btn ghost danger" data-act="game-del" onClick={() => up(d => { d.ui.confirmGameDel = g.id; })}>Delete</button>;
}

function GameList({ games }: { games: Game[] }) {
  const { up } = useStore();
  return (
    <div className="card"><div className="eyebrow">Games</div>
      {!games.length ? <p className="small" style={{ margin: '8px 0 0' }}>No games yet. Start one from <b>Live set</b>: every point you log there is saved with the game.</p>
        : <ul className="gamelist">{games.map(g => {
          const w = g.winner;
          return <li key={g.id} className="gl-row">
            <button className="gl-open" data-act="game-open" data-id={g.id} onClick={() => up(d => { d.ui.game = { id: g.id, f: 0 }; d.ui.confirmGameDel = null; })}>
              <span className="gl-date">{dateOf(g.date)}</span>
              <b className="gl-opp">vs {g.opponent}</b>
              <span className={`pill ${w === 'us' ? 'ok' : w === 'them' ? 'err' : 'neutral'} gl-res`}>{resultLine(g)}</span>
              <span className="gl-sets mono">{setScores(g) || 'no points yet'}</span></button>
            <span className="gl-act">{g.status === 'live' && <button className="btn sun" data-act="game-resume" onClick={() => up(d => resumeGame(d, g))}>Resume</button>}<DelConfirm g={g} /></span>
          </li>;
        })}</ul>}
    </div>
  );
}

const pctTxt = (p: number | null) => p === null ? '–' : p + '%';
const countOf = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

function Bars({ o, codes }: { o: Record<string, number>; codes: string[] }) {
  const rows = codes.filter(c => o[c]).sort((a, b) => o[b] - o[a]), max = Math.max(1, ...rows.map(c => o[c]));
  if (!rows.length) return <p className="small" style={{ margin: 0 }}>None.</p>;
  return <ul className="bars">{rows.map(c => <li key={c}><span>{labelOf(c)}</span><i style={{ width: `${o[c] / max * 100}%` }} /><b className="mono">{o[c]}</b></li>)}</ul>;
}

function PlayerTable({ S, team, open }: { S: Stats; team: Team; open: string | null }) {
  const { up } = useStore();
  const h = helpers(team);
  const rows = S.players.slice().sort((a, b) => b.played - a.played || b.won - a.won);
  const c = (p: PlayerStats, code: string) => p.codes[code] || 0;
  if (!rows.length) return <p className="small">No rallies logged yet.</p>;
  return (
    <div className="ptable-wrap"><table className="ptable">
      <thead><tr><th className="pcol">Player</th><th>Ace</th><th>K</th><th>BK</th><th>Tip/ Dump</th><th>Won</th><th>Gave</th><th>Net</th><th>Pts played</th><th>Front</th><th>Back</th></tr></thead>
      <tbody>{rows.map(p => <Fragment key={p.id}>
        <tr className={open === p.id ? 'open' : ''} data-act="player-row" data-id={p.id} onClick={() => up(d => { if (d.ui.game) d.ui.game.open = d.ui.game.open === p.id ? null : p.id; })}>
          <th className="pcol"><span className="mono">{h.jer(p.id) ? '#' + h.jer(p.id) : ''}</span> {h.nm(p.id)}</th>
          <td>{c(p, 'ace')}</td><td>{c(p, 'kill')}</td><td>{c(p, 'block_kill')}</td><td>{c(p, 'tip') + c(p, 'dump')}</td>
          <td className="w">{p.won}</td><td className="l">{p.gave}</td><td className={p.net > 0 ? 'w' : p.net < 0 ? 'l' : ''}><b>{p.net > 0 ? '+' : ''}{p.net}</b></td>
          <td>{p.played}</td><td>{p.front}</td><td>{p.back}</td></tr>
        {open === p.id && <tr className="pexp"><td colSpan={11}><div className="pexp-in">
          <b>{h.full(p.id)} gave away {p.gave}:</b> {p.gave ? LOSS_CODES.filter(k => p.codes[k]).map(k => `${labelOf(k)} ${p.codes[k]}`).join(' · ') : 'nothing'}
        </div></td></tr>}
      </Fragment>)}</tbody>
    </table></div>
  );
}

function RotTable({ S }: { S: Stats }) {
  return (<>
    {S.worst && <p className="se-worst" style={{ marginTop: 0 }}>{worstLine(S)}</p>}
    <RotStrip st={S} />
    <div className="ptable-wrap"><table className="ptable rtable">
      <thead><tr><th className="pcol">Rotation</th><th>Won</th><th>Lost</th><th>Net</th><th>Sideout</th><th style={{ textAlign: 'left' }}>Top way we lost</th></tr></thead>
      <tbody>{S.rotations.map(r => <tr key={r.r} className={S.worst && S.worst.r === r.r ? 'worst' : ''}>
        <th className="pcol">R{r.r}</th><td className="w">{r.won}</td><td className="l">{r.lost}</td><td><b>{r.net > 0 ? '+' : ''}{r.net}</b></td><td>{pctTxt(r.sideout)}</td>
        <td style={{ textAlign: 'left' }}>{r.topLoss ? `${r.topLoss.phase}: ${labelOf(r.topLoss.code).toLowerCase()} ×${r.topLoss.n}` : '–'}</td></tr>)}</tbody>
    </table></div>
  </>);
}

function GameStats({ g, team }: { g: Game; team: Team }) {
  const { s, up } = useStore();
  const f = s.ui.game!.f, sets = g.sets.filter(x => x.events.length || x.final);
  const set = f ? g.sets[f - 1] : null;
  const S = set ? forSet(set) : forGame(g);
  const h = helpers(team), usName = team.liveName || h.shortName();
  const w = setsWon(g), sc = set ? setScore(set) : null;
  return (<>
    <div className="card gs-head">
      <button className="backlink" data-act="games-back" onClick={() => up(d => { d.ui.game = null; d.ui.confirmGameDel = null; })}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>All games</button>
      <div className="gs-title"><div><div className="eyebrow">{dateOf(g.date)}{g.status === 'live' ? ' · in progress' : ''}</div>
        <h2>{usName} vs {g.opponent}</h2>
        <div className="small"><span className={`pill ${g.winner === 'us' ? 'ok' : g.winner === 'them' ? 'err' : 'neutral'}`}>{resultLine(g)}</span> <span className="mono">{setScores(g)}</span></div></div>
        <div className="btnrow">{g.status === 'live' && <button className="btn sun" data-act="game-resume" onClick={() => up(d => resumeGame(d, g))}>Resume</button>}
          <button className="btn" data-act="game-csv" onClick={() => downloadCSV(g, team)}>Export CSV</button><DelConfirm g={g} /></div></div>
      <div className="chips" role="tablist" aria-label="Filter">{[0, ...sets.map(x => x.n)].map(n => <button key={n} role="tab" className="fchip" aria-selected={f === n} data-act="game-filter" data-f={n}
        onClick={() => up(d => { if (d.ui.game) { d.ui.game.f = n; d.ui.game.open = null; } })}>{n ? `Set ${n}` : 'Match'}</button>)}</div>
    </div>
    <div className="two">
      <div className="card"><h3 className="gs-h">Summary</h3>
        <div className="kpis">
          <div className="kpi"><span>{set ? `Set ${set.n}` : 'Sets'}</span><b className="mono">{set ? `${sc!.us}-${sc!.them}` : `${w.us}-${w.them}`}</b></div>
          <div className="kpi"><span>Sideout</span><b className="mono">{pctTxt(S.sideout.pct)}</b><small>{S.sideout.won}/{S.sideout.n}</small></div>
          <div className="kpi"><span>Point-scoring</span><b className="mono">{pctTxt(S.pointScoring.pct)}</b><small>{S.pointScoring.won}/{S.pointScoring.n}</small></div>
          <div className="kpi"><span>Longest run</span><b className="mono">{S.runs.us} / {S.runs.them}</b><small>us / them</small></div>
        </div>
        <h3 className="gs-h">Points we earned <span className="mono">{countOf(S.earned)}</span></h3><Bars o={S.earned} codes={EARN_CODES} />
      </div>
      <div className="card"><h3 className="gs-h">How we gave away points <span className="mono">{countOf(S.gave)}</span></h3><Bars o={S.gave} codes={GAVE_CODES} /></div>
    </div>
    <div className="card"><h3 className="gs-h">By player</h3><p className="small" style={{ margin: '0 0 8px' }}>Points played counts the rallies each player was on court for. Tap a player for what she gave away.</p>
      <PlayerTable S={S} team={team} open={s.ui.game!.open || null} /></div>
    <div className="card"><h3 className="gs-h">Points +/- by rotation</h3><RotTable S={S} /></div>
  </>);
}

export function GamesView() {
  const { s } = useStore();
  const team = teamOf(s) as Team, games = gamesOf(s).slice().sort((a, b) => b.date.localeCompare(a.date));
  const g = s.ui.game && games.find(x => x.id === s.ui.game!.id);
  return g ? <GameStats g={g} team={team} /> : <GameList games={games} />;
}
