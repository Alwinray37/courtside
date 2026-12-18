/* Animated set combo: their block, our hitters' routes, the ball. The SVG is rendered by React once per model;
   each frame moves its elements directly (see lib/anim.ts drawFrame). */
import { useEffect, useReducer } from 'react';
import { ENG } from '../../engine';
import { tempoColor } from '../lib/constants';
import { helpers, SXT } from '../lib/helpers';
import { AX, AY, T_PASS, T_SET, featureHitter, startAnim, stopAnim, type Anim, type Model } from '../lib/anim';

const disp = { fontFamily: 'var(--display)', fontWeight: 700 } as const;

function AnimSVG({ m, A }: { m: Model; A: Anim }) {
  const K = A.k, h = helpers(m.team, m.L), mc = ENG.court(m.L, m.r);
  return (
    <svg className="combosvg" id={`${K}-svg`} viewBox="0 0 320 300" role="img" aria-label={`Animated set combo for rotation ${m.r}`}>
      <defs><marker id={`${K}-cov`} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0,0L10,5L0,10z" fill="var(--sun)" /></marker></defs>
      <rect x="16" y="6" width="288" height="52" rx="6" fill="var(--rule-2)" /><text x="160" y="17" textAnchor="middle" className="ctag">THEIR BLOCK</text>
      {['RS', 'MB', 'OH'].map((k, i) => (
        <g key={k} id={`${K}-b-${i}`} transform={`translate(${AX([0.18, 0.5, 0.82][i])},38)`}><rect x="-14" y="-9" width="28" height="18" rx="4" fill="var(--ink)" />
          <text textAnchor="middle" dominantBaseline="central" style={{ ...disp, fontSize: 10, fill: 'var(--bg)' }}>{k}</text></g>
      ))}
      <rect x="16" y="64" width="288" height="6" rx="1.5" fill="var(--net)" /><rect x="21" y="56" width="2" height="16" fill="var(--ten)" /><rect x="297" y="56" width="2" height="16" fill="var(--ten)" />
      <rect x="22" y="72" width="276" height="204" fill="var(--court)" stroke="var(--court-line)" strokeWidth="1.4" /><line x1="22" x2="298" y1={AY(1 / 3)} y2={AY(1 / 3)} stroke="var(--ten)" strokeWidth="2" />
      <circle cx={AX(SXT(m.team))} cy={AY(0.07)} r="7" fill="none" stroke="var(--set)" strokeDasharray="2 2" />
      {/* start spots (always visible) and route trails (revealed as each player runs) */}
      {m.players.map(p => {
        if (p.kind === 'still' && !p.passer) return null;
        const s0 = p.cov || p.p0;
        const d = p.kind === 'hitter' ? `M${AX(s0[0])},${AY(s0[1])} L${AX(p.p1![0])},${AY(p.p1![1])} L${AX(p.p2![0])},${AY(p.p2![1])}` : '';
        return (
          <g key={'s' + p.id}>
            <circle cx={AX(p.p0[0])} cy={AY(p.p0[1])} r="11" fill="none" stroke={p.passer || p.id === m.showGo ? 'var(--sun)' : 'var(--ink-3)'} strokeWidth={p.passer ? 2 : 1.2} strokeDasharray={p.id === m.showGo ? '6 3' : '2 2.5'} />
            {p.id === m.showGo && <text x={AX(p.p0[0])} y={AY(p.p0[1]) - 16} textAnchor="middle" style={{ ...disp, fontSize: 9, fill: 'var(--ink-2)' }}>SHOW &amp; GO</text>}
            {p.cov && <path d={`M${(p.covPath || [p.p0, p.cov]).map(q => `${AX(q[0]).toFixed(1)},${AY(q[1]).toFixed(1)}`).join(' L')}`} stroke="var(--sun)" strokeWidth="2" strokeDasharray="3 3" fill="none" markerEnd={`url(#${K}-cov)`} />}
            {p.kind === 'hitter' && <>
              <path className={`an-ghost${A.changed === p.id ? ' chg' : ''}`} d={d} stroke={tempoColor(p.g!.tempo)} />
              <path id={`${K}-tr-${p.id}`} className="an-trail" d={d} stroke={tempoColor(p.g!.tempo)} data-back={p.g!.row === 'B' ? '1' : undefined} />
            </>}
          </g>
        );
      })}
      {(m.covLanes || []).map(l => <polyline key={'cl' + l.id} id={`${K}-cl-${l.id}`} points="" fill="none" stroke={l.lib ? 'var(--lib)' : 'var(--ink-2)'} strokeWidth="1.6" strokeDasharray="3 3" opacity=".8" />)}
      {/* contact labels (fade in at contact) */}
      {m.hitters.map(p => {
        const x = AX(p.p2![0]), y = AY(p.p2![1]), lab = p.read && p.read.label;
        const col = lab === 'Open look' ? 'var(--ok)' : lab === '1-on-1' ? 'var(--warn)' : 'var(--err)';
        const ty = p.g!.row === 'B' ? y + 17 : y + 16;
        return (
          <g key={'lab' + p.id} id={`${K}-l-${p.id}`} opacity="0"><circle cx={x} cy={y} r="16" fill="none" stroke={col} strokeWidth="3" />
            <rect x={x - 21} y={ty} width="42" height="14" rx="3" fill="var(--card)" stroke={tempoColor(p.g!.tempo)} />
            <text x={x} y={ty + 7} textAnchor="middle" dominantBaseline="central" style={{ ...disp, fontSize: 10, fill: 'var(--ink)' }}>{p.g!.code}</text></g>
        );
      })}
      {m.players.map(p => {
        const cls = (p.kind === 'setter' ? 'setter' : mc.libero && mc.libero.id === p.id ? 'libero' : h.roleCls(null, p.id)) + (p.kind === 'still' ? ' still' : '');
        return <g key={'t' + p.id} id={`${K}-p-${p.id}`} className={`an-tok ${cls}`}><circle r="12" /><text>{h.lbl(p.id)}</text></g>;
      })}
      <g id={`${K}-ball`}><ellipse id={`${K}-shadow`} rx="5" ry="2.2" fill="var(--ink)" opacity=".25" /><circle id={`${K}-bc`} r="5.2" fill="#FFFFFF" stroke="var(--sun)" strokeWidth="2.2" /></g>
    </svg>
  );
}

function Timeline({ m, A, redraw }: { m: Model; A: Anim; redraw: () => void }) {
  const K = A.k, nm = helpers(m.team, m.L).nm;
  let lastX = -1, alt = false;
  const mk = (t: number, label: string, col: string, key: string) => {
    const x = (t / m.T) * 100; alt = x - lastX < 9 ? !alt : false; lastX = x;
    return <span key={key} className="tl-mk" style={{ left: `${x}%` }}><i style={{ background: col }} /><b style={{ top: alt ? 46 : 32 }}>{label}</b></span>;
  };
  const f = featureHitter(m, A);
  const restart = (o: Partial<Anim>) => { Object.assign(A, o); redraw(); };
  return (
    <div className="tl">
      <div className="tl-bar"><i id={`${K}-prog`} className="tl-prog" />{mk(T_PASS, 'Pass', 'var(--ink-3)', 'p')}{mk(T_SET, 'Set', 'var(--sun)', 's')}
        {[...new Set(m.hitters.map(h => h.tHit!))].map(tt => { const hs = m.hitters.filter(h => h.tHit === tt); return mk(tt, hs.map(h => h.id).join(' · '), tempoColor(hs[0].g!.tempo), 'h' + tt); })}</div>
      <div className="tl-ctl">
        <button className="btn primary" id={`${K}-play`} onClick={() => { A.playing = !A.playing; if (A.playing && A.model && A.t >= A.model.T + (A.model.T0 || 0) - 0.7) A.t = 0; startAnim(A); }}>{A.playing ? 'Pause' : 'Play'}</button>
        <button className="btn ghost" onClick={() => restart({ t: 0, playing: true })}>Replay</button>
        <span className="small">Ball to:</span>
        <button className="rchip" aria-pressed={A.cycle} onClick={() => restart({ cycle: true, featId: null, t: 0, playing: true })}>Each in turn</button>
        {m.hitters.map((hh, i) => <button key={hh.id} className="rchip" aria-pressed={!A.cycle && f === hh} onClick={() => restart({ cycle: false, featId: null, feature: i, t: 0, playing: true })}>{nm(hh.id)}</button>)}
        <button className="rchip" aria-pressed={A.speed === 0.5} onClick={() => restart({ speed: A.speed === 0.5 ? 1 : 0.5 })}>Slow-mo</button>
      </div>
      <p className="small" id={`${K}-phase`} style={{ margin: '6px 0 0', minHeight: 18 }} />
    </div>
  );
}

/** One animated combo with its timeline controls. Remounts its SVG when the model changes, so cached path lengths stay right. */
export function AnimCourt({ m, A }: { m: Model; A: Anim }) {
  const [n, redraw] = useReducer((x: number) => x + 1, 0);
  A.model = m;
  const sig = JSON.stringify([m.r, m.L.id, m.players.map(p => [p.id, p.kind, p.p0, p.g && p.g.code]), m.team.coverMode, m.read.quickId]);
  useEffect(() => { startAnim(A); }, [A, n, sig]);
  useEffect(() => () => stopAnim(A), [A]);
  return (<>
    <AnimSVG key={sig} m={m} A={A} />
    <Timeline m={m} A={A} redraw={redraw} />
  </>);
}

export function ComboLegend({ noRings }: { noRings?: boolean }) {
  const ln = (col: string, dash?: string) => <svg viewBox="0 0 26 8"><line x1="1" y1="4" x2="25" y2="4" stroke={col} strokeWidth="2.4" strokeDasharray={dash} /></svg>;
  const ring = (col: string) => <svg viewBox="0 0 12 12" style={{ width: 12, height: 12 }}><circle cx="6" cy="6" r="4.5" fill="none" stroke={col} strokeWidth="2.5" /></svg>;
  return (
    <div className="legend" style={{ justifyContent: 'flex-start' }}>
      <span>{ln('var(--set)')}Quick</span><span>{ln('var(--front)')}Fast</span><span>{ln('var(--ink-3)')}High</span><span>{ln('var(--ink-3)', '6 4')}Back row</span>
      {!noRings && <><span>{ring('var(--ok)')}Open look</span><span>{ring('var(--warn)')}1-on-1</span><span>{ring('var(--err)')}Double block</span></>}
    </div>
  );
}
