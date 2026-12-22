/* Home (team picker), add / edit team dialog, backup and restore. */
import { useRef } from 'react';
import { openTeam, persist, teamOf, toast, useStore, writeStore, type D } from '../store';
import { PASTE_EXAMPLE, SEASON_DEFAULT } from '../lib/constants';
import { assignIds, backupFileName, backupJSON, parseRoster, restoreBackup, seedSample, teamFrom } from '../lib/teams';

export function SaveBadge() {
  const { s, up } = useStore();
  const sv = s.save;
  if (sv.state === 'saved') return <span id="saveState" className="pill ok" title="Saved on this device only. Download a backup to move it or keep it safe.">✓ Saved in this browser</span>;
  if (sv.state === 'error') return <button id="saveState" className="pill err" data-act="backup" title={sv.msg} onClick={() => up(openBackup)}>Not saving · download a backup</button>;
  return <span id="saveState" />;
}
export const openBackup = (d: D) => { d.ui.bk = { msg: '', text: '' }; };
export function openTeamEdit(d: D, id: string) {
  const tm = d.db.teams[id]; if (!tm) return;
  d.ui.tdlg = { editId: tm.id, name: tm.name, season: tm.season || '', text: '', err: '' };
}
const focusSoon = (id: string, select?: boolean) => setTimeout(() => { const el = document.getElementById(id) as HTMLInputElement | null; if (el) { el.focus(); if (select) el.select(); } }, 30);

export function HomeView() {
  const { s, up } = useStore();
  const mine = Object.values(s.db.teams).sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
  const open = (id: string) => { up(d => openTeam(d, id)); window.scrollTo(0, 0); };
  const newTeam = () => { up(d => { d.ui.tdlg = { name: '', season: SEASON_DEFAULT, text: '', err: '' }; }); focusSoon('tName'); };
  return (<>
    <div className="top home"><div>
      <div className="brand"><svg className="sunball" viewBox="0 0 26 26" aria-hidden="true"><defs><clipPath id="sb-c"><circle cx="13" cy="13" r="12" /></clipPath></defs><circle cx="13" cy="13" r="12" fill="var(--sun)" />
        <g clipPath="url(#sb-c)" fill="none" stroke="var(--sun-ink)" strokeWidth="1.4" strokeLinecap="round" opacity=".6"><g id="sb-s"><path d="M13 13C9.6 10.4 8.6 5.7 10.6 0.5" /><path d="M6.8 2C4.6 6 4.9 11.5 7.6 15.6" /></g>
          <use href="#sb-s" transform="rotate(120 13 13)" /><use href="#sb-s" transform="rotate(240 13 13)" /></g></svg><span className="eyebrow">Volleyball lineups</span></div>
      <h1>Courtside</h1>
      <div className="sub">Build serve-receive lineups and see every rotation. <SaveBadge /></div></div>
      <div className="actions"><button className="btn primary" data-act="team-new" onClick={newTeam}>+ Add your team</button>
        <details className="more"><summary className="btn">More</summary><div className="menu"><button data-act="backup" onClick={e => { e.currentTarget.closest('details')?.removeAttribute('open'); up(openBackup); }}>Backup &amp; restore</button></div></details></div></div>
    {s.storeOk === false && <div className="alert" style={{ marginBottom: 14 }}><span>This browser is blocking saved data, so nothing will be kept after you close the page. Use <b>Backup</b> to download your work.</span></div>}
    <section className="hsec"><h2>My teams</h2>
      {mine.length ? <div className="teamgrid">{mine.map(t => {
        const lu = (s.db.lineups[t.id] || []).length, PL = t.roster || t.players, need = PL.filter(p => !p.roles.length).length;
        return (
          <div key={t.id} className="tcard" data-team={t.id} role="button" tabIndex={0}
            onClick={e => { if (!(e.target as Element).closest('button, .confirm')) open(t.id); }}
            onKeyDown={e => { if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); open(t.id); } }}>
            <div className="tc-top"><b>{t.name}</b>{t.source === 'sample' && <span className="pill sunp">Sample</span>}</div>
            <span className="small">{PL.length} players · {lu} lineup{lu === 1 ? '' : 's'}{need ? ` · ${need} need positions` : ''}</span>
            <div className="tc-act">{s.ui.confirmTeamDel === t.id
              ? <span className="confirm">Delete this team and its lineups? <button className="btn danger" data-act="team-del-yes" onClick={() => up(d => {
                delete d.db.teams[t.id]; delete d.db.lineups[t.id]; if (d.db.games) delete d.db.games[t.id]; if (d.db.cur === t.id) d.db.cur = null; d.ui.confirmTeamDel = null; writeStore(d); toast(d, 'Team deleted');
              })}>Delete</button><button className="btn ghost" data-act="team-del-no" onClick={() => up(d => { d.ui.confirmTeamDel = null; })}>Keep</button></span>
              : <><button className="btn primary" data-team={t.id} onClick={() => open(t.id)}>Open</button>
                <button className="btn ghost" data-act="team-edit" onClick={() => { up(d => openTeamEdit(d, t.id)); focusSoon('tName', true); }}>Rename</button>
                <button className="btn ghost danger" data-act="team-del" onClick={() => up(d => { d.ui.confirmTeamDel = t.id; })}>Delete</button></>}</div>
          </div>
        );
      })}</div>
        : <div className="empty" style={{ padding: '28px 16px' }}><b>No teams yet</b>Add your roster to start building lineups.
          <div className="btnrow" style={{ justifyContent: 'center', marginTop: 12 }}><button className="btn primary" data-act="team-new" onClick={newTeam}>+ Add your team</button>
            <button className="btn" data-act="sample-add" onClick={() => up(d => { d.db.seeded = false; seedSample(d.db); writeStore(d); })}>Add the sample team</button></div></div>}
      <p className="small" style={{ marginTop: 10 }}>Saved in this browser. Use More &gt; Backup to move a team to another device.</p>
    </section>
  </>);
}

function RosterPreview({ text }: { text: string }) {
  const { players, skipped } = parseRoster(text);
  if (!players.length) return <p className="small" style={{ marginTop: 8 }}>{text.trim() ? 'No players found yet. Put each player on their own line.' : 'You can also start with no players and add them one at a time.'}</p>;
  return (<>
    <div className="tscroll" style={{ marginTop: 10 }}><table className="gl prev"><thead><tr><th>#</th><th>Name</th><th>Positions</th><th>Hand</th><th>Back row</th><th>Passer</th></tr></thead><tbody>
      {players.map((p, i) => <tr key={i}><td>{p.jersey}</td><td><b>{p.first}</b> {p.last}</td><td>{p.roles.length ? p.roles.join('/') : <span className="small" style={{ color: 'var(--warn)' }}>add later</span>}</td><td>{p.hand === 'L' ? 'Left' : 'Right'}</td><td>{p.backRow ? '✓' : ''}</td><td>{p.passer ? '✓' : ''}</td></tr>)}
    </tbody></table></div>
    <p className="small" style={{ marginTop: 6 }}>{players.length} player{players.length > 1 ? 's' : ''} found{skipped.length ? ` · ${skipped.length} line${skipped.length > 1 ? 's' : ''} skipped` : ''}. A plain “L” means libero; write “lefty” for a left-handed hitter.</p>
  </>);
}

export function TeamDialog() {
  const { s, up } = useStore();
  const D = s.ui.tdlg!;
  const set = (k: 'name' | 'season' | 'text', v: string) => up(d => { d.ui.tdlg![k] = v; });
  const close = () => up(d => { d.ui.tdlg = null; });
  const save = () => up(d => {
    const T = d.ui.tdlg!, tm = d.db.teams[T.editId!];
    if (!T.name.trim()) { T.err = 'Give the team a name.'; return; }
    if (tm) { tm.name = T.name.trim(); tm.season = T.season.trim(); tm.updatedAt = new Date().toISOString(); writeStore(d); }
    d.ui.tdlg = null; toast(d, 'Team updated');
  });
  const create = () => up(d => {
    const T = d.ui.tdlg!;
    if (!T.name.trim()) { T.err = 'Give the team a name.'; return; }
    const { players } = parseRoster(T.text);
    const t = teamFrom({ name: T.name.trim(), season: T.season.trim(), players: assignIds(players) });
    d.ui.tdlg = null; d.db.teams[t.id] = t; d.db.lineups[t.id] = []; openTeam(d, t.id);
    toast(d, players.length ? `${t.name} created with ${players.length} players` : `${t.name} created`);
  });
  const fields = (
    <div className="sec"><div className="row2">
      <label className="lbl2">Team name<input type="text" id="tName" value={D.name} placeholder="e.g. 14 Black" onChange={e => set('name', e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && D.editId) { e.preventDefault(); save(); } }} /></label>
      <label className="lbl2">Season<input type="text" id="tSeason" value={D.season} placeholder="2026-27" onChange={e => set('season', e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && D.editId) { e.preventDefault(); save(); } }} /></label>
    </div></div>
  );
  const bg = (e: React.MouseEvent) => { if (e.target === e.currentTarget) close(); };
  if (D.editId) return (
    <div className="sheet" onClick={bg}><div className="panel" role="dialog" aria-modal="true" aria-label="Edit team" style={{ maxWidth: 560 }}>
      <div className="phead"><h2>Edit team</h2><span className="grow" /><button className="btn" data-act="tdlg-close" onClick={close}>Cancel</button></div>
      {fields}
      {D.err && <p className="err-text">{D.err}</p>}
      <div className="btnrow" style={{ marginTop: 14, justifyContent: 'flex-end' }}><button className="btn primary" data-act="tdlg-save" onClick={save}>Save</button></div>
    </div></div>
  );
  return (
    <div className="sheet" onClick={bg}><div className="panel" role="dialog" aria-modal="true" aria-label="Add your team" style={{ maxWidth: 860 }}>
      <div className="phead"><h2>Add your team</h2><span className="grow" /><button className="btn" data-act="tdlg-close" onClick={close}>Cancel</button></div>
      {fields}
      <div className="sec"><h3>Roster</h3><p className="small" style={{ margin: '-4px 0 8px' }}>Paste from a spreadsheet or type one player per line: jersey, name, positions (S, OH, M, OPP, L, DS), then <b>lefty</b>, <b>back row</b> or <b>passer</b> if they apply. You can fix anything later on the Roster tab.</p>
        <textarea id="tRoster" rows={8} placeholder={PASTE_EXAMPLE} value={D.text} onChange={e => set('text', e.target.value)} />
        <div id="tPreview"><RosterPreview text={D.text} /></div></div>
      {D.err && <p className="err-text">{D.err}</p>}
      <div className="btnrow" style={{ marginTop: 14, justifyContent: 'flex-end' }}><button className="btn primary" data-act="tdlg-create" onClick={create}>Create team</button></div>
    </div></div>
  );
}

const dlIcon = <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2v8m0 0l-3-3m3 3l3-3M3 12.5h10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;

export function BackupDialog() {
  const { s, up, get } = useStore();
  const B = s.ui.bk!, team = teamOf(s), n = Object.keys(s.db.teams).length;
  const pasteRef = useRef<HTMLTextAreaElement>(null), textRef = useRef<HTMLTextAreaElement>(null);
  const close = () => up(d => { d.ui.bk = null; });
  const download = (ids: string[], label: string) => {
    const data = backupJSON(get().db, ids), file = backupFileName(label);
    let msg = '';
    try {
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = file; document.body.appendChild(a); a.click(); a.remove();
      msg = 'If nothing downloaded, use the copy box below.';
    } catch { /* downloads blocked: the copy box below is the way out */ }
    up(d => { d.ui.bk = { ...d.ui.bk!, msg, ok: !!msg, text: data, file }; });
  };
  const restore = (text: string) => up(d => {
    const res = restoreBackup(d.db, text);
    d.ui.bk = { ...d.ui.bk!, msg: res.msg, ok: res.ok };
    if (!res.ok) return;
    const tid = d.ui.teamId;
    if (tid && !d.ui.home && res.ids.includes(tid)) openTeam(d, tid, true);
    writeStore(d);
  });
  const copy = async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(B.text); ok = true; }
    catch { const el = textRef.current; if (el) { el.select(); try { ok = document.execCommand('copy'); } catch { /* fall through to the message */ } } }
    up(d => toast(d, ok ? 'Backup copied' : 'Couldn’t copy. Select the text and copy it yourself.'));
  };
  const savedAt = s.save.at || s.db.savedAt;
  return (
    <div className="sheet" onClick={e => { if (e.target === e.currentTarget) close(); }}><div className="panel" role="dialog" aria-modal="true" aria-label="Backup" style={{ maxWidth: 640 }}>
      <div className="phead"><h2>Backup and restore</h2><span className="grow" /><button className="btn" data-act="bk-close" onClick={close}>Close</button></div>
      <p className="small" style={{ margin: '-4px 0 12px' }}>Your teams live in this browser only. A backup file keeps them safe, moves them to another device, or shares a team with another coach. {savedAt ? `Last saved ${new Date(savedAt).toLocaleString()}.` : ''}</p>
      <div className="sec"><h3>Download</h3><div className="btnrow">
        <button className="btn primary" data-act="bk-all" disabled={!n} onClick={() => download(Object.keys(get().db.teams), 'courtside-backup')}>{dlIcon} All my teams ({n})</button>
        {team && !s.ui.home && <button className="btn" data-act="bk-one" onClick={() => { up(persist); download([team.id], team.name); }}>{dlIcon} Just {team.name}</button>}
      </div></div>
      <div className="sec"><h3>Restore</h3><p className="small" style={{ margin: '0 0 8px' }}>Pick a backup file. Teams in it are added; a team you already have is replaced by the file’s copy.</p>
        <input type="file" id="bkFile" accept=".json,application/json" onChange={e => {
          const f = e.target.files && e.target.files[0]; if (!f) return;
          const r = new FileReader(); r.onload = () => restore(String(r.result)); r.onerror = () => up(d => { d.ui.bk = { ...d.ui.bk!, msg: 'Couldn’t read that file.', ok: false }; }); r.readAsText(f);
        }} />
        <details className="pastebox" style={{ marginTop: 10 }}><summary>Or paste backup text</summary><textarea id="bkPaste" rows={5} placeholder='{"app":"courtside", ...}' ref={pasteRef} />
          <button className="btn" style={{ marginTop: 6 }} data-act="bk-paste" onClick={() => restore(pasteRef.current ? pasteRef.current.value.trim() : '')}>Restore from text</button></details></div>
      {B.msg && <div className={`alert ${B.ok ? 'ok' : ''}`} style={{ marginTop: 10 }}><span>{B.msg}</span></div>}
      {B.text && <div className="sec"><p className="small" style={{ margin: '0 0 6px' }}>Downloads are blocked here. Copy this text, paste it into a file, and save it as <b>{B.file}</b>.</p>
        <textarea rows={6} readOnly id="bkText" ref={textRef} value={B.text} /><div className="btnrow" style={{ marginTop: 8 }}><button className="btn" data-act="bk-copy" onClick={copy}>Copy backup</button></div></div>}
    </div></div>
  );
}
