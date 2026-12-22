/* App shell: header, lineup and view tabs, the current view, dialogs, toasts. */
import { useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { curOf, goHome, lineupsOf, liveSave, persist, saveLineup, teamOf, toast, useStore, type D, type View } from './store';
import { clone, helpers, lineupStatus, titleOf } from './lib/helpers';
import { openDlg } from './lib/lineupDialog';
import type { Lineup, Team } from './domain/types';
import { HomeView, TeamDialog, BackupDialog, SaveBadge, openBackup, openTeamEdit } from './views/Home';
import { BoardView, boardUndo } from './views/Board';
import { ServeView } from './views/Rotations';
import { RosterView } from './views/Roster';
import { SetLibraryView } from './views/SetLibrary';
import { LiveView } from './views/LiveSet';
import { GamesView } from './views/Games';
import { Editor } from './views/Editor';
import { LineupDialog } from './views/LineupDialog';

export function PrivacyFooter() {
  return <footer className="privacy-note">Privacy: Team, player, lineup, and live set data are saved in this browser on this device. Courtside has no account or server for your data. Download a backup to keep or move it.</footer>;
}

function sysLine(L: Lineup, team: Team) {
  const { full, nm } = helpers(team, L), s = L.setters || [];
  if (L.system === '5-2' && L.swaps && L.swaps[0]) return `${full(L.swaps[0].starter)} sets from the back row, ${full(L.swaps[0].sub)} subs in to set from the front row`;
  if (L.system === '6-2') {
    const sw = (L.swaps || []).filter(x => s.includes(x.starter));
    return sw.length ? `${s.map(full).join(' and ')} set from the back row. In the front row ${sw.map(x => `${full(x.sub)} hits for ${nm(x.starter)}`).join(', ')}${sw.length < 2 ? `; ${nm(s.find(id => !sw.some(x => x.starter === id))!)} hits for herself` : ''}` : `${s.map(full).join(' and ')} set from the back row and hit from the front row`;
  }
  if (L.system === '4-2') return `${s.map(full).join(' and ')} set from the front row`;
  return `${s.map(full).join(', ')} sets all six rotations`;
}
const subLine = (L: Lineup, team: Team) => { const nm = helpers(team, L).nm; return (L.subs || []).filter(s => s.in && s.out).map(s => `${nm(s.in)} for ${nm(s.out)} (R${s.rs.join(', R')})`).join(' · '); };

/** Open the new / edit lineup dialog (or send the coach to the roster when there aren't enough players). */
export function startLineupDlg(d: D, mode: 'new' | 'edit') {
  const team = teamOf(d)!, L = mode === 'new' ? null : curOf(d);
  const o = openDlg(mode, team as Team, L as Lineup | null);
  if ('err' in o) { d.ui.view = 'roster'; toast(d, o.err); return; }
  d.ui.dlg = o.D;
}

function Header() {
  const { s, up } = useStore();
  const team = teamOf(s)!, L = curOf(s);
  const sub = L ? subLine(L, team) : '';
  return (
    <div className="top"><div>
      <div className="brand"><button className="backlink" data-act="home" aria-label="All teams" onClick={() => { up(goHome); window.scrollTo(0, 0); }}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>All teams</button>
        <span className="eyebrow">{team.name}{team.season ? ` · ${team.season}` : ''}</span></div>
      <h1>{L ? <><span className="sys">{L.system} –</span> {L.name}</> : team.name}</h1>
      <div className="sub">{L ? <>{sysLine(L, team)}{sub ? ` · ${sub}` : ''}{L.source && <> · <span className="small">{L.source}</span></>}</> : `${team.players.length} players`} <SaveBadge /></div>
    </div>
      <div className="actions">
        <button className="btn primary" data-act="new" onClick={() => up(d => startLineupDlg(d, 'new'))}>+ New lineup</button>
        {L && <button className="btn" data-act="edit" onClick={() => up(d => startLineupDlg(d, 'edit'))}>Edit setup</button>}
        {L && s.ui.confirmDel
          ? <span className="confirm">Delete “{L.name}”? <button className="btn danger" data-act="del-yes" onClick={() => up(d => {
            d.ui.confirmDel = false; const tid = d.ui.teamId!;
            d.db.lineups[tid] = d.db.lineups[tid].filter(x => x.id !== L.id); d.ui.cur = d.db.lineups[tid][0] ? d.db.lineups[tid][0].id : null;
            persist(d); toast(d, 'Lineup deleted');
          })}>Delete</button><button className="btn ghost" data-act="del-no" onClick={() => up(d => { d.ui.confirmDel = false; })}>Keep</button></span>
          : <details className="more"><summary className="btn">More</summary><div className="menu">
            {L && <button data-act="dup" onClick={e => { e.currentTarget.closest('details')?.removeAttribute('open'); up(d => {
              const c = clone(L); c.id = 'l' + Date.now().toString(36); c.name = L.name + ' (copy)'; c.sort = Date.now(); c.source = `Copied from ${L.name}`;
              d.db.lineups[d.ui.teamId!].push(c); d.ui.cur = c.id; saveLineup(d, d.db.lineups[d.ui.teamId!].at(-1)!); toast(d, 'Duplicated');
            }); }}>Duplicate lineup</button>}
            <button data-act="calls" onClick={e => { e.currentTarget.closest('details')?.removeAttribute('open'); up(d => { d.ui.view = 'calls'; }); }}>Set library</button>
            <button data-act="team-edit" onClick={e => { e.currentTarget.closest('details')?.removeAttribute('open'); up(d => openTeamEdit(d, team.id)); }}>Edit team name</button>
            <button data-act="backup" onClick={e => { e.currentTarget.closest('details')?.removeAttribute('open'); up(openBackup); }}>Backup &amp; restore</button>
            {L && <button className="danger" data-act="del" onClick={e => { e.currentTarget.closest('details')?.removeAttribute('open'); up(d => { d.ui.confirmDel = true; }); }}>Delete lineup</button>}
          </div></details>}
      </div></div>
  );
}

/** Pick a lineup. During a live set this only changes the formation: score, rotation, players and subs carry on. */
function switchLineup(d: D, id: string) {
  if (d.ui.cur === id) return;
  d.ui.cur = id; d.ui.confirmDel = false; d.ui.fixLog = null;
  const L = lineupsOf(d).find(l => l.id === id);
  if (d.live && L && lineupsOf(d).some(l => l.id === d.live!.lu)) {
    d.live.lu = id;
    if (d.ui.view === 'live') d.live.log.unshift(`${d.live.us}-${d.live.them} Switched to ${titleOf(L)}`);
    liveSave(d);
  }
}

function Tabs() {
  const { s, up } = useStore();
  const team = teamOf(s)!, lineups = lineupsOf(s);
  const views: [View, string][] = [['board', 'Board'], ['live', 'Live set'], ['games', 'Games'], ['roster', 'Roster']];
  return (<>
    {lineups.length > 1 && <div className="lineups" role="tablist" aria-label="Lineups">{lineups.map(L => {
      const st = lineupStatus(L, team);
      return <button key={L.id} className="lu" role="tab" aria-selected={L.id === s.ui.cur} data-lu={L.id} onClick={() => up(d => { switchLineup(d, L.id); })}>
        <span className={`dot ${st.e ? 'err' : st.w ? 'warn' : ''}`} />{titleOf(L)}</button>;
    })}</div>}
    <div className="views" role="tablist">{views.map(([k, t]) => <button key={k} className="vt" role="tab" aria-selected={s.ui.view === k} data-view={k} onClick={() => up(d => { d.ui.view = k; if (k === 'games') { d.ui.game = null; d.ui.confirmGameDel = null; } })}>{t}</button>)}</div>
  </>);
}

function TeamScreen() {
  const { s, up } = useStore();
  // a lineup must always be picked when there is one
  useEffect(() => {
    const ls = lineupsOf(s);
    if ((s.ui.cur && !ls.some(l => l.id === s.ui.cur)) || (!s.ui.cur && ls[0])) up(d => { const l2 = lineupsOf(d); d.ui.cur = l2[0] ? l2[0].id : null; });
  }, [s, up]);
  const Body = { board: BoardView, serve: ServeView, live: LiveView, games: GamesView, roster: RosterView, calls: SetLibraryView }[s.ui.view];
  return <><Header /><Tabs /><Body /><PrivacyFooter /></>;
}

function Toast() {
  const { s } = useStore();
  const [shown, setShown] = useState<{ msg: string; id: number } | null>(null);
  useEffect(() => {
    if (!s.toast) return;
    setShown(s.toast);
    const t = setTimeout(() => setShown(null), 2600);
    return () => clearTimeout(t);
  }, [s.toast]);
  return shown ? <div className="toast" key={shown.id}>{shown.msg}</div> : null;
}

/* Service worker: caches the app so it opens with no connection. A new version downloads in the background
   and we offer a reload (never forced, so a live set isn't interrupted). */
let updateSW: ((reload?: boolean) => Promise<void>) | null = null;
function UpdateBar() {
  const [need, setNeed] = useState(false);
  useEffect(() => { updateSW = registerSW({ onNeedRefresh() { setNeed(true); } }); }, []);
  if (!need) return null;
  return <div className="pwa-bar" role="status"><span>New version available</span><button className="btn" onClick={() => setNeed(false)}>Later</button>
    <button className="btn primary" onClick={() => { if (updateSW) updateSW(true); setNeed(false); }}>Reload</button></div>;
}

export function App() {
  const { s, up, get } = useStore();
  const anyDlg = !!(s.ui.ed || s.ui.dlg || s.ui.bk || s.ui.tdlg);
  useEffect(() => { document.body.style.overflow = anyDlg ? 'hidden' : ''; }, [anyDlg]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const st = get(), u = st.ui, t = e.target as HTMLElement;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && !t.closest('input,textarea,select,[contenteditable]') && u.view === 'board' && !u.ed && !u.dlg && !u.home) { e.preventDefault(); boardUndo(up); return; }
      if (e.key === 'Escape' && (u.ed || u.dlg || u.tdlg || u.bk)) up(d => { d.ui.ed = null; d.ui.dlg = null; d.ui.tdlg = null; d.ui.bk = null; });
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [get, up]);
  const team = teamOf(s);
  return (<>
    <div className="wrap" id="app">{s.ui.home || !team ? <><HomeView /><PrivacyFooter /></> : <TeamScreen />}</div>
    <div id="overlay">
      {!s.ui.home && team && s.ui.ed && curOf(s) && <Editor />}
      {!s.ui.home && team && s.ui.dlg && <LineupDialog />}
      {s.ui.bk && <BackupDialog />}
      {s.ui.tdlg && <TeamDialog />}
    </div>
    <Toast />
    <UpdateBar />
  </>);
}

