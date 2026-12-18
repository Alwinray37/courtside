/* The court: zones, net, 10-ft line, routes or attack lines, and player tokens.
   Dragging moves tokens (and Board line handles) directly in the DOM for smoothness, then commits once on release. */
import { useId, useLayoutEffect, useRef, type PointerEvent as RPE } from 'react';
import { ENG, type Issue } from '../../engine';
import type { AttackLine, Lineup, Pt, Rotation } from '../../domain/types';
import { clone, isF, spotted, type H } from '../lib/helpers';
import { derivedLines, linesOf } from '../lib/lineupOps';

export const X0 = 24, Y0 = 22, CW = 252, CH = 180;
export const X = (x: number) => X0 + x * CW, Y = (y: number) => Y0 + y * CH;

function lineGeo(from: Pt, ln: AttackLine) {
  const mid = [(from[0] + ln.to[0]) / 2, (from[1] + ln.to[1]) / 2], ctl = [mid[0] + ln.off[0], mid[1] + ln.off[1]];
  const F = [X(from[0]), Y(from[1])], C = [X(ctl[0]), Y(ctl[1])], T = [X(ln.to[0]), Y(ln.to[1])];
  let dx = C[0] - F[0], dy = C[1] - F[1], d = Math.hypot(dx, dy);
  if (d < 1) { dx = T[0] - F[0]; dy = T[1] - F[1]; d = Math.hypot(dx, dy) || 1; }
  const S0 = [F[0] + dx / d * 15, F[1] + dy / d * 15];
  const M = [.25 * F[0] + .5 * C[0] + .25 * T[0], .25 * F[1] + .5 * C[1] + .25 * T[1]];
  return { d: `M${S0[0].toFixed(1)},${S0[1].toFixed(1)} Q${C[0].toFixed(1)},${C[1].toFixed(1)} ${T[0].toFixed(1)},${T[1].toFixed(1)}`, T, M, short: Math.hypot(T[0] - S0[0], T[1] - S0[1]) < 6 };
}
export const svgXY = (svg: SVGSVGElement, e: { clientX: number; clientY: number }): Pt => {
  const pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
  const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
  return [(p.x - X0) / CW, (p.y - Y0) / CH];
};
export const reducedMotion = () => !!(typeof window.matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);

/** What a drag changed: the player's new spot, and the rotation's lines when a line handle moved. */
export interface DragResult { id: string; spot?: Pt; lines?: Record<string, AttackLine>; tap?: boolean }

interface Props {
  L: Lineup; r: number; h: H;
  issues?: Issue[];
  ghosts?: Record<string, [Pt, Pt]> | null;
  /** auto-fix run to animate once (tokens slide from where they stood) */
  fixKey?: string | null;
  big?: boolean; drag?: boolean; board?: boolean;
  onDrag?: (d: DragResult) => void;
}
const animatedFixes = new Set<string>();

export function Court({ L, r, h, issues, ghosts, fixKey, big, drag, board, onDrag }: Props) {
  const team = h.team;
  const id = 'c' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const svgRef = useRef<SVGSVGElement>(null);
  const rot = spotted(L, r), c = ENG.court(L, r);
  const iss = issues || ENG.callCheck(L, r, team, rot);
  const bad = new Set<string>(), tight = new Set<string>();
  iss.filter(i => i.kind === 'overlap').forEach(i => i.ids.forEach(x => (i.level === 'error' ? bad : tight).add(x)));
  const zoneNums: [number, number, number][] = [[4, 1 / 6, 1 / 6], [3, .5, 1 / 6], [2, 5 / 6, 1 / 6], [5, 1 / 6, 2 / 3], [6, .5, 2 / 3], [1, 5 / 6, 2 / 3]];
  const useLines = !!board || !!rot.lines, LN = useLines ? linesOf(L, r, team, rot) : null;
  const gh = ghosts || {};
  const ordered = Object.entries(c.zones).sort((a, b) => (isF(+a[0]) ? 1 : 0) - (isF(+b[0]) ? 1 : 0));

  // auto-fix: slide the moved tokens from where they stood
  useLayoutEffect(() => {
    if (!fixKey || !ghosts || animatedFixes.has(fixKey + ':' + r)) return;
    animatedFixes.add(fixKey + ':' + r);
    if (reducedMotion() || !svgRef.current) return;
    Object.entries(ghosts).forEach(([pid, [from, to]]) => {
      svgRef.current!.querySelectorAll(`.tok[data-id="${CSS.escape(pid)}"]`).forEach(g => {
        try { g.animate([{ transform: `translate(${X(from[0])}px, ${Y(from[1])}px)` }, { transform: `translate(${X(to[0])}px, ${Y(to[1])}px)` }], { duration: 900, delay: 200, easing: 'cubic-bezier(.3,.7,.2,1)', fill: 'backwards' }); } catch { /* old browsers: no animation */ }
      });
    });
  }, [fixKey, ghosts, r]);

  /* ---------- drag tokens (and Board line handles) ---------- */
  const onPointerDown = (e: RPE<SVGSVGElement>) => {
    const target = e.target as Element;
    const hEl = board ? target.closest('.lhg') as SVGGElement | null : null, gEl = hEl ? null : drag ? target.closest('.tok') as SVGGElement | null : null;
    if (!hEl && !gEl) return;
    const svg = svgRef.current!, el = (hEl || gEl)!;
    const work: Rotation = clone(rot);
    if (hEl && !work.lines) work.lines = derivedLines(L, r, team, work);
    const d = { el, id: el.dataset.id!, hd: hEl ? hEl.dataset.lh! : null, moved: false, x0: e.clientX, y0: e.clientY };
    el.classList.add('dragging'); if (svg.setPointerCapture) svg.setPointerCapture(e.pointerId); e.preventDefault();

    const liveLegal = () => {                 // re-ring tokens while dragging so an illegal spot shows right away
      const ov = ENG.overlap(c, work.spots, x => x), b = new Set<string>(), t = new Set<string>();
      ov.forEach(o => [o.a, o.b].forEach(x => (o.tight ? t : b).add(x)));
      svg.querySelectorAll<SVGGElement>('.tok').forEach(g => { const i = g.dataset.id!; g.classList.toggle('bad', b.has(i)); g.classList.toggle('tight', !b.has(i) && t.has(i)); g.classList.remove('moved'); });
    };
    const redrawLine = (pid: string) => {
      const ln = work.lines && work.lines[pid], sp = work.spots[pid]; if (!ln || !sp) return;
      const g = lineGeo(sp, ln), path = svg.querySelector(`[data-line="${CSS.escape(pid)}"]`);
      if (path) path.setAttribute('d', g.d);
      const to = svg.querySelector(`.lhg[data-lh="to"][data-id="${CSS.escape(pid)}"]`), mid = svg.querySelector(`.lhg[data-lh="c"][data-id="${CSS.escape(pid)}"]`);
      if (to) to.setAttribute('transform', `translate(${g.T[0].toFixed(1)},${g.T[1].toFixed(1)})`);
      if (mid) mid.setAttribute('transform', `translate(${g.M[0].toFixed(1)},${g.M[1].toFixed(1)})`);
    };
    const move = (ev: PointerEvent) => {
      if (!d.moved && Math.hypot(ev.clientX - d.x0, ev.clientY - d.y0) < 5) return;       // small wobble is still a tap
      d.moved = true;
      const [px, py] = svgXY(svg, ev);
      if (d.hd) {
        const ln = work.lines![d.id], sp = work.spots[d.id]; if (!ln || !sp) return;
        const x = Math.min(1.04, Math.max(-0.04, px)), y = Math.min(0.99, Math.max(0.01, py));
        if (d.hd === 'to') ln.to = [+x.toFixed(3), +y.toFixed(3)];
        else { const mid = [(sp[0] + ln.to[0]) / 2, (sp[1] + ln.to[1]) / 2]; ln.off = [+(2 * (x - mid[0])).toFixed(3), +(2 * (y - mid[1])).toFixed(3)]; }
        redrawLine(d.id); return;
      }
      const x = Math.min(.98, Math.max(.02, px)), y = Math.min(.99, Math.max(.02, py));
      work.spots[d.id] = [+x.toFixed(3), +y.toFixed(3)];
      d.el.setAttribute('transform', `translate(${X(x).toFixed(1)},${Y(y).toFixed(1)})`);
      liveLegal();
      if (board) { if (!work.lines) work.lines = linesOf(L, r, team, work); redrawLine(d.id); }
    };
    const up = () => {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up);
      d.el.classList.remove('dragging');
      if (!onDrag) return;
      if (d.moved) onDrag(d.hd ? { id: d.id, lines: work.lines } : { id: d.id, spot: work.spots[d.id] });
      else if (board && !d.hd) onDrag({ id: d.id, tap: true });
    };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  };

  return (
    <svg ref={svgRef} className={`courtsvg${drag ? ' drag' : ''}${board ? ' board-svg' : ''}`} viewBox={`0 0 300 ${Y0 + CH + 16}`} role="img"
      aria-label={`Rotation ${r} serve-receive formation`} data-r={r} onPointerDown={drag || board ? onPointerDown : undefined}>
      <defs>{['front', 'back', 'set'].map(k => (
        <marker key={k} id={id + k} viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5.5" markerHeight="5.5" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" className={'h-' + k} /></marker>
      ))}</defs>
      <rect className="c-surface" x={X0} y={Y0} width={CW} height={CH} rx="1.5" />
      {zoneNums.map(([z, x, y]) => <text key={z} className="c-zone" x={X(x)} y={Y(y)} textAnchor="middle" dominantBaseline="central">{z}</text>)}
      <line className="c-ten" x1={X0} x2={X0 + CW} y1={Y(1 / 3)} y2={Y(1 / 3)} />
      <rect className="c-net" x={X0 - 4} y={Y0 - 7} width={CW + 8} height="6" rx="1.5" />
      {Array.from({ length: 25 }, (_, k) => { const i = k + 1, x = X0 - 4 + i * (CW + 8) / 26; return <line key={i} className="c-mesh" x1={x} x2={x} y1={Y0 - 6} y2={Y0 - 2} />; })}
      <rect x={X0 - 1} y={Y0 - 15} width="2" height="14" fill="var(--ten)" /><rect x={X0 + CW - 1} y={Y0 - 15} width="2" height="14" fill="var(--ten)" />
      {c.setter && <circle className="tgt" cx={X(.67)} cy={Y(.05)} r="6" strokeDasharray="2 2" />}
      {/* routes: free lines once drawn on the Board, otherwise the set calls */}
      {LN && Object.entries(LN).map(([pid, ln]) => {
        const sp = rot.spots[pid], z = c.zoneOf[pid]; if (!sp || z === undefined || !ln) return null;
        const g = lineGeo(sp, ln), k = isF(z) ? 'front' : 'back'; if (g.short) return null;
        return <path key={'l' + pid} className={'r-' + k} data-line={pid} d={g.d} markerEnd={`url(#${id}${k})`} />;
      })}
      {!useLines && Object.values(c.zones).map(pid => {
        const rt = ENG.route(pid, rot.calls[pid], team, c, rot.spots);
        if (!rt) return null;
        const [fx, fy] = [X(rt.from[0]), Y(rt.from[1])], [tx, ty] = [X(rt.to[0]), Y(rt.to[1])];
        const c1 = [fx, fy - (fy - ty) * .55], c2 = [tx, ty + (fy - ty) * .45];
        let dx = c1[0] - fx, dy = c1[1] - fy; let d = Math.hypot(dx, dy) || 1;
        if (d < 1) { dx = tx - fx; dy = ty - fy; d = Math.hypot(dx, dy) || 1; }
        const sx = fx + dx / d * 15, sy = fy + dy / d * 15;
        if (Math.hypot(tx - sx, ty - sy) < 6) return null;
        return <path key={'r' + pid} className={'r-' + rt.kind} d={`M${sx.toFixed(1)},${sy.toFixed(1)} C${c1[0].toFixed(1)},${c1[1].toFixed(1)} ${c2[0].toFixed(1)},${c2[1].toFixed(1)} ${tx.toFixed(1)},${ty.toFixed(1)}`} markerEnd={`url(#${id}${rt.kind})`} />;
      })}
      {/* where players stood before a fix */}
      {Object.entries(gh).map(([pid, [from, to]]) => (
        <g key={'g' + pid}>
          <line x1={X(from[0]).toFixed(1)} y1={Y(from[1]).toFixed(1)} x2={X(to[0]).toFixed(1)} y2={Y(to[1]).toFixed(1)} stroke="var(--ok)" strokeWidth="1.6" strokeDasharray="3 3" />
          <circle cx={X(from[0]).toFixed(1)} cy={Y(from[1]).toFixed(1)} r="12" fill="none" stroke="var(--ink-3)" strokeWidth="1.4" strokeDasharray="3 3" opacity=".8" />
          <text x={X(from[0]).toFixed(1)} y={Y(from[1]).toFixed(1)} textAnchor="middle" dominantBaseline="central" style={{ fontFamily: 'var(--display)', fontWeight: 700, fontSize: 10, fill: 'var(--ink-3)' }}>{pid}</text>
        </g>
      ))}
      {/* tokens (back row first so front row draws on top) */}
      {ordered.map(([z, pid]) => {
        const sp = rot.spots[pid]; if (!sp) return null;
        const lib = c.libero && c.libero.id === pid;
        const cls = ['tok', pid === c.setter ? 'setter' : '', lib ? 'libero' : '', pid === c.setter || lib ? '' : h.roleCls(L, pid), bad.has(pid) ? 'bad' : tight.has(pid) ? 'tight' : gh[pid] ? 'moved' : ''].join(' ');
        const txt = h.tokTxt(pid);
        return (
          <g key={pid} className={cls} data-id={pid} transform={`translate(${X(sp[0]).toFixed(1)},${Y(sp[1]).toFixed(1)})`}>
            <title>{`${h.full(pid)} · zone ${z}`}</title><circle className="ring" r="17" /><circle className="base" r="13.5" />
            <text style={txt.length > 2 ? { fontSize: 11 } : undefined}>{txt}</text>
            {big && <text className="zonetxt" y="24">Z{z}</text>}
          </g>
        );
      })}
      {/* handles: the end of the line, and a bend point in the middle */}
      {board && drag && LN && Object.entries(LN).map(([pid, ln]) => {
        const sp = rot.spots[pid]; if (!sp || c.zoneOf[pid] === undefined || !ln) return null;
        const g = lineGeo(sp, ln);
        return [
          <g key={'to' + pid} className="lhg" data-lh="to" data-id={pid} transform={`translate(${g.T[0].toFixed(1)},${g.T[1].toFixed(1)})`}><circle r="13" fill="transparent" /><circle className="lh" r="5.5" /></g>,
          <g key={'c' + pid} className="lhg" data-lh="c" data-id={pid} transform={`translate(${g.M[0].toFixed(1)},${g.M[1].toFixed(1)})`}><circle r="12" fill="transparent" /><circle className="lh lh-mid" r="3.6" /></g>
        ];
      })}
    </svg>
  );
}

export function Legend() {
  const sw: [string, string][] = [['--sun', 'Setter'], ['--r-opp', 'Opposite'], ['--r-out', 'Outside'], ['--r-mid', 'Middle'], ['--lib', 'Libero']];
  return (<>
    <span><svg viewBox="0 0 26 8"><line x1="1" y1="4" x2="25" y2="4" className="r-front" /></svg>Front-row attack</span>
    <span><svg viewBox="0 0 26 8"><line x1="1" y1="4" x2="25" y2="4" className="r-back" /></svg>Back-row attack</span>
    <span><svg viewBox="0 0 26 8"><line x1="1" y1="4" x2="25" y2="4" className="r-set" /></svg>Setter release</span>
    <span><svg viewBox="0 0 26 8"><line x1="1" y1="4" x2="25" y2="4" className="c-ten" /></svg>10-ft line</span>
    {sw.map(([v, t]) => <span key={v}><svg viewBox="0 0 12 12" style={{ width: 12, height: 12 }}><circle cx="6" cy="6" r="5.5" fill={`var(${v})`} /></svg>{t}</span>)}
  </>);
}

/** Front row under the court, one column per zone (4, 3, 2), lined up with the court above; back-row calls below. */
export function FrontRowList({ L, r, calls, issues, h }: { L: Lineup; r: number; calls: Record<string, string>; issues: Issue[]; h: H }) {
  const c = ENG.court(L, r);
  const badIds = new Set(issues.filter(i => ['backrow', 'notOnCourt', 'libero'].includes(i.kind)).flatMap(i => i.ids));
  const back = Object.entries(calls).filter(([id, code]) => code && c.zoneOf[id] !== undefined && !isF(c.zoneOf[id]));
  return (<>
    <ul className="front3">{[4, 3, 2].map(z => {
      const id = c.zones[z], code = calls[id];
      return <li key={z} className={badIds.has(id) ? 'bad' : ''}><span className="who">{h.nm(id)}</span>{id === c.setter ? <span className="sets">sets</span> : code ? <span className="what">{code}</span> : <span className="none">–</span>}</li>;
    })}</ul>
    {back.length > 0 && <p className="small back3">Back row: {back.map(([id, code], i) => <span key={id}>{i > 0 && ' · '}{h.nm(id)} <b>{code}</b></span>)}</p>}
  </>);
}
