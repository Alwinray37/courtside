/* New lineup / Edit setup dialog: offense, positions or serving order, setters, liberos and plan, DS subs, passers. */
import { ENG } from '../../engine';
import type { Lineup, Player, System, Team } from '../../domain/types';
import { curOf, saveLineup, teamOf, toast, useStore, type D, type LineupDlg } from '../store';
import { ROMAN, SYS } from '../lib/constants';
import { helpers } from '../lib/helpers';
import {
  applyLiberoPlan, applySubs, autoPos, buildFromDlg, dlgCourt, dlgLineup, dsBackRs, dsBench, dsSummary, dsZone, hitSwaps, libBack, libDefault,
  normalizePlan, posFromOrder, posKeys, posLabel, posOrder, posRole, settle, switchSystem, syncPos, two8, ZNAME, ZSHORT,
} from '../lib/lineupDialog';

const ZDESC: Record<number, string> = { 1: 'right back, serving', 6: 'middle back', 5: 'left back', 4: 'left front', 3: 'middle front', 2: 'right front' };
const SETTER_HELP: Record<System, string> = { '5-1': 'Pick the setter from the serving order.', '5-2': 'Setter A is in the serving order and sets from the back row. Setter B subs in for her whenever that spot is in the front row.', '6-2': 'Both setters go in the serving order, three spots apart. The back-row one sets and the front-row one hits.', '4-2': 'Both setters go in the serving order, three spots apart. The front-row one sets.' };

type Edit = (fn: (D: LineupDlg, team: Team, d: D) => void, keepErr?: boolean) => void;

function PlayerOpts({ team, filter = () => true, blank }: { team: Team; filter?: (p: Player) => boolean; blank?: string }) {
  const h = helpers(team);
  return <>{blank !== undefined && <option value="">{blank}</option>}{team.players.filter(filter).map(p => <option key={p.id} value={p.id}>{h.full(p.id)}</option>)}</>;
}

function HitView({ D, team, edit }: { D: LineupDlg; team: Team; edit: Edit }) {
  if (D.system !== '6-2') return null;
  const h = helpers(team), bench = dlgCourt(D, team).filter(p => !D.order.includes(p.id));
  const sel = (id: 'dHA' | 'dHB', key: 'hitA' | 'hitB', who: string) => (
    <label className="lbl2">When {who ? h.nm(who) : 'this setter'} is front row<select id={id} value={D[key] || ''} onChange={e => { const v = e.target.value; edit(D => { D[key] = v; }); }}><option value="">She stays in and hits</option>
      {bench.map(p => <option key={p.id} value={p.id}>{h.full(p.id)} subs in to hit{p.roles.length ? ` · ${p.roles.join('/')}` : ''}</option>)}</select></label>
  );
  return (
    <div style={{ marginTop: 10 }}><p className="small" style={{ margin: '0 0 6px' }}>Front-row hitters (optional). Each setter can sub out for a hitter while she’s in the front row, then come back in to set. Use two different hitters: a sub can only go back in for the player she replaced.</p>
      <div className="row2">{sel('dHA', 'hitA', D.setterA)}{sel('dHB', 'hitB', D.setterB)}</div></div>
  );
}

function PosView({ D, team, edit }: { D: LineupDlg; team: Team; edit: Edit }) {
  const h = helpers(team), keys = posKeys(D), court = dlgCourt(D, team);
  const ids = keys.map(k => D.pos[k]).filter(Boolean), dup = ids.length !== new Set(ids).size;
  const o = posOrder(D), full6 = o.every(Boolean) && !dup, pr = D.pvR || 1;
  const c = full6 ? ENG.court(dlgLineup(D), pr) : null;
  const keyOf = (id: string) => keys.find(k => D.pos[k] === id), short = (k: string) => posLabel(D, k).replace(' (opposite)', '');
  const tagOf = (id: string, z: number) => {
    if (!c) { const k = keyOf(id); return k ? short(k) : ''; }
    const base = c.base[z], k = keyOf(base);
    const sw = (D.system === '5-2' || D.system === '6-2') && id !== base && hitSwaps(D).concat(D.system === '5-2' && D.setterB ? [{ starter: D.setterA, sub: D.setterB }] : []).find(x => x.sub === id);
    const ds = !sw && id !== base ? (D.subs || []).find(x => x.in === id) : null;
    const role = two8(D.system) && sw ? 'Opposite' : k === 'S' && D.system === '5-2' && sw ? 'Setter' : k ? short(k) : '';
    return `${role}${sw ? ` · in for ${h.nm(base)}` : ds ? ` · sub for ${h.nm(base)}` : ''}${id === c.setter ? ' · setting' : ''}`;
  };
  const cell = (z: number) => {
    const id = c ? c.zones[z] : o[z - 1];
    return <div key={z} className={`pzc${z === 1 ? ' srv' : ''}${c && c.zones[z] === c.setter ? ' set' : ''}`}><i>{z}</i>{id ? <><b>{h.nm(id)}</b><span>{tagOf(id, z)}</span></> : <span>—</span>}</div>;
  };
  const sel = (k: string) => {
    const role = posRole(D, k), mine = court.filter(p => p.roles.includes(role)), rest = court.filter(p => !p.roles.includes(role)).sort((a, b) => (a.roles.includes('L') ? 1 : 0) - (b.roles.includes('L') ? 1 : 0));
    const opt = (p: Player) => <option key={p.id} value={p.id}>{h.full(p.id)}{p.roles.length ? ` · ${p.roles.join('/')}` : ''}</option>;
    return (
      <label key={k} className="lbl2">{posLabel(D, k)}<select data-pos={k} value={D.pos[k] || ''} onChange={e => { const v = e.target.value; edit(D => { D.pos[k] = v; }); }}><option value="">Choose</option>
        {mine.length > 0 && <optgroup label={`Plays ${role === 'M' ? 'middle' : role === 'S' ? 'setter' : role}`}>{mine.map(opt)}</optgroup>}
        <optgroup label={mine.length ? 'Everyone else' : 'Roster'}>{rest.map(opt)}</optgroup></select></label>
    );
  };
  return (
    <div className="sec"><h3>Positions</h3><p className="small" style={{ margin: '-4px 0 8px' }}>Pick who plays each spot and the rotation you start in. The serving order is set for you{D.midFirst ? ' (setter, then middle, then outside)' : ' (setter, outside, middle, opposite, outside, middle)'}.</p>
      <div className="posgrid">{keys.map(sel)}</div>
      {D.system === '5-2' && <div className="row2" style={{ marginTop: 10 }}><label className="lbl2">Front-row setter (from the bench)<select id="dSB" value={D.setterB || ''} onChange={e => { const v = e.target.value; edit(D => { D.setterB = v; }); }}><option value="">Choose</option>
        {court.filter(p => !ids.includes(p.id)).map(p => <option key={p.id} value={p.id}>{h.full(p.id)}</option>)}</select></label><span /></div>}
      <HitView D={D} team={team} edit={edit} />
      <div className="row2" style={{ marginTop: 10 }}><label className="lbl2">Start in<select id="dStart" value={D.start} onChange={e => { const v = +e.target.value; edit(D => { if (v !== D.start) D.pvR = 1; D.start = v; }); }}>
        {[1, 6, 5, 4, 3, 2].map(z => <option key={z} value={z}>Rotation {z}: setter {ZDESC[z]}</option>)}</select></label>
        <label className="chk" style={{ alignSelf: 'end' }}><input type="checkbox" id="dMid" checked={D.midFirst} onChange={e => { const v = e.target.checked; edit(D => { D.midFirst = v; }); }} /> Middle follows the setter</label></div>
      {dup && <p className="err-text">The same player is in two positions.</p>}
      <div className="pzwrap">
        {full6 && <div className="roles pztabs">{[1, 2, 3, 4, 5, 6].map(r => { const cc = ENG.court(dlgLineup(D), r); return <button key={r} className="rchip" aria-pressed={r === pr} data-act="pv-r" title={cc.setter ? `${h.nm(cc.setter)} sets from zone ${cc.zoneOf[cc.setter]}` : ''} onClick={() => edit(D => { D.pvR = r; }, true)}>R{r}{r === 1 ? ' · start' : ''}</button>; })}</div>}
        <div className="pznet">Net</div><div className="pzcourt">{[4, 3, 2, 5, 6, 1].map(cell)}</div>
        <p className="small">Serving order: {o.map((id, i) => `${ROMAN[i]} ${id ? h.nm(id) : '—'}`).join(' → ')}. Your starting rotation is R1 in the tool, and R2–R6 follow in match order. Tap a rotation to see who’s on the court, with subs in.</p></div>
      <button className="btn ghost" data-act="dlg-manual" style={{ marginTop: 6 }} onClick={() => edit(D => { D.manual = true; })}>Edit serving order by hand</button></div>
  );
}

function PlanView({ D, team, edit }: { D: LineupDlg; team: Team; edit: Edit }) {
  const h = helpers(team), libs = [D.l1, D.l2].filter(Boolean);
  if (!libs.length) return <p className="small" style={{ margin: '8px 0 0' }}>No libero picked. Mark a player as L on the Roster tab to use one.</p>;
  const fill = (a: 'plan-mid' | 'plan-split' | 'plan-none') => edit((D, tm) => { for (let r = 1; r <= 6; r++) D.plan[r] = a === 'plan-none' ? { lib: '', rep: '' } : { lib: a === 'plan-split' && r >= 4 ? D.l2 : D.l1, rep: libDefault(D, r, tm) }; });
  return <>
    <div className="btnrow" style={{ margin: '10px 0 6px', alignItems: 'center' }}><span className="small">Quick fill:</span>
      <button className="btn ghost" data-act="plan-mid" onClick={() => fill('plan-mid')}>{h.nm(libs[0])} in for the middles</button>
      {libs[1] && <button className="btn ghost" data-act="plan-split" onClick={() => fill('plan-split')}>{h.nm(libs[0])} R1–3, {h.nm(libs[1])} R4–6</button>}
      <button className="btn ghost" data-act="plan-none" onClick={() => fill('plan-none')}>No libero</button></div>
    <div className="tscroll"><table className="gl libplan"><thead><tr><th>Rotation</th><th>Libero</th><th>Goes in for</th></tr></thead><tbody>{[1, 2, 3, 4, 5, 6].map(r => {
      const p = D.plan[r] || { lib: '', rep: '' }, back = libBack(D, r);
      return (
        <tr key={r}><td><b>R{r}</b></td>
          <td><select data-plib={r} aria-label={`Libero in rotation ${r}`} value={p.lib} onChange={e => { const v = e.target.value; edit(D => { const q = D.plan[r]; if (q.lib !== v) { q.lib = v; q.rep = ''; } }); }}><option value="">No libero</option>{libs.map(id => <option key={id} value={id}>{h.nm(id)}</option>)}</select></td>
          <td><select data-prep={r} aria-label={`Libero replaces in rotation ${r}`} disabled={!p.lib} value={p.rep} onChange={e => { const v = e.target.value; edit(D => { D.plan[r].rep = v; }); }}>{back.map(id => <option key={id} value={id}>in for {h.nm(id)} ({h.P(id).roles.join('/') || '?'})</option>)}</select></td></tr>
      );
    })}</tbody></table></div>
    <p className="small" style={{ margin: '6px 0 0' }}>She can only go in for a back-row player, never the setter. The list updates when you change the serving order or setters.</p>
  </>;
}

function DsView({ D, team, edit }: { D: LineupDlg; team: Team; edit: Edit }) {
  const h = helpers(team), bench = dsBench(D, team);
  return (
    <div className="sec"><h3>Subs</h3><p className="small" style={{ margin: '-4px 0 8px' }}>A DS for passing or a hitter for the front row: pick who comes in, for whom, and in which rotations. Back-row rotations are picked for you; front-row ones are marked. You can also sub right inside any rotation.</p>
      {(D.subs || []).map((s, i) => {
        const sum = dsSummary(D, s, team);
        return (
          <div key={i} className="dsrow">
            <label className="lbl2">DS<select data-dsin={i} value={s.in} onChange={e => { const v = e.target.value; edit(D => { D.subs[i].in = v; }); }}><option value="">Choose</option>
              {bench.concat(s.in && !bench.some(p => p.id === s.in) ? [h.P(s.in)] : []).map(p => <option key={p.id} value={p.id}>{h.full(p.id)}{p.roles.length ? ` (${p.roles.join('/')})` : ''}</option>)}</select></label>
            <label className="lbl2">Goes in for<select data-dsout={i} value={s.out} onChange={e => { const v = e.target.value; edit(D => { const x = D.subs[i]; if (x.out !== v) { x.out = v; x.rs = v ? dsBackRs(D, v) : []; } }); }}><option value="">Choose</option>
              {D.order.map(id => <option key={id + ':' + i} value={id}>{h.P(id).roles.join('/') || '?'} {h.full(id)}</option>)}</select></label>
            <div className="lbl2">Rotations<div className="roles" style={{ marginTop: 4 }}>{[1, 2, 3, 4, 5, 6].map(r => {
              const z = s.out ? dsZone(D, s.out, r) : undefined;
              return <button key={r} className={`rchip ${z && ENG.isFront(z) ? 'frontz' : ''}`} aria-pressed={s.rs.includes(r)} data-act="ds-r" disabled={!s.out} title={z ? ZNAME[z] : 'not on court'}
                onClick={() => edit(D => { const x = D.subs[i]; x.rs = x.rs.includes(r) ? x.rs.filter(y => y !== r) : x.rs.concat(r).sort(); })}>R{r}{z ? ` · ${ZSHORT[z]}` : ''}</button>;
            })}</div></div>
            <button className="btn ghost danger" data-act="ds-rm" aria-label="Remove this sub" onClick={() => edit(D => { D.subs.splice(i, 1); })}>Remove</button>
            {sum && <p className="small dssum">{sum}</p>}</div>
        );
      })}
      {bench.length ? <button className="btn" data-act="ds-add" onClick={() => edit((D, tm) => {
        const b = dsBench(D, tm), P = helpers(tm).P, pick = b.find(p => p.roles.includes('DS')) || b.find(p => !p.roles.includes('S')) || b[0];
        const out = D.order.find(id => P(id).roles.includes('OPP') && id !== D.setterA) || '';
        D.subs.push({ in: pick ? pick.id : '', out, rs: out ? dsBackRs(D, out) : [] });
      })}>+ Add a sub</button> : <p className="small">Everyone on the roster is already in the lineup.</p>}
    </div>
  );
}

export function LineupDialog() {
  const { s, up } = useStore();
  const D = s.ui.dlg!, team = teamOf(s)! as Team, L = curOf(s) as Lineup | null;
  const edit: Edit = (fn, keepErr) => up(d => { const DD = d.ui.dlg; if (!DD) return; const tm = teamOf(d) as Team; fn(DD as LineupDlg, tm, d); if (!keepErr) DD.err = ''; settle(DD as LineupDlg, tm); });
  const two = D.system !== '5-1';
  const build = () => up(d => {
    const DD = d.ui.dlg as LineupDlg, tm = teamOf(d) as Team, ex = curOf(d) as Lineup | null;
    const res = buildFromDlg(DD, tm, ex);
    if (typeof res === 'string') { DD.err = res; return; }
    const list = d.db.lineups[d.ui.teamId!] || (d.db.lineups[d.ui.teamId!] = []);
    const i = DD.mode === 'edit' ? list.findIndex(x => x.id === res.id) : -1;
    if (i >= 0) list[i] = res; else list.push(res);
    d.ui.cur = res.id; d.ui.view = 'board'; d.ui.bd = { r: 1 }; d.ui.bdHist = {};
    const msg = DD.mode === 'edit' ? 'Lineup rebuilt' : 'Lineup built';
    d.ui.dlg = null; saveLineup(d, list[i >= 0 ? i : list.length - 1]); toast(d, msg);
  });
  const rename = () => up(d => {
    const DD = d.ui.dlg as LineupDlg, tm = teamOf(d) as Team, LL = curOf(d) as Lineup; if (!LL) return;
    if (DD.order.join() !== LL.order.join() || DD.system !== LL.system || (LL.system === '6-2' && JSON.stringify(hitSwaps(DD)) !== JSON.stringify(LL.swaps || []))) { DD.err = 'You changed positions, the starting rotation, the offense or the front-row hitter subs. Use Rebuild lineup to apply that.'; return; }
    if (!DD.name.trim()) { DD.err = 'Give the lineup a name.'; return; }
    LL.name = DD.name.trim();
    if ((DD.subs || []).some(x => x.in && LL.order.includes(x.in))) { DD.err = 'A DS has to come off the bench, not from the serving order.'; return; }
    const sc = applySubs(LL, DD, tm), n = applyLiberoPlan(LL, DD, tm);
    d.ui.dlg = null; saveLineup(d, LL);
    toast(d, n || sc.length ? `Saved. ${sc.length ? `Subs changed in R${sc.join(', R')}. ` : ''}${n ? `Libero changed in ${n} rotation${n > 1 ? 's' : ''}. ` : ''}Those formations re-lined up.` : 'Saved');
  });
  return (
    <div className="sheet" onClick={e => { if (e.target === e.currentTarget) up(d => { d.ui.ed = null; d.ui.dlg = null; }); }}><div className="panel" role="dialog" aria-modal="true" aria-label="Lineup setup" style={{ maxWidth: 920 }}>
      <div className="phead"><h2>{D.mode === 'edit' ? 'Edit lineup setup' : 'New lineup'}</h2><span className="grow" /><button className="btn" data-act="dlg-close" onClick={() => up(d => { d.ui.dlg = null; })}>Cancel</button></div>
      <div className="sec"><h3>Name</h3><input type="text" id="dName" value={D.name} placeholder="e.g. Middle in 2 / OH1 starts" onChange={e => { const v = e.target.value; up(d => { if (d.ui.dlg) d.ui.dlg.name = v; }); }} /></div>
      <div className="sec"><h3>Offense</h3><div className="sysopts">{(Object.entries(SYS) as [System, { label: string; d: string }][]).map(([k, v]) => (
        <button key={k} className="sysopt" aria-pressed={D.system === k} data-sys={k} onClick={() => up(d => { if (d.ui.dlg) switchSystem(d.ui.dlg as LineupDlg, k, teamOf(d) as Team); })}><b>{v.label}</b><span>{v.d}</span></button>
      ))}</div></div>
      {D.manual ? <>
        <div className="sec"><h3>Serving order</h3><p className="small" style={{ margin: '-4px 0 8px' }}>Spot I is in zone 1 in R1 and serves first. Each next spot is the next server. <button className="btn ghost" data-act="dlg-positions" onClick={() => up(d => {
          const DD = d.ui.dlg as LineupDlg, tm = teamOf(d) as Team;
          if (!posFromOrder(DD, tm)) { autoPos(DD, tm); toast(d, 'The setter wasn’t in the serving order, so positions were filled from player roles.'); }
          DD.manual = false; DD.err = ''; syncPos(DD); normalizePlan(DD, tm);
        })}>Use positions instead</button></p>
          <div className="newgrid">{D.order.map((id, i) => <label key={i}>{ROMAN[i]}<select data-ord={i} value={id} onChange={e => { const v = e.target.value; edit(D => { D.order[i] = v; }); }}>
            {!id && <option value="" />}<PlayerOpts team={team} filter={p => p.id !== D.l1 && p.id !== D.l2} /></select></label>)}</div></div>
        <div className="sec"><h3>Setter{two ? 's' : ''}</h3><p className="small" style={{ margin: '-4px 0 8px' }}>{SETTER_HELP[D.system]}</p>
          <div className="row2"><label className="lbl2">{two ? 'Setter A' : 'Setter'}<select id="dSA" value={D.setterA || ''} onChange={e => { const v = e.target.value; edit(D => { D.setterA = v; }); }}><PlayerOpts team={team} blank="Choose" /></select></label>
            {two ? <label className="lbl2">Setter B<select id="dSB" value={D.setterB || ''} onChange={e => { const v = e.target.value; edit(D => { D.setterB = v; }); }}><PlayerOpts team={team} blank="Choose" /></select></label> : <span />}</div>
          <HitView D={D} team={team} edit={edit} /></div>
      </> : <PosView D={D} team={team} edit={edit} />}
      <div className="sec"><h3>Liberos</h3><div className="row2">
        <label className="lbl2">Libero 1<select id="dL1" value={D.l1 || ''} onChange={e => { const v = e.target.value; edit(D => { D.l1 = v; }); }}><PlayerOpts team={team} blank="None" filter={p => p.roles.includes('L') && !D.order.includes(p.id)} /></select></label>
        <label className="lbl2">Libero 2<select id="dL2" value={D.l2 || ''} onChange={e => { const v = e.target.value; edit(D => { D.l2 = v; }); }}><PlayerOpts team={team} blank="None" filter={p => p.roles.includes('L') && p.id !== D.l1 && !D.order.includes(p.id)} /></select></label></div>
        <PlanView D={D} team={team} edit={edit} /></div>
      <DsView D={D} team={team} edit={edit} />
      <div className="sec"><h3>Serve receive</h3><label className="lbl2" style={{ maxWidth: 220 }}>Passers<select id="dPass" value={D.passers} onChange={e => { const v = +e.target.value; edit(D => { D.passers = v; }); }}>
        <option value="3">3 passers</option><option value="4">4 passers</option><option value="2">2 passers</option></select></label></div>
      {D.err && <p className="err-text">{D.err}</p>}
      <div className="btnrow" style={{ marginTop: 16, justifyContent: 'flex-end' }}>
        {D.mode === 'edit' && L && <><span className="small" style={{ alignSelf: 'center' }}>Rebuild redoes all six formations and calls. Save keeps them and only applies the name, libero plan and DS subs.</span><button className="btn" data-act="dlg-rename" onClick={rename}>Save without rebuilding</button></>}
        <button className="btn primary" data-act="dlg-build" onClick={build}>{D.mode === 'edit' ? 'Rebuild lineup' : 'Build lineup'}</button></div>
    </div></div>
  );
}
