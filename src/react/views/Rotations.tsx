/* Rotations: all six at a glance with status. Serving order view. */
import type React from 'react';
import { ENG } from '../../engine';
import type { Court as CourtT } from '../../engine';
import { curOf, teamOf, useStore } from '../store';
import { ROMAN } from '../lib/constants';
import { helpers, isF, spotted, statusOf, type H } from '../lib/helpers';
import { Court, FrontRowList, Legend } from '../components/Court';
import { FixPanel, openEditor, fixAll, fixOne, ghostsFor } from './Editor';

export function RotationsView() {
  const { s, up } = useStore();
  const L = curOf(s), team = teamOf(s)!;
  if (!L) return <div className="empty"><b>No lineups yet</b>Add your first lineup with “New lineup”.</div>;
  const h = helpers(team, L);
  let errs = 0, warns = 0; const chips: React.JSX.Element[] = [];
  const cards = [1, 2, 3, 4, 5, 6].map(r => {
    const rot = spotted(L, r), c = ENG.court(L, r), iss = ENG.callCheck(L, r, team, rot), st = statusOf(iss);
    const e = iss.filter(i => i.level === 'error').length, w = iss.filter(i => i.level === 'warn').length;
    errs += e; warns += w;
    if (e || w) chips.push(<button key={r} className={`pill ${e ? 'err' : 'warn'}`} data-open={r} onClick={() => up(d => openEditor(d, r))}>R{r}: {(iss.find(i => i.level === 'error') || iss.find(i => i.level === 'warn'))!.msg.split('.')[0]}</button>);
    const sz = c.setter ? c.zoneOf[c.setter] : undefined;
    const lib = c.libero ? ` · ${h.nm(c.libero.id)} in for ${h.nm(c.libero.replaces)}` : '';
    const open = () => up(d => openEditor(d, r));
    const fix = ghostsFor(s.ui.fixLog, L.id, r);
    return (
      <div key={r} className="rot" role="button" tabIndex={0} data-open={r} data-rot-card={r} aria-label={`Open rotation ${r}`}
        onClick={ev => { if (!(ev.target as Element).closest('button')) open(); }}
        onKeyDown={ev => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target === ev.currentTarget) { ev.preventDefault(); open(); } }}>
        <div className="rothead"><div className="num">{r}</div><div className="meta"><b>{c.setter ? `${h.nm(c.setter)} sets · zone ${sz}` : 'No setter on court'}{r === 1 ? ' · start' : ''}</b><span>{isF(sz) ? 'Setter front row' : 'Setter back row'}{lib}</span></div>
          {st.cls !== 'ok' && <span className={`pill ${st.cls}`}>{st.t}</span>}
          {(e || w) > 0 && <button className="btn fixbtn" data-act="autofix" onClick={() => up(d => fixOne(d, r))}>Fix it</button>}</div>
        <Court L={L} r={r} h={h} issues={iss} ghosts={fix} fixKey={s.ui.fixLog ? String(s.ui.fixLog.seq) : null} />
        <FrontRowList L={L} r={r} calls={rot.calls} issues={iss} h={h} />
        {rot.note && <div className="note">{rot.note}</div>}
      </div>
    );
  });
  return (<>
    {(errs || warns) > 0 && <div className="summary"><button className="btn primary" data-act="autofix-all" onClick={() => up(fixAll)}>Fix all</button>
      <span className={`pill ${errs ? 'err' : 'warn'}`}>{errs ? `${errs} rule problem${errs > 1 ? 's' : ''}` : ''}{errs && warns ? ' · ' : ''}{warns ? `${warns} to check` : ''}</span>{chips}</div>}
    <FixPanel />
    <div className="board">{cards}</div>
    <div className="legend" style={{ marginTop: 22 }}><Legend /></div>
  </>);
}

const ordinal = (n: number) => n + (['th', 'st', 'nd', 'rd'][n % 10 > 3 || [11, 12, 13].includes(n % 100) ? 0 : n % 10] || 'th');
function NameIn({ c, z, h }: { c: CourtT; z: number; h: H }) {
  const id = c.zones[z];
  const st = id === c.setter ? { color: 'var(--warn)', fontWeight: 700 } : c.libero && c.libero.id === id ? { color: 'var(--lib)', fontWeight: 700 } : undefined;
  return <span style={st}>{h.nm(id)}</span>;
}
const join = (els: React.JSX.Element[]) => els.flatMap((e, i) => i ? [<span key={'s' + i}> · </span>, e] : [e]);

export function ServeView() {
  const { s } = useStore();
  const L = curOf(s), team = teamOf(s)!; if (!L) return null;
  const h = helpers(team, L), cy = ENG.cycle(L, team);
  const lib = new Set(L.rotations.filter(r => r && r.libero).map(r => r.libero!.id));
  return (<>
    <div className="order">{L.order.map((id, i) => {
      const sw = (L.swaps || []).find(x => x.starter === id);
      return <div key={i} className="slot"><div className="roman">{ROMAN[i]} · serves {i === 0 ? 'first' : ordinal(i + 1)}</div><div className="pn">{h.full(id)}</div><div className="pr">{h.P(id).roles.join(' / ')}</div>{sw && <div className="swap">⇄ {h.nm(sw.sub)} in the front row</div>}</div>;
    })}</div>
    <div className="two"><div className="card tscroll"><table><thead><tr><th>Rot</th><th>Setter</th><th>Front row (4 · 3 · 2)</th><th>Back row (5 · 6 · 1)</th><th>Libero</th><th>Serves</th><th>Subs on entry</th></tr></thead><tbody>
      {cy.rows.map(x => { const c = x.c; return (
        <tr key={x.r}><td><span className="num" style={{ width: 28, height: 28, fontSize: 16 }}>{x.r}</span></td>
          <td>{c.setter ? <>{h.nm(c.setter)} <span className="small">z{c.zoneOf[c.setter]}</span></> : '—'}</td>
          <td>{join([4, 3, 2].map(z => <NameIn key={z} c={c} z={z} h={h} />))}</td><td>{join([5, 6, 1].map(z => <NameIn key={z} c={c} z={z} h={h} />))}</td>
          <td>{c.libero ? <>{h.nm(c.libero.id)} <span className="small">for {h.nm(c.libero.replaces)}</span></> : <span className="small">None</span>}</td>
          <td>{h.nm(x.server)}</td>
          <td>{x.events.length ? x.events.map((e, i) => <span key={i}>{i > 0 && ' '}<span className="pill warn">{e}</span></span>) : <span className="small">—</span>}</td></tr>
      ); })}
    </tbody></table></div>
      <div className="card"><div className="eyebrow">This lineup</div>
        <div style={{ display: 'flex', gap: 24, margin: '8px 0 14px', flexWrap: 'wrap' }}>
          <div><div className="bignum mono">{cy.subsPerCycle}</div><div className="small">subs per full rotation</div></div>
          <div><div className="bignum mono">{team.subLimit || 15}</div><div className="small">sub limit per set</div></div>
          <div><div className="bignum mono">{lib.size}</div><div className="small">libero{lib.size === 1 ? '' : 's'} used</div></div></div>
        <ul className="rules">
          <li><b>Re-entry:</b> a sub comes back only into the same spot in the serving order, which is how a setter swap stays legal.</li>
          <li><b>Liberos:</b> two can be named, but only one is on the court at a time. Libero swaps don’t count as subs, and a libero can only replace a back-row player.</li>
          <li><b>Libero serving:</b> USAV lets the libero serve in one rotation only. The “Serves” column shows who serves if you don’t use that option.</li>
          <li><b>Sub limit:</b> {team.subLimit || 15} per set. SCSN, USAV, AAU and NFHS all allow 15. Change it in the Set library tab if your event differs.</li>
        </ul></div></div>
  </>);
}
