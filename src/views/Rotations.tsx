/* Serving order view. */
import type React from 'react';
import { ENG } from '../engine';
import type { Court as CourtT } from '../engine';
import { curOf, teamOf, useStore } from '../store';
import { ROMAN } from '../lib/constants';
import { helpers, type H } from '../lib/helpers';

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
