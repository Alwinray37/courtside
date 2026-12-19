/* Board: one rotation at a time. Serve receive (drag players, draw attack lines), Rotation base, Defense.
   Also the lineup's rule-problem summary (Fix all) and the way into the rotation editor. */
import { useEffect, useLayoutEffect, useRef } from 'react';
import { ENG } from '../engine';
import type { Lineup, Pt } from '../domain/types';
import { curOf, saveLineup, teamOf, toast, useStore, type D } from '../store';
import { clone, ensureSpots, helpers, rotOf, spotted } from '../lib/helpers';
import { BASE_XY, defaultSpots, defenseSpots, libModeOf, toggleLine, withLibMode } from '../lib/lineupOps';
import { Court, Legend, X, Y, reducedMotion, svgXY, type DragResult } from '../components/Court';
import { FixPanel, fixAll, fixOne, ghostsFor, openEditor } from './Editor';

const BD_HIST_MAX = 100;
let animSeq = 0;
const bdMode = (d: { def?: boolean; base?: boolean }) => d.def ? 'def' : d.base ? 'base' : 'sr';
const animate = (d: D, mode: string) => { d.ui.bd.anim = { mode, seq: ++animSeq }; };
function bdPush(d: D, L: Lineup, r: number) {
  const key = L.id + ':' + r, rot = rotOf(L, r);
  const h = d.ui.bdHist[key] || (d.ui.bdHist[key] = []);
  h.push({ spots: clone(rot.spots || {}), lines: rot.lines ? clone(rot.lines) : null });
  if (h.length > BD_HIST_MAX) h.shift();
}

/** Undo the last Board change (Undo button and Ctrl/Cmd+Z). */
export function boardUndo(up: (fn: (d: D) => void) => void) {
  up(d => {
    const L = curOf(d), bd = d.ui.bd; if (!L || d.ui.view !== 'board' || !bd || bd.base) return;
    if (bd.def) { const h = bd.defHist || []; if (!h.length) return; bd.defOv = h.pop(); }
    else {
      const h = d.ui.bdHist[L.id + ':' + bd.r]; if (!h || !h.length) return;
      const snap = h.pop()!, rot = rotOf(L, bd.r);
      rot.spots = snap.spots; if (snap.lines) rot.lines = snap.lines; else delete rot.lines;
      saveLineup(d, L);
    }
    bd.srConfirm = null; animate(d, 'rot');
  });
}

export function BoardView() {
  const { s, up } = useStore();
  const L0 = curOf(s), team = teamOf(s)!;
  const boxRef = useRef<HTMLDivElement>(null);
  const lastPos = useRef<Record<string, string>>({});
  const seenSeq = useRef(0);
  const bd = s.ui.bd;
  const saved = L0 ? libModeOf(L0, team) : 'none';
  const libSel = L0 && bd.libFor === L0.id && bd.lib ? bd.lib : saved;
  const preview = libSel !== saved;
  const L = L0 && preview ? withLibMode(L0, libSel, team) : L0;
  const r = bd.r;

  /* slide the tokens between rotations, and between their serve-receive spots, rotation base and defense.
     Runs after every render, but only starts work when the board's mode, rotation or positions request it;
     otherwise it just remembers where every token is (the start point of the next slide). */
  const running = useRef<{ raf: number; t: number; finish: () => void } | null>(null);
  const sigRef = useRef('');
  useLayoutEffect(() => {
    const box = boxRef.current, svg = box && box.querySelector('svg');
    if (!svg || !L) return;
    const toks = [...svg.querySelectorAll<SVGGElement>('.tok[data-id]')];
    const srT = (g: SVGGElement) => { const m = /translate\(([-\d.]+),\s*([-\d.]+)\)/.exec(g.getAttribute('transform') || ''); return m ? `translate(${m[1]}px, ${m[2]}px)` : ''; };
    const record = () => { const o: Record<string, string> = {}; toks.forEach(g => { o[g.dataset.id!] = g.style.transform || srT(g); }); lastPos.current = o; };
    const sig = [bd.anim ? bd.anim.seq : 0, !!bd.base, !!bd.def, r, libSel, L0 && L0.id, JSON.stringify(bd.defOv || {})].join('|');
    if (sig === sigRef.current) { if (!running.current) record(); return; }
    sigRef.current = sig;
    if (running.current) { cancelAnimationFrame(running.current.raf); clearTimeout(running.current.t); running.current.finish(); running.current = null; }
    const pending = bd.anim && bd.anim.seq !== seenSeq.current ? bd.anim : null;
    if (pending) seenSeq.current = pending.seq;
    const mode = pending ? pending.mode : null, prev = lastPos.current;
    if (!bd.base && !bd.def && !mode) { toks.forEach(g => { g.style.transform = ''; g.style.transition = ''; g.style.opacity = ''; }); record(); return; }
    const c = ENG.court(L, r), Dsp = bd.def || mode === 'from:def' ? defenseSpots(L, r, team) : {};
    const px = (p: Pt | undefined) => p ? `translate(${X(p[0]).toFixed(1)}px, ${Y(p[1]).toFixed(1)}px)` : '';
    const baseT = (g: SVGGElement) => px(BASE_XY[c.zoneOf[g.dataset.id!]]);
    const defT = (g: SVGGElement) => { const id = g.dataset.id!; return px((bd.def && bd.defOv && bd.defOv[id]) || Dsp[id]); };
    const posT = (m: string, g: SVGGElement) => m === 'base' ? baseT(g) : m === 'def' ? defT(g) : srT(g);
    const cur = bdMode(bd), endT = (g: SVGGElement) => posT(cur, g);
    const fromT = (g: SVGGElement) => mode && mode.startsWith('from:') ? posT(mode.slice(5), g) : mode === 'rot' ? prev[g.dataset.id!] || null : endT(g);
    toks.forEach(g => { g.style.transition = 'none'; const f = fromT(g); if (f === null) { g.style.opacity = '0'; g.style.transform = endT(g); } else g.style.transform = f; });
    const finish = () => { box!.classList.remove('moving'); toks.forEach(g => { if (!g.isConnected) return; g.style.transition = ''; g.style.opacity = ''; if (cur === 'sr') g.style.transform = ''; }); };
    if (!mode || reducedMotion()) { toks.forEach(g => { g.style.transform = endT(g); }); finish(); record(); return; }
    box!.classList.add('moving');
    svg.getBoundingClientRect();
    const raf = requestAnimationFrame(() => toks.forEach(g => { g.style.transition = 'transform .7s cubic-bezier(.4,0,.2,1), opacity .5s'; g.style.opacity = '1'; g.style.transform = endT(g); }));
    const t = window.setTimeout(() => { running.current = null; finish(); record(); }, 760);
    running.current = { raf, t, finish };
  });
  useEffect(() => () => { if (running.current) { cancelAnimationFrame(running.current.raf); clearTimeout(running.current.t); } }, []);

  /* Defense: drag a token to a temporary spot (kept in ui.bd.defOv, never saved) */
  useEffect(() => {
    const box = boxRef.current; if (!box || !bd.def) return;
    const down = (e: PointerEvent) => {
      if (box.classList.contains('moving')) return;
      const g = (e.target as Element).closest<SVGGElement>('.tok'); if (!g) return;
      const svg = g.ownerSVGElement!, id = g.dataset.id!, x0 = e.clientX, y0 = e.clientY;
      let moved = false, at: Pt | null = null;
      g.classList.add('dragging'); if (svg.setPointerCapture) svg.setPointerCapture(e.pointerId); e.preventDefault();
      const move = (ev: PointerEvent) => {
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
        moved = true;
        const [px, py] = svgXY(svg, ev); at = [Math.min(.98, Math.max(.02, px)), Math.min(.99, Math.max(.02, py))];
        g.style.transition = 'none'; g.style.transform = `translate(${X(at[0]).toFixed(1)}px, ${Y(at[1]).toFixed(1)}px)`;
      };
      const upFn = () => {
        document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', upFn);
        g.classList.remove('dragging');
        if (moved && at) { const p = at; up(d => { const b = d.ui.bd; (b.defHist = b.defHist || []).push(clone(b.defOv || {})); b.defOv = { ...(b.defOv || {}), [id]: p }; }); }
      };
      document.addEventListener('pointermove', move); document.addEventListener('pointerup', upFn);
    };
    box.addEventListener('pointerdown', down);
    return () => box.removeEventListener('pointerdown', down);
  }, [bd.def, up]);

  if (!L || !L0) return <div className="empty"><b>No lineups yet</b>Add your first lineup with “New lineup”.</div>;
  const h = helpers(team, L);
  const rot = spotted(L, r), c = ENG.court(L, r);
  const iss = ENG.callCheck(L, r, team, rot).filter(i => i.kind === 'overlap' || i.kind === 'notOnCourt' || i.kind === 'libero' || i.level === 'error');
  const sz = c.setter ? c.zoneOf[c.setter] : null;
  const lib = c.libero ? ` · ${h.nm(c.libero.id)} in for ${h.nm(c.libero.replaces)}` : '';
  const st = iss.some(i => i.level === 'error') ? 'err' : iss.length ? 'warn' : '';
  const histN = (s.ui.bdHist[L.id + ':' + r] || []).length;
  // every rotation's rule problems (what the old Rotations tab summed up), so they can be fixed from here
  const all = [1, 2, 3, 4, 5, 6].map(k => ({ k, iss: ENG.callCheck(L0, k, team, spotted(L0, k)) }));
  const errs = all.reduce((n, x) => n + x.iss.filter(i => i.level === 'error').length, 0), warns = all.reduce((n, x) => n + x.iss.filter(i => i.level === 'warn').length, 0);
  const fix = ghostsFor(s.ui.fixLog, L0.id, r);

  const go = (k: number) => up(d => {
    const b = d.ui.bd, same = b.r === k;
    d.ui.bd = { ...b, r: k, srConfirm: null, defOv: same ? b.defOv : {}, defHist: same ? b.defHist : [] };
    if (!same) animate(d, 'rot');
  });
  const setMode = (m: string) => up(d => {
    const b = d.ui.bd, cur = bdMode(b); if (m === cur) return;
    b.base = m === 'base'; b.def = m === 'def'; b.defOv = {}; b.defHist = []; b.srConfirm = null; animate(d, 'from:' + cur);
  });
  const onDrag = (res: DragResult) => up(d => {
    const LL = curOf(d); if (!LL) return;
    const rr = ensureSpots(LL, r);
    bdPush(d, LL, r);
    if (res.tap) toggleLine(LL, r, team, res.id);
    else if (res.lines) rr.lines = res.lines;
    else if (res.spot) rr.spots[res.id] = res.spot;
    saveLineup(d, LL);
  });
  const undoBtn = (n: number) => <button className="btn ghost" data-act="bd-undo" disabled={!n} title="Undo (Ctrl/Cmd+Z)" onClick={() => boardUndo(up)}>↶ Undo</button>;

  return (
    <div className="bd">
      {(errs || warns) > 0 && <div className="summary"><button className="btn primary" data-act="autofix-all" onClick={() => up(fixAll)}>Fix all</button>
        <span className={`pill ${errs ? 'err' : 'warn'}`}>{errs ? `${errs} rule problem${errs > 1 ? 's' : ''}` : ''}{errs && warns ? ' · ' : ''}{warns ? `${warns} to check` : ''}</span>
        {all.filter(x => x.iss.some(i => i.level !== 'info')).map(({ k, iss: ki }) => { const e = ki.some(i => i.level === 'error');
          return <button key={k} className={`pill ${e ? 'err' : 'warn'}`} data-act="bd-issue" data-r={k} onClick={() => go(k)}>R{k}: {(ki.find(i => i.level === 'error') || ki.find(i => i.level === 'warn'))!.msg.split('.')[0]}</button>; })}</div>}
      <FixPanel />
      <div className="bd-head">
        <div className="rothead"><div className="num">{r}</div><div className="meta"><b>Rotation {r}{r === 1 ? ' · start' : ''}</b><span>{c.setter ? `${h.nm(c.setter)} sets from zone ${sz}` : 'No setter on court'}{lib}</span></div></div>
        <div className="bd-nav"><button className="btn" data-act="bd-go" aria-label="Previous rotation" onClick={() => go(r === 1 ? 6 : r - 1)}>‹</button>
          <div className="stepper" aria-label="Rotations">{[1, 2, 3, 4, 5, 6].map(k => <button key={k} data-act="bd-go" aria-current={k === r} onClick={() => go(k)}>{k}</button>)}</div>
          <button className="btn" data-act="bd-go" aria-label="Next rotation" onClick={() => go(r === 6 ? 1 : r + 1)}>›</button></div>
        <div className="btnrow">{all[r - 1].iss.some(i => i.level !== 'info') && <button className="btn fixbtn" data-act="autofix" onClick={() => up(d => fixOne(d, r))}>Fix it</button>}
          <button className="btn" data-act="bd-edit" data-open={r} onClick={() => up(d => openEditor(d, r))}>Edit rotation</button></div>
      </div>
      {st && !bd.def && <ul className="issues bd-iss">{iss.map((i, n) => <li key={n} className={i.level}><span className="ic">{i.level === 'error' ? '!' : '?'}</span><span>{i.msg}</span></li>)}</ul>}
      <div className="viewtog bd-mode" role="tablist" aria-label="Show">
        <button data-act="bd-mode" aria-selected={!!bd.base} onClick={() => setMode('base')}>Rotation base</button>
        <button data-act="bd-mode" aria-selected={!bd.base && !bd.def} onClick={() => setMode('sr')}>Serve receive</button>
        <button data-act="bd-mode" aria-selected={!!bd.def} onClick={() => setMode('def')}>Defense</button></div>
      <div ref={boxRef} className={`bigcourt bd-court${bd.base ? ' base' : ''}${bd.def ? ' def' : ''}`}>
        <Court L={L} r={r} h={h} big drag={!bd.base && !bd.def && !preview} board issues={iss} onDrag={onDrag} {...(!bd.base && !bd.def && !preview ? { ghosts: fix, fixKey: s.ui.fixLog ? String(s.ui.fixLog.seq) : null } : {})} />
      </div>
      {bd.def
        ? <div className="btnrow" style={{ justifyContent: 'center', marginTop: 6 }}>{undoBtn((bd.defHist || []).length)}
          {bd.defOv && Object.keys(bd.defOv).length > 0 && <button className="btn ghost" data-act="bd-def-reset" onClick={() => up(d => { const b = d.ui.bd; (b.defHist = b.defHist || []).push(clone(b.defOv || {})); b.defOv = {}; animate(d, 'rot'); })}>Reset defense</button>}</div>
        : <div className="btnrow" style={{ justifyContent: 'center', marginTop: 6 }}>
          {!bd.base && !preview && undoBtn(histN)}
          {!bd.base && !preview && (bd.srConfirm === r
            ? <span className="confirm">Reset rotation {r} to the default formation? <button className="btn danger" data-act="bd-sr-reset-yes" onClick={() => up(d => {
              const LL = curOf(d)!, rr = ensureSpots(LL, r);
              bdPush(d, LL, r); rr.spots = defaultSpots(LL, r, rr, team);
              d.ui.bd.srConfirm = null; animate(d, 'rot'); saveLineup(d, LL); toast(d, `Rotation ${r} reset`);
            })}>Reset</button><button className="btn ghost" data-act="bd-sr-reset-no" onClick={() => up(d => { d.ui.bd.srConfirm = null; })}>Keep</button></span>
            : <button className="btn ghost" data-act="bd-sr-reset" onClick={() => up(d => { d.ui.bd.srConfirm = r; })}>Reset positions</button>)}
          {rot.lines && <button className="btn ghost" data-act="bd-reset" onClick={() => up(d => { const LL = curOf(d)!; ensureSpots(LL, r); bdPush(d, LL, r); delete rotOf(LL, r).lines; saveLineup(d, LL); })}>Reset lines to set calls</button>}
          <button className="btn ghost" data-act="bd-clear" onClick={() => up(d => { const LL = curOf(d)!; ensureSpots(LL, r); bdPush(d, LL, r); rotOf(LL, r).lines = {}; saveLineup(d, LL); })}>Clear lines</button></div>}
      <div className="libmode" role="radiogroup" aria-label="Libero">
        {[['none', 'No libero'], ['mb', 'Libero for MB'], ['oh', 'Libero for OH']].map(([v, t]) => (
          <label key={v} className="tog"><input type="radio" name="bdlib" value={v} checked={libSel === v} onChange={() => up(d => { d.ui.bd.lib = v; d.ui.bd.libFor = L0.id; animate(d, 'rot'); })} /> {t}{v === saved && <> <span className="small">(saved)</span></>}</label>
        ))}
        {preview && <button className="btn primary" data-act="bd-lib-save" onClick={() => up(d => {
          const LL = curOf(d)!; d.ui.bdHist = {};
          const N = withLibMode(LL as Lineup, libSel, team); LL.rotations = N.rotations; LL.liberos = N.liberos; saveLineup(d, LL);
          toast(d, libSel === 'none' ? 'Saved: no libero' : `Saved: libero for ${libSel === 'oh' ? 'OH' : 'MB'} in every rotation`);
        })}>Save to rotations &amp; live set</button>}
      </div>
      <div className="legend"><Legend /></div>
    </div>
  );
}
