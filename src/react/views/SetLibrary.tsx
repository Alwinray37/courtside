/* Set library tab: setter target, every set seen from the front of the net, best fits, and the editable set definitions. */
import type React from 'react';
import { ENG } from '../../engine';
import type { SetCall, Team } from '../../domain/types';
import { lineupsOf, persist, saveTeam, teamOf, toast, useStore, type D } from '../store';
import { TEMPO, hOf, tempoColor } from '../lib/constants';
import { helpers, SXT } from '../lib/helpers';
import { applyTarget, setTarget, sxLabel, SX_PRESETS } from '../lib/setTarget';
import { ComboLegend } from '../components/AnimCourt';
import { NInput } from '../components/NInput';

function retarget(d: D, x: number) {
  const team = teamOf(d) as Team, res = setTarget(team, lineupsOf(d), x);
  d.ui.retarget = res.retarget; saveTeam(d);
  return res.moved;
}

function SetterTarget() {
  const { s, up } = useStore();
  const team = teamOf(s)!, x = SXT(team), R = s.ui.retarget, nL = lineupsOf(s).length;
  return (
    <div className="card sxcard" style={{ marginBottom: 16 }}><div className="sxrow"><div><h3 style={{ margin: '0 0 4px' }}>Setter target</h3>
      <p className="small" style={{ margin: 0 }}>Where every pass goes. Their middle blocker lines up across from it, so moving it changes which pin she can reach. Zone 3 makes both pins the same distance from their middle. Quicks, the 2, Back 1, Back Gap and the slide move with her; pin sets and back-row sets (30, 40, Pipe, Bic, A, D) stay where they are (change which ones in the table below).</p></div>
      <svg viewBox="0 0 280 46" className="sxmini" aria-hidden="true"><rect x="10" y="8" width="260" height="30" rx="3" fill="var(--court)" stroke="var(--court-line)" /><rect x="10" y="4" width="260" height="4" fill="var(--net)" />
        <text x={10 + 260 / 6} y="31" textAnchor="middle" className="ctag">4</text><text x="140" y="31" textAnchor="middle" className="ctag">3</text><text x={10 + 260 * 5 / 6} y="31" textAnchor="middle" className="ctag">2</text>
        <circle cx={10 + x * 260} cy="16" r="6" fill="none" stroke="var(--set)" strokeWidth="2" strokeDasharray="2 2" /></svg></div>
      <div className="btnrow" style={{ marginTop: 8, alignItems: 'center' }}>
        {SX_PRESETS.map(([v, l]) => <button key={v} className="rchip" aria-pressed={Math.abs(v - x) < 0.005} data-sx={v} onClick={() => up(d => {
          const n = retarget(d, v), tm = teamOf(d) as Team, b1 = tm.glossary.find(g => g.code === 'Back 1');
          toast(d, `Setter target: ${sxLabel(SXT(tm))}.${n ? ` ${n} sets that key off the setter moved with her${b1 && b1.rel ? ` (Back 1 is now ${(b1.x * 9).toFixed(1)} m from the left)` : ''}.` : ''}`);
        })}>{l}</button>)}
        <NInput type="range" id="sxRange" min="0.4" max="0.85" step="0.01" value={x} aria-label="Setter target" style={{ maxWidth: 220 }} onCommit={v => up(d => { retarget(d, +v); })} />
        <span className="small">{sxLabel(x)}</span></div>
      {R && <div className="alert ok" style={{ marginTop: 10 }}><span>Receive spots re-lined in all {R.n} rotations of {nL} lineup{nL === 1 ? '' : 's'} for the new target.</span>
        <span className="btnrow"><button className="btn" data-act="retarget-undo" onClick={() => up(d => {
          const RR = d.ui.retarget!, tm = teamOf(d) as Team;
          if (RR.prevSx === undefined) delete tm.setterX; else tm.setterX = RR.prevSx;
          applyTarget(tm);
          lineupsOf(d).forEach((L, i) => (RR.prevSpots[i] || []).forEach((sp, k) => { if (sp && L.rotations[k]) L.rotations[k].spots = sp; }));
          d.ui.retarget = null; saveTeam(d); toast(d, 'Setter target and receive spots put back');
        })}>Undo</button><button className="btn ghost" data-act="retarget-ok" onClick={() => up(d => { d.ui.retarget = null; })}>OK</button></span></div>}
    </div>
  );
}

function Library() {
  const { s, up } = useStore();
  const team = teamOf(s)!, h = helpers(team), F = s.ui.lib, gl = team.glossary, sxt = SXT(team);
  const show = gl.filter(g => F.f === 'all' || (F.f === 'front' && g.row === 'F') || (F.f === 'back' && g.row === 'B') || (F.f === 'quick' && g.tempo === 1) || (F.f === 'pins' && (g.x < 0.15 || g.x > 0.85)));
  const W = 640, X3 = (x: number) => 34 + x * 572, netTop = 206, hitY = 176, px = X3(sxt), py = 198;
  const who = F.who ? h.P(F.who) : null;
  const placed: [number, number][] = [];
  const arcs = show.map(g => {
    const hx = X3(g.x), hy = g.row === 'B' ? hitY + 8 : hitY, peak = hitY - 18 - hOf(g) * 26;
    const cyy = 2 * peak - (py + hy) / 2, cx = (px + hx) / 2;
    const lx = cx; let ly = peak - 8;
    for (let t = 0; t < 14 && placed.some(p => Math.abs(p[0] - lx) < 44 && Math.abs(p[1] - ly) < 19); t++) { ly += (t % 2 ? -1 : 1) * 19 * (t + 1); ly = Math.max(14, Math.min(hitY - 24, ly)); }
    placed.push([lx, ly]);
    const f = who ? ENG.setFit(who, g, null, null, sxt) : null;
    const col = f ? (f.s >= 1 ? 'var(--ok)' : f.warn.some(w => /off-hand/.test(w)) || f.s < -3 ? 'var(--err)' : 'var(--ink-3)') : tempoColor(g.tempo);
    return { g, d: `M${px},${py} Q${cx},${cyy} ${hx},${hy}`, hx, hy, lx, ly, col };
  });
  const pick = (code: string) => up(d => { d.ui.lib.sel = d.ui.lib.sel === code ? null : code; });
  const selG = F.sel ? gl.find(g => g.code === F.sel) : undefined;
  const players = team.players.filter(p => !p.roles.includes('L'));
  const chip = (k: string, t: string) => <button key={k} className="rchip" aria-pressed={F.f === k} data-libf={k} onClick={() => up(d => { d.ui.lib.f = k; })}>{t}</button>;
  let detail: React.JSX.Element = <div className="card"><div className="eyebrow">Pick a set</div><p className="small" style={{ margin: '6px 0 0' }}>Tap any arc to see what it is and who on the roster fits it best. Every player can be given any set; the tool just ranks who fits.</p></div>;
  if (selG) {
    const ranked = players.filter(p => selG.row === 'F' || p.backRow || p.roles.includes('S')).map(p => ({ p, f: ENG.setFit(p, selG, null, null, sxt) })).sort((a, b) => b.f.s - a.f.s);
    const usedN = lineupsOf(s).reduce((n, L) => n + L.rotations.filter(r => r && Object.values(r.calls || {}).includes(selG.code)).length, 0);
    detail = (
      <div className="card"><div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}><span style={{ fontFamily: 'var(--display)', fontWeight: 800, fontSize: 34, lineHeight: 1 }}>{selG.code}</span><span className={`tag ${selG.row}`}>{selG.row === 'F' ? 'FRONT ROW' : 'BACK ROW'}</span><span className="tag" style={{ color: tempoColor(selG.tempo) }}>{TEMPO[selG.tempo].toUpperCase()}</span>{selG.oneFoot && <span className="tag" style={{ color: 'var(--ink-2)' }}>ONE-FOOT</span>}</div>
        <p style={{ margin: '8px 0' }}>{selG.desc}</p>
        <p className="small">{selG.x > sxt + 0.02 ? 'Set behind the setter: on-hand for lefties.' : selG.x < sxt - 0.1 ? 'Set in front of the setter: on-hand for righties; the ball crosses a lefty’s body.' : 'Set right at the setter.'} Used {usedN} time{usedN === 1 ? '' : 's'} in your saved lineups.</p>
        <div className="sec"><h3>Best fits on {team.name}</h3><ul className="hitlist">{ranked.slice(0, 5).map(x => (
          <li key={x.p.id}><span className={`chipi ${x.p.roles.includes('S') ? 's' : ''}`}>{h.lbl(x.p.id)}</span><div><b>{x.p.first}</b> <span className="small">{x.p.roles.join('/')}{x.p.hand === 'L' ? ' · lefty' : ''}</span><div className="small">{x.f.why.join(', ') || 'Can run it'}</div>{x.f.warn.length > 0 && <div className="small" style={{ color: 'var(--warn)' }}>{x.f.warn.join('. ')}</div>}</div></li>
        ))}</ul></div></div>
    );
  }
  return <>
    <div className="card libcard"><div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
      <div><div className="eyebrow">Set library · seen from the front of the net</div><div className="small">Arc height shows how high the set goes. Dashed arcs are back-row attacks.</div></div>
      <div className="btnrow" style={{ alignItems: 'center' }}>{chip('all', 'All')}{chip('front', 'Front row')}{chip('back', 'Back row')}{chip('quick', 'Quicks')}{chip('pins', 'Pins')}
        <select id="libWho" style={{ width: 'auto' }} value={F.who} onChange={e => { const v = e.target.value; up(d => { d.ui.lib.who = v; }); }}><option value="">Color by tempo</option>{players.map(p => <option key={p.id} value={p.id}>Fit for {p.first}{p.hand === 'L' ? ' (lefty)' : ''}</option>)}</select></div></div>
      <div className="tscroll"><svg className="libsvg" viewBox={`0 0 ${W} 290`} role="img" aria-label="Every set, seen from the front of the net">
        <text x={X3(0)} y="284" className="ctag">LEFT (ZONE 4)</text><text x={X3(0.5)} y="284" textAnchor="middle" className="ctag">MIDDLE (ZONE 3)</text><text x={X3(1)} y="284" textAnchor="end" className="ctag">RIGHT (ZONE 2)</text>
        {Array.from({ length: 41 }, (_, i) => <line key={'v' + i} x1={X3(i / 40)} x2={X3(i / 40)} y1={netTop} y2="262" stroke="var(--rule)" strokeWidth="1" />)}
        {Array.from({ length: 6 }, (_, j) => <line key={'h' + j} x1={X3(0)} x2={X3(1)} y1={netTop + 10 + j * 9} y2={netTop + 10 + j * 9} stroke="var(--rule)" strokeWidth="1" />)}
        <rect x={X3(0)} y={netTop - 4} width={X3(1) - X3(0)} height="8" fill="var(--net)" />
        {[0, 1].flatMap(e => Array.from({ length: 9 }, (_, k) => <rect key={e + ':' + k} x={X3(e) - 2} y={netTop - 70 + k * 10} width="4" height="10" fill={k % 2 ? 'var(--card)' : 'var(--ten)'} />))}
        {arcs.map(a => (
          <g key={a.g.code} className="arc" data-set={a.g.code} opacity={!F.sel || F.sel === a.g.code ? 1 : 0.18} style={{ cursor: 'pointer' }} onClick={() => pick(a.g.code)}>
            <path d={a.d} fill="none" stroke="transparent" strokeWidth="6" /><path d={a.d} fill="none" stroke={a.col} strokeWidth={F.sel === a.g.code ? 3.6 : 2.2} strokeLinecap="round" strokeDasharray={a.g.row === 'B' ? '7 5' : undefined} />
            <circle cx={a.hx} cy={a.hy} r="4" fill={a.col} />
            <rect x={a.lx - 19} y={a.ly - 9} width="38" height="17" rx="4" fill="var(--card)" stroke={a.col} /><text x={a.lx} y={a.ly} textAnchor="middle" dominantBaseline="central" style={{ fontFamily: 'var(--display)', fontWeight: 700, fontSize: 11, fill: 'var(--ink)' }}>{a.g.code}</text></g>
        ))}
        <circle cx={px} cy={py} r="9" fill="var(--sun)" /><text x={px} y={py + 20} textAnchor="middle" className="ctag">SETTER</text></svg></div>
      <div className="btnrow" style={{ margin: '6px 0 4px' }} aria-label="Sets">{show.map(g => <button key={g.code} className="rchip" aria-pressed={F.sel === g.code} data-set={g.code} onClick={() => pick(g.code)}>{g.code}</button>)}</div>
      {who ? <div className="legend" style={{ justifyContent: 'flex-start' }}><span style={{ color: 'var(--ok)' }}>● Good fit for {who.first}</span><span style={{ color: 'var(--ink-3)' }}>● Neutral</span><span style={{ color: 'var(--err)' }}>● Off-hand or hard to get to</span></div> : <ComboLegend noRings />}
    </div>
    <div className="two" style={{ marginTop: 16 }}>{detail}<div className="card"><div className="eyebrow">How we create open nets</div><ul className="rules" style={{ marginTop: 8 }}>
      <li><b>Hold their middle.</b> A quick (1, 3, Back 1, Slide) makes their middle blocker jump with it, so the pins and the seam behind it face one blocker or none.</li>
      <li><b>Stretch the block.</b> Fast sets to both antennas (Go, Red) arrive before their middle can close.</li>
      <li><b>Overload one blocker.</b> Two hitters near one blocker (Gap-Go, Back 1 + Red, a quick with a pipe behind it) force her to guess.</li>
      <li><b>Add a fourth attacker.</b> A back-row Pipe or Bic gives four hitters against three blockers.</li>
      <li><b>Keep it reachable.</b> The best combo is one each hitter can get to from her serve-receive spot. Passers shouldn’t also run quicks.</li>
      <li><b>Mind handedness.</b> Lefties are on-hand behind the setter (Back 1, Slide, Red, D); sets in front of the setter cross their body.</li></ul></div></div>
    <details className="card" style={{ marginTop: 16 }}><summary style={{ cursor: 'pointer', fontFamily: 'var(--display)', fontWeight: 700, fontSize: 16 }}>Edit set definitions</summary><CallsTable /></details>
  </>;
}

function CallsTable() {
  const { s, up } = useStore();
  const team = teamOf(s)!, gl = team.glossary;
  const used = new Set(lineupsOf(s).flatMap(L => L.rotations.flatMap(r => Object.values((r && r.calls) || {}))));
  const unconf = gl.filter(g => !g.confirmed).length;
  const setG = (i: number, fn: (g: SetCall, tm: Team) => void) => up(d => { const tm = teamOf(d) as Team, g = tm.glossary[i]; if (!g) return; fn(g, tm); saveTeam(d); });
  return (
    <div style={{ marginTop: 12 }}>{unconf > 0 && <span className="unc">{unconf} of your team’s calls are still my best guess. Fix the lane and tempo, then tick Confirmed.</span>}
      <div className="tscroll" style={{ marginTop: 10 }}><table className="gl"><thead><tr><th>Call</th><th>Row</th><th>Lane (left → right)</th><th>Tempo</th><th>Positions</th><th>What it is</th><th title="Lane moves when you move the setter target">Moves with setter</th><th>Confirmed</th><th /></tr></thead><tbody>
        {gl.map((g, i) => (
          <tr key={g.code + ':' + i} data-gi={i}><td><b style={{ fontFamily: 'var(--display)', fontSize: 18 }}>{g.code}</b></td>
            <td><select data-gf="row" value={g.row} onChange={e => { const v = e.target.value as SetCall['row']; setG(i, g => { g.row = v; }); }}><option value="F">Front</option><option value="B">Back</option></select></td>
            <td><NInput type="range" min="0" max="1" step="0.02" value={g.x} data-gf="x" aria-label={`Lane for ${g.code}`} onCommit={v => setG(i, (g, tm) => { g.x = +v; if (g.rel) g.off = +(g.x - SXT(tm)).toFixed(3); })} /></td>
            <td><select data-gf="tempo" value={g.tempo} onChange={e => { const v = +e.target.value as SetCall['tempo']; setG(i, g => { g.tempo = v; }); }}><option value="1">Quick</option><option value="2">Medium</option><option value="3">High</option></select></td>
            <td><div className="roles">{(['OH', 'M', 'OPP'] as const).map(r => <button key={r} className="rchip" aria-pressed={(g.roles || []).includes(r)} data-grole={r} onClick={() => setG(i, g => { g.roles = (g.roles || []).includes(r) ? g.roles!.filter(x => x !== r) : (g.roles || []).concat(r); })}>{r}</button>)}</div></td>
            <td><NInput type="text" data-gf="desc" value={g.desc || ""} onCommit={v => setG(i, g => { g.desc = v; })} /></td>
            <td><input type="checkbox" data-gf="rel" checked={!!g.rel} aria-label={`${g.code} moves with the setter`} onChange={e => { const v = e.target.checked; setG(i, (g, tm) => { g.rel = v; if (v) g.off = +(g.x - SXT(tm)).toFixed(3); else delete g.off; }); }} /></td>
            <td><input type="checkbox" data-gf="confirmed" checked={!!g.confirmed} aria-label="Confirmed" onChange={e => { const v = e.target.checked; setG(i, g => { g.confirmed = v; }); }} /></td>
            <td>{used.has(g.code) ? <span className="small">In use</span> : <button className="btn ghost danger" data-act="del-call" onClick={() => up(d => { (teamOf(d) as Team).glossary.splice(i, 1); saveTeam(d); })}>Remove</button>}</td></tr>
        ))}
      </tbody></table></div>
      <div className="btnrow" style={{ marginTop: 12, alignItems: 'center' }}><input type="text" id="newCall" placeholder="New call, e.g. Pipe" style={{ maxWidth: 200 }} />
        <button className="btn primary" data-act="add-call" onClick={() => {
          const el = document.getElementById('newCall') as HTMLInputElement, code = (el.value || '').trim(); if (!code) return;
          up(d => {
            const tm = teamOf(d) as Team;
            if (tm.glossary.some(g => g.code === code)) { toast(d, `“${code}” already exists`); return; }
            tm.glossary.push({ code, row: 'F', x: 0.5, tempo: 2, roles: [], desc: '', confirmed: true }); saveTeam(d);
          });
          el.value = '';
        }}>Add call</button>
        <span style={{ marginLeft: 'auto' }} className="lbl2">Subs allowed per set <NInput type="number" min="6" max="18" id="subLimit" value={team.subLimit || 15} style={{ width: 80 }} onCommit={v => up(d => { (teamOf(d) as Team).subLimit = Math.max(1, +v || 15); persist(d); })} /></span></div></div>
  );
}

export function SetLibraryView() { return <><SetterTarget /><Library /></>; }
