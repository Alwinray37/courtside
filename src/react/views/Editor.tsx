/* Rotation editor: who's where and their call, libero, serve receive, rule check, auto-fix, and the set-combo designer. */
import type React from 'react';
import { ENG } from '../../engine';
import type { Lineup, Pt, Team } from '../../domain/types';
import { curOf, saveLineup, saveTeam, teamOf, toast, useStore, type D, type FixLog } from '../store';
import { TEMPO, tempoColor } from '../lib/constants';
import { clone, ensureSpots, helpers, isF, issuesFor, rotOf, spotted, SXT, titleOf } from '../lib/helpers';
import { fixRotations, relineup, subIn, subOut } from '../lib/lineupOps';
import { analysis } from '../lib/analysis';
import { anims, buildModel, type Anim } from '../lib/anim';
import { sxLabel } from '../lib/setTarget';
import { Court, Legend, type DragResult } from '../components/Court';
import { AnimCourt, ComboLegend } from '../components/AnimCourt';

const resetAnims = () => { Object.assign(anims.top, { t: 0, feature: 0, playing: false, fresh: true, featId: null, cycle: true }); Object.assign(anims.opt, { t: 0, feature: 0, playing: true }); };
const replayTop = (o: Partial<Anim> = {}) => Object.assign(anims.top, { t: 0, playing: true, featId: null, cycle: true, serve: 0, fresh: false, ...o });

export function openEditor(d: D, r: number) { d.ui.ed = { r, view: 'anim' }; d.ui.sug = null; resetAnims(); }

/* ---------- auto-fix ---------- */
let fixSeq = 0;
function runFix(d: D, rs: number[]) {
  const L = curOf(d), team = teamOf(d); if (!L || !team) return;
  const items = fixRotations(L as Lineup, rs, team as Team);
  if (!items.length) { toast(d, 'Nothing to fix'); return; }
  d.ui.fixLog = { lu: L.id, items, seq: ++fixSeq }; d.ui.sug = null;
  saveLineup(d, L);
  toast(d, items.length === 1 ? `Fixed rotation ${items[0].r}` : `Fixed ${items.length} rotations`);
}
export const fixOne = (d: D, r: number) => runFix(d, [r]);
export const fixAll = (d: D) => { const L = curOf(d), team = teamOf(d); if (L && team) runFix(d, [1, 2, 3, 4, 5, 6].filter(r => issuesFor(L as Lineup, r, team as Team).some(i => i.level !== 'info'))); };
export function ghostsFor(F: FixLog | null, lu: string, r: number) { if (!F || F.lu !== lu) return null; const it = F.items.find(i => i.r === r); return it ? it.moves : null; }

export function FixPanel({ onlyR }: { onlyR?: number }) {
  const { s, up } = useStore();
  const F = s.ui.fixLog, L = curOf(s); if (!F || !L || F.lu !== L.id) return null;
  const items = onlyR ? F.items.filter(i => i.r === onlyR) : F.items;
  if (!items.length) return null;
  return (
    <div className="ai" style={{ background: 'var(--ok-soft)', borderColor: 'color-mix(in srgb,var(--ok) 40%,var(--rule))', ...(onlyR ? {} : { margin: '0 0 18px' }) }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}><h4 style={{ flex: 1, color: 'var(--ok)' }}>✓ {items.length === 1 ? `Rotation ${items[0].r} is fixed` : `${items.length} rotations fixed`}</h4>
        <button className="btn" data-act="fix-undo" onClick={() => up(d => {
          const FF = d.ui.fixLog!, LL = (d.db.lineups[d.ui.teamId!] || []).find(x => x.id === FF.lu);
          if (LL) { FF.items.forEach(i => { LL.rotations[i.r - 1] = i.prev; }); saveLineup(d, LL); }
          d.ui.fixLog = null; toast(d, 'Fix undone');
        })}>Undo</button><button className="btn ghost" data-act="fix-close" onClick={() => up(d => { d.ui.fixLog = null; })}>Close</button></div>
      <ul className="rules" style={{ marginTop: 6 }}>{items.map(i => <li key={i.r}><b>R{i.r}:</b> {i.changes.join('. ')}.{i.remaining.length > 0 && <> <span className="err-text">Still needs you: {i.remaining.join(' ')}</span></>}</li>)}</ul>
      <p className="small" style={{ margin: '6px 0 0' }}>Dashed circles show where players stood before. Calls that were still legal were kept.</p>
    </div>
  );
}

/* ---------- serve receive changes re-line up the formation ---------- */
function applyReceive(d: D, r: number, mutate: (L: Lineup, team: Team) => string | null) {
  const L = curOf(d) as Lineup, team = teamOf(d) as Team, rot = ensureSpots(L, r);
  const prev = { calls: clone(rot.calls), spots: clone(rot.spots), passers: rot.passers ? rot.passers.slice() : null, sr: rot.sr ? clone(rot.sr) : null };
  const msg = mutate(L, team); if (msg === null) return;
  relineup(L, r, rot, team);
  saveLineup(d, L);
  const ed = d.ui.ed!;
  ed.applied = { label: 'Receive', prev: prev.calls, prevSpots: prev.spots, prevRecv: prev };
  ed.changedMsg = `${msg} Players re-lined up.`;
  ed.view = 'anim'; ed.opt = 'cur';
  replayTop();
}

/* ---------- the combo designer: current combo plus up to three options ---------- */
function Designer({ L, r, team }: { L: Lineup; r: number; team: Team }) {
  const { s, up } = useStore();
  const h = helpers(team, L), an = analysis(L, r, team), pick = s.ui.ed!.opt === undefined ? 'cur' : s.ui.ed!.opt;
  type Item = { k: 'cur' | number; label: string; o: typeof an.opts[number] | (typeof an.cur & { calls: Record<string, string>; spots?: Record<string, Pt> }) };
  const list: Item[] = [{ k: 'cur', label: 'Current', o: { calls: an.calls, ...an.cur } } as Item].concat(an.opts.map((o, i) => ({ k: i, label: `Option ${'ABC'[i]}`, o })));
  const sel = list.find(x => x.k === pick) || list[0];
  const o = sel.o, read = o.read, c = ENG.court(L, r), rot = spotted(L, r);
  const passers = ENG.passersOf(L, r, team, rot);
  const rows = Object.entries(o.calls).map(([id, code]) => ({ id, code, g: h.G(code)!, pr: read.per[id], f: o.fits[id], z: c.zoneOf[id] })).filter(x => x.g)
    .sort((a, b) => (a.g.row === b.g.row ? a.g.x - b.g.x : a.g.row === 'F' ? -1 : 1));
  const same = sel.k !== 'cur' && JSON.stringify(Object.entries(o.calls).sort()) === JSON.stringify(Object.entries(an.calls).sort());
  const blockCls = (l?: string) => l === 'Open look' ? 'ok' : l === '1-on-1' ? 'warn' : 'err';
  const spots = (o as { spots?: Record<string, Pt> }).spots;
  const m = buildModel(L, r, team, o.calls, o, spots);
  const useOpt = (k: number) => {
    Object.assign(anims.top, { t: 0, feature: 0, playing: true, featId: null, cycle: true }); Object.assign(anims.opt, { t: 0, feature: 0 });
    up(d => {
      const LL = curOf(d) as Lineup, tm = teamOf(d) as Team, op = analysis(LL, r, tm).opts[k]; if (!op) return;
      const rr = ensureSpots(LL, r);
      d.ui.ed!.applied = { label: `Option ${'ABC'[k]}`, prev: clone(rr.calls), prevSpots: clone(rr.spots) };
      rr.calls = { ...op.calls }; if (op.spots) rr.spots = clone(op.spots); saveLineup(d, LL); d.ui.ed!.opt = 'cur'; d.ui.ed!.view = 'anim';
    });
    const sh = document.querySelector('.sheet'); if (sh) sh.scrollTo({ top: 0, behavior: 'smooth' });
  };
  return (
    <div className="designer">
      <div className="dhead"><h3 style={{ margin: 0 }}>Set combos for rotation {r}</h3><span className="small">Click through the options to watch each one. When you’ve picked a combo, use <b>Set as rotation {r}</b> and it moves to the top. Players start in their serve-receive spots (dashed circles) and run their routes on the tempo of their set.</span></div>
      <div className="dtabs" role="tablist">{list.map(x => (
        <button key={String(x.k)} role="tab" aria-selected={x.k === sel.k} data-opt={x.k} onClick={() => { Object.assign(anims.opt, { t: 0, feature: 0, playing: true }); up(d => { d.ui.ed!.opt = x.k; }); }}>
          <b>{x.label}</b><span className="mono">{x.o.score}</span><small>{(x.o.plays || [])[0] || (x.k === 'cur' ? 'what you have' : '')}</small></button>
      ))}</div>
      <div className="dgrid"><div className="dsvg"><AnimCourt m={m} A={anims.opt} /><ComboLegend /></div>
        <div className="ddetail">
          <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap' }}><span className="bignum mono">{o.score}</span>{(o.plays || []).map(p => <span key={p} className="pill neutral">{p}</span>)}</div>
          <p className="small" style={{ margin: '6px 0 4px' }}><b>Passers:</b> {passers.map(h.nm).join(', ')}{spots && <> · <b>lined up for these sets</b>: yellow dashed rings are passers’ start spots</>}</p>
          <p className="small" style={{ margin: '0 0 10px' }}>
            {read.quickId ? <>Their middle has to jump with <b>{h.nm(read.quickId)}</b>’s quick, which frees the others.{read.slideId && <> Their outside blocker follows <b>{h.nm(read.slideId)}</b>’s slide.</>}</>
              : read.slideId ? <>Their outside blocker follows <b>{h.nm(read.slideId)}</b>’s slide and their middle stays just inside her, which pulls the block right and thins out our left side.</>
              : <><b>Nothing holds their middle blocker</b>, so she can help on every set.</>} {read.attackers} attackers against 3 blockers.{o.crossings ? ` ${o.crossings} route${o.crossings > 1 ? 's' : ''} cross.` : ''}</p>
          {sel.k !== 'cur' && (same ? <p className="small" style={{ margin: '0 0 10px' }}>This is already rotation {r}’s combo.</p>
            : <div className="btnrow" style={{ margin: '0 0 12px' }}><button className="btn primary" data-act="use-opt" onClick={() => useOpt(sel.k as number)}>Set {sel.label} as rotation {r}</button></div>)}
          <ul className="hitlist">{rows.map(x => {
            const sp = (spots || rot.spots)[x.id];
            return (
              <li key={x.id}><span className="chipi">{h.lbl(x.id)}</span><div><div><b>{h.nm(x.id)}</b> <span className="what">{x.code}</span> <span className={`tag ${x.g.row}`}>{x.g.row === 'F' ? 'FRONT' : 'BACK'}</span> <span className="tag" style={{ color: tempoColor(x.g.tempo) }}>{TEMPO[x.g.tempo].toUpperCase()}</span>
                {x.pr && <> <span className={`pill ${blockCls(x.pr.label)}`} style={{ padding: '1px 8px', fontSize: 12 }}>{x.pr.label}</span></>}</div>
                <div className="small"><b>{sp ? ENG.routeM(sp, x.g).toFixed(1) + ' m route' : ''}</b>{passers.includes(x.id) ? ' · passing first' : ''} · {x.pr ? x.pr.why : ''}{x.f && x.f.why.length ? ` · ${x.f.why.join(', ')}` : ''}</div>
                {x.f && x.f.warn.length > 0 && <div className="small" style={{ color: 'var(--warn)' }}>{x.f.warn.join('. ')}</div>}</div></li>
            );
          })}</ul>
        </div></div>
    </div>
  );
}

export function Editor() {
  const { s, up } = useStore();
  const ed = s.ui.ed!, L = curOf(s)!, team = teamOf(s)!, r = ed.r, h = helpers(team, L);
  const rot = spotted(L, r), c = ENG.court(L, r), iss = ENG.callCheck(L, r, team, rot);
  const front = team.glossary.filter(g => g.row === 'F'), back = team.glossary.filter(g => g.row === 'B');
  const onIds = new Set(Object.values(c.zones)), sb = (L.swaps || []).map(x => x.sub);
  const bench = team.players.filter(q => !onIds.has(q.id) && !L.order.includes(q.id) && !sb.includes(q.id) && !(L.liberos || []).includes(q.id));
  const stray = Object.keys(rot.calls).filter(id => rot.calls[id] && c.zoneOf[id] === undefined);
  const base = ENG.court({ ...L, rotations: L.rotations.map((x, i) => i === r - 1 ? { ...x, libero: null } : x) }, r);
  const backIds = [5, 6, 1].map(z => base.zones[z]).filter(id => id !== base.setter);
  const libs = team.players.filter(p => p.roles.includes('L'));
  const ps = ENG.passersOf(L, r, team, rot), so = ENG.srOpts(L, r, rot);
  const cand = Object.values(c.zones).filter(id => id !== c.setter && id !== so.showGo && !so.hide.includes(id));
  const fronts = [4, 3, 2].map(z => c.zones[z]).filter(id => id !== c.setter && !(c.libero && c.libero.id === id));
  const backs = [5, 6, 1].map(z => c.zones[z]).filter(id => id !== c.setter);
  const close = () => up(d => { d.ui.ed = null; d.ui.sug = null; });
  const goR = (k: number) => { resetAnims(); up(d => { d.ui.ed = { r: k, view: d.ui.ed!.view }; d.ui.sug = null; }); };
  const fix = ghostsFor(s.ui.fixLog, L.id, r);

  const setCall = (id: string, v: string) => {
    Object.assign(anims.top, { t: 0, playing: true, cycle: false, featId: v ? id : null, fresh: false, changed: id });
    up(d => {
      const LL = curOf(d)!, rr = ensureSpots(LL, r); if (v) rr.calls[id] = v; else delete rr.calls[id]; saveLineup(d, LL);
      const e = d.ui.ed!; if (e.view === 'edit') e.view = 'anim';
      e.opt = 'cur'; e.changedMsg = v ? `${h.nm(id)} now runs ${v}. Watch it at the top.` : `${h.nm(id)} has no call now.`;
    });
  };
  const setLibero = (which: 'id' | 'for', v: string) => up(d => {
    const LL = curOf(d)!, rr = ensureSpots(LL, r);
    const id = which === 'id' ? v : (rr.libero ? rr.libero.id : '');
    if (!id) rr.libero = null;
    else {
      const opts = backIds;
      const rep = which === 'for' ? v : (rr.libero && opts.includes(rr.libero.replaces) ? rr.libero.replaces : (opts.find(x => h.P(x).roles.includes('M')) || opts[0]));
      const prev = rr.libero; rr.libero = { id, replaces: rep };
      if (prev && prev.id !== id && rr.spots[prev.id] && !rr.spots[id]) rr.spots[id] = rr.spots[prev.id];
      if (rr.spots[rep] && !rr.spots[id]) rr.spots[id] = rr.spots[rep].slice() as Pt;
      delete rr.calls[id];
    }
    saveLineup(d, LL);
  });
  const doSubIn = (out: string, inn: string) => {
    const f = isF(c.zoneOf[out]);
    replayTop();
    up(d => {
      const LL = curOf(d) as Lineup, u = subIn(LL, r, out, inn, team); saveLineup(d, LL);
      const e = d.ui.ed!, now = rotOf(LL, r).calls[inn];
      e.applied = { label: 'Sub', prev: u.prevRot.calls, prevSpots: u.prevRot.spots, prevSubs: u.prev, prevRotAll: u.prevRot };
      e.changedMsg = `${h.nm(inn)} in for ${h.nm(out)} ${f ? 'in the front row' : 'in the back row'} this rotation${now ? `, running ${now}` : ''}. Players re-lined up.`;
      e.view = 'anim';
    });
  };
  const doSubOut = (id: string) => {
    replayTop();
    up(d => {
      const LL = curOf(d) as Lineup, sub = (LL.subs || []).find(x => x.in === id && x.rs.includes(r)), backId = sub && sub.out;
      const u = subOut(LL, r, id, team); saveLineup(d, LL);
      const e = d.ui.ed!;
      e.applied = { label: 'Sub', prev: u.prevRot.calls, prevSpots: u.prevRot.spots, prevSubs: u.prev, prevRotAll: u.prevRot };
      e.changedMsg = `${h.nm(backId || '')} is back in for ${h.nm(id)} this rotation. Players re-lined up.`; e.view = 'anim';
    });
  };
  const optUndo = () => {
    Object.assign(anims.top, { t: 0, playing: true });
    up(d => {
      const LL = curOf(d)!, e = d.ui.ed!, a = e.applied!;
      if (a.prevSubs) { LL.subs = a.prevSubs; LL.rotations[r - 1] = a.prevRotAll!; }
      else {
        const rr = rotOf(LL, r); rr.calls = a.prev; if (a.prevSpots) rr.spots = a.prevSpots;
        if (a.prevRecv) { const pr = a.prevRecv; if (pr.passers) rr.passers = pr.passers; else delete rr.passers; if (pr.sr) rr.sr = pr.sr; else delete rr.sr; }
      }
      e.applied = null; e.changedMsg = ''; saveLineup(d, LL);
    });
  };
  const passTog = (id: string) => up(d => applyReceive(d, r, (LL, tm) => {
    let p = ENG.passersOf(LL, r, tm, rotOf(LL, r));
    if (p.includes(id) && p.length <= 2) { toast(d, 'Keep at least 2 passers.'); return null; }
    p = p.includes(id) ? p.filter(x => x !== id) : p.concat(id);
    if (p.length > 5) { toast(d, '5 passers is the most.'); return null; }
    rotOf(LL, r).passers = p;
    return `${p.length}-person pass: ${p.map(h.nm).join(', ')}.`;
  }));
  const passPre = (n: string) => up(d => applyReceive(d, r, (LL, tm) => {
    const rr = rotOf(LL, r); let p: string[];
    if (n === 'lib2') {
      const o = ENG.srOpts(LL, r, rr), ok = (id: string) => id !== c.setter && id !== o.showGo && !o.hide.includes(id);
      const lb = Object.values(c.zones).filter(id => ok(id) && c.libero && c.libero.id === id);
      const oh = Object.values(c.zones).filter(id => ok(id) && h.P(id).roles.includes('OH')).sort((x, y) => (isF(c.zoneOf[x]) ? 1 : 0) - (isF(c.zoneOf[y]) ? 1 : 0));
      p = lb.concat(oh).slice(0, 3);
      if (p.length < 2) p = ENG.defaultPassers(LL, r, tm, 3, p, rr);
    } else p = ENG.defaultPassers(LL, r, tm, +n, [], rr);
    rr.passers = p;
    return `${p.length}-person pass: ${p.map(h.nm).join(', ')}.`;
  }));
  const srHide = (id: string) => up(d => applyReceive(d, r, (LL, tm) => {
    const rr = rotOf(LL, r), p = ENG.passersOf(LL, r, tm, rr);
    const sr = rr.sr = { showGo: null, hide: [], ...(rr.sr || {}) };
    sr.hide = sr.hide.includes(id) ? sr.hide.filter(x => x !== id) : sr.hide.concat(id);
    if (sr.hide.includes(id) && p.includes(id)) rr.passers = ENG.defaultPassers(LL, r, tm, p.length, p.filter(x => x !== id), rr);
    if (rr.passers && ENG.passersOf(LL, r, tm, rr).length < 2) delete rr.passers;
    return sr.hide.includes(id) ? `${h.nm(id)} is hidden from passing.` : `${h.nm(id)} is back in the passing pool.`;
  }));
  const srShow = (id: string) => up(d => applyReceive(d, r, LL => {
    const rr = rotOf(LL, r);
    rr.sr = { hide: [], ...(rr.sr || {}), showGo: id || null };
    if (rr.passers) rr.passers = rr.passers.filter(x => x !== id);
    return id ? `${h.nm(id)} shows pass, then goes.` : 'No show & go.';
  }));
  const lineupForSets = () => {
    replayTop({ fresh: anims.top.fresh });
    up(d => {
      const LL = curOf(d)!, rr = ensureSpots(LL, r), before = clone(rr.spots);
      relineup(LL, r, rr, team); saveLineup(d, LL);
      const diffs = Object.entries(rr.calls).filter(([id, code]) => h.G(code) && before[id] && rr.spots[id]).map(([id, code]) => `${h.nm(id)} ${ENG.routeM(before[id], h.G(code)!).toFixed(1)} → ${ENG.routeM(rr.spots[id], h.G(code)!).toFixed(1)} m`);
      const e = d.ui.ed!;
      e.applied = { label: 'New lineup', prev: clone(rr.calls), prevSpots: before };
      e.changedMsg = `Lined up for these sets. Routes: ${diffs.join(', ')}.`; e.view = 'anim';
    });
  };
  const onDrag = (res: DragResult) => up(d => {
    if (!res.spot) return;
    const LL = curOf(d)!, rr = ensureSpots(LL, r), key = LL.id + ':' + r;
    const hist = d.ui.bdHist[key] || (d.ui.bdHist[key] = []);
    hist.push({ spots: clone(rr.spots), lines: rr.lines ? clone(rr.lines) : null }); if (hist.length > 100) hist.shift();
    rr.spots[res.id] = res.spot; saveLineup(d, LL);
  });

  const zr = [4, 3, 2, 5, 6, 1].map(z => {
    const id = c.zones[z], p = h.P(id), f = isF(z);
    let ctl: React.JSX.Element;
    if (id === c.setter) ctl = <span className="pill neutral" style={{ justifySelf: 'start' }}>Setting</span>;
    else if (c.libero && c.libero.id === id) ctl = <span className="pill neutral" style={{ justifySelf: 'start', color: 'var(--lib)' }}>Libero</span>;
    else ctl = (
      <select data-call={id} aria-label={`Call for ${h.nm(id)}`} value={rot.calls[id] || ''} onChange={e => setCall(id, e.target.value)}><option value="">No call</option>
        <optgroup label={f ? 'Front-row calls' : 'Front-row (not allowed from back row)'}>{front.map(g => <option key={g.code} value={g.code} disabled={!f}>{g.code}{ENG.cantRun(p, g) ? ' (not for her)' : ''}</option>)}</optgroup>
        <optgroup label="Back-row calls">{back.map(g => <option key={g.code} value={g.code}>{g.code}</option>)}</optgroup></select>
    );
    const sIn = (L.subs || []).find(x => x.in === id && (x.rs || []).includes(r));
    const canSub = !(c.libero && c.libero.id === id) && !(L.swaps || []).some(x => x.sub === id);
    const subCtl = sIn ? <button className="btn ghost subbtn" data-act="unsub" title={`Put ${h.nm(sIn.out)} back in`} onClick={() => doSubOut(id)}>↩ {h.nm(sIn.out)}</button>
      : canSub && bench.length ? <select className="subsel" data-subout={id} aria-label={`Sub for ${h.nm(id)}`} value="" onChange={e => { if (e.target.value) doSubIn(id, e.target.value); }}><option value="">Sub…</option>
        {bench.map(q => <option key={q.id} value={q.id}>{h.nm(q.id)}{q.roles.length ? ` (${q.roles.join('/')})` : ''}</option>)}</select> : <span />;
    return (
      <div key={z} className="zr"><span className={`z ${f ? 'f' : ''}`}>Z{z}</span>
        <span className="nm"><span className={`chipi ${id === c.setter ? 's' : c.libero && c.libero.id === id ? 'l' : ''}`}>{h.lbl(id)}</span><b>{h.full(id)}</b><small>{p.roles.join('/')}{f ? '' : ' · back'}{sIn ? ` · sub for ${h.nm(sIn.out)}` : ''}</small></span>
        {ctl}{subCtl}</div>
    );
  });
  const ap = ed.applied;
  const an = ed.view !== 'edit' ? analysis(L, r, team) : null;

  return (
    <div className="sheet" onClick={e => { if (e.target === e.currentTarget) up(d => { d.ui.ed = null; d.ui.dlg = null; }); }}><div className="panel" role="dialog" aria-modal="true" aria-label={`Rotation ${r} editor`}>
      <div className="phead"><div className="num" style={{ width: 44, height: 44, fontSize: 26 }}>{r}</div><div><h2>Rotation {r}</h2><div className="small">{titleOf(L)} · {c.setter ? `${h.nm(c.setter)} sets from zone ${c.zoneOf[c.setter]}` : 'no setter on court'}</div></div>
        <span className="grow" /><div className="stepper" aria-label="Rotations">{[1, 2, 3, 4, 5, 6].map(k => <button key={k} data-go={k} aria-current={k === r} onClick={() => goR(k)}>{k}</button>)}</div>
        <button className="btn" data-act="close" onClick={close}>Done</button></div>
      {ap && <div className="alert ok" style={{ marginBottom: 12 }}><span>{ap.label === 'New lineup' ? 'Players are lined up for these sets.' : ap.label === 'Receive' ? 'Serve receive changed and the formation re-lined up.' : ap.label === 'Sub' ? 'Sub made for this rotation.' : `${ap.label} is now rotation ${r}’s calls and serve-receive lineup.`}</span>
        <span className="btnrow"><button className="btn" data-act="opt-undo" onClick={optUndo}>Undo</button><button className="btn ghost" data-act="opt-dismiss" onClick={() => up(d => { d.ui.ed!.applied = null; })}>OK</button></span></div>}
      <div className="edgrid"><div>
        <div className="viewtog" role="tablist">
          <button role="tab" aria-selected={ed.view !== 'edit'} data-act="ed-view" onClick={() => { Object.assign(anims.top, { fresh: true, playing: false }); up(d => { d.ui.ed!.view = 'anim'; }); }}>Watch the play</button>
          <button role="tab" aria-selected={ed.view === 'edit'} data-act="ed-view" onClick={() => up(d => { d.ui.ed!.view = 'edit'; })}>Edit spots</button></div>
        {ed.view === 'edit' ? <>
          <div className="bigcourt"><Court L={L} r={r} h={h} big drag issues={iss} ghosts={fix} fixKey={s.ui.fixLog ? String(s.ui.fixLog.seq) : null} onDrag={onDrag} /></div>
          <p className="hint">Drag players to their serve-receive spots. A red ring means an overlap problem; yellow means it’s too close to call.</p>
          <div className="legend"><Legend /></div>
        </> : an && <>
          <div className="dsvg"><AnimCourt m={buildModel(L, r, team, an.calls, an.cur)} A={anims.top} /><ComboLegend /></div>
          {ed.changedMsg && <div className="alert ok" style={{ marginTop: 8 }}><span>{ed.changedMsg} Combo now scores <b>{an.cur.score}</b>.</span></div>}
          <p className="hint">This rotation’s current combo (scores {an.cur.score}). Change any player’s set on the right and it replays here. Switch to Edit spots to move players. Setter target: {sxLabel(SXT(team))} (change it in Set library).</p>
        </>}
        <div className="sec" style={{ marginTop: 14 }}><h3>Coach’s note</h3>
          <textarea key={L.id + ':' + r} id="rotNote" placeholder="e.g. Hitters stay to block after they hit" defaultValue={rot.note || ''}
            onBlur={e => { const v = e.target.value; if (v !== (rot.note || '')) up(d => { const LL = curOf(d)!; rotOf(LL, r).note = v; saveLineup(d, LL); }); }} /></div>
      </div>
        <div>
          <div className="sec"><h3>Who’s where and their call</h3><div className="zrows">{zr}</div>
            {stray.length > 0 && <p className="err-text" style={{ margin: '8px 0 0' }}>{stray.map(id => `${h.nm(id)} – ${rot.calls[id]}`).join(', ')} {stray.length > 1 ? 'are' : 'is'} listed but not on the court. <button className="btn ghost" data-act="clear-stray" onClick={() => up(d => {
              const LL = curOf(d)!, rr = ensureSpots(LL, r), cc = ENG.court(LL, r); Object.keys(rr.calls).forEach(id => { if (cc.zoneOf[id] === undefined) delete rr.calls[id]; }); saveLineup(d, LL);
            })}>Remove</button></p>}</div>
          <div className="sec"><h3>Libero</h3><div className="row2">
            <select id="libId" value={rot.libero ? rot.libero.id : ''} onChange={e => setLibero('id', e.target.value)}><option value="">No libero</option>{libs.map(p => <option key={p.id} value={p.id}>{h.full(p.id)}</option>)}</select>
            <select id="libFor" disabled={!rot.libero} value={rot.libero ? rot.libero.replaces : ''} onChange={e => setLibero('for', e.target.value)}>{backIds.map(id => <option key={id} value={id}>in for {h.nm(id)}</option>)}</select></div>
            <label className="lbl2" style={{ marginTop: 8 }}>Coverage after the pass<select id="coverMode" value={team.coverMode === 'quick' ? 'quick' : 'set'} onChange={e => {
              const v = e.target.value as 'set' | 'quick'; Object.assign(anims.top, { t: 0, playing: true, fresh: false });
              up(d => { teamOf(d)!.coverMode = v; saveTeam(d); if (d.ui.ed) d.ui.ed.view = 'anim'; toast(d, v === 'quick' ? 'Libero now follows the quick hitter' : 'Libero and DS now cover whoever gets the set'); });
            }}>
              <option value="set">Libero and DS cover whoever gets the set</option>
              <option value="quick">Libero follows the quick hitter (1, Back 1, 31); DS covers the set</option></select></label>
            <p className="small" style={{ margin: '4px 0 0' }}>Applies to every rotation of this team. Lanes are the dashed lines in the play (red for the libero), and they never cross a back-row hitter’s route or the lane in front of her.</p>
          </div>
          <div className="sec"><h3>Serve receive</h3>
            <p className="small" style={{ margin: '-2px 0 8px' }}>Tap players to pass. The formation re-lines up on its own, legal and spread out.</p>
            <div className="lbl2">Passers ({ps.length})<div className="roles" style={{ marginTop: 4 }}>{cand.map(id => <button key={id} className="rchip" aria-pressed={ps.includes(id)} data-act="pass-tog" onClick={() => passTog(id)}>{h.nm(id)}{c.libero && c.libero.id === id ? ' (L)' : ''}</button>)}</div></div>
            <div className="btnrow" style={{ marginTop: 8 }}><span className="small" style={{ alignSelf: 'center' }}>Presets:</span>
              {([['2', '2 passers'], ['3', 'Best 3'], ['4', '4 passers'], ['lib2', 'Libero + 2 outsides']] as [string, string][]).map(([n, label]) => <button key={n} className="btn ghost" data-act="pass-pre" onClick={() => passPre(n)}>{label}</button>)}</div>
            <div className="row2" style={{ marginTop: 10 }}><label className="lbl2">Show &amp; go<select id="srShow" value={so.showGo || ''} onChange={e => srShow(e.target.value)}><option value="">None</option>{fronts.map(id => <option key={id} value={id}>{h.nm(id)} ({h.P(id).roles.join('/') || 'front row'})</option>)}</select></label>
              <div className="lbl2">Hide from passing<div className="roles" style={{ marginTop: 4 }}>{backs.length ? backs.map(id => <button key={id} className="rchip" aria-pressed={so.hide.includes(id)} data-act="sr-hide" onClick={() => srHide(id)}>{h.nm(id)}</button>) : <span className="small">No back-row players to hide</span>}</div></div></div>
            <p className="small" style={{ margin: '6px 0 0' }}>Show &amp; go: she lines up like a passer, then leaves for her approach on the serve. Hide: a back-row player tucks into the deep corner and stays out of the passing line.</p>
          </div>
          <div className="sec"><h3>Rule check</h3><ul className="issues">{iss.length ? iss.map((i, n) => <li key={n} className={i.level}><span className="ic">{i.level === 'error' ? '!' : i.level === 'warn' ? '?' : 'i'}</span><span>{i.msg}</span></li>)
            : <li className="ok"><span className="ic">✓</span><span>Legal formation, and every attacker has a legal call.</span></li>}</ul></div>
          <div className="sec"><h3>Tools</h3>
            <div className="btnrow">{iss.some(i => i.level !== 'info') && <button className="btn primary" data-act="autofix" onClick={() => up(d => fixOne(d, r))}>Fix this rotation</button>}
              <button className="btn primary" data-act="lineup" onClick={lineupForSets}>Line up for these sets</button>
              <button className="btn" data-act="rebuild" onClick={() => up(d => { const LL = curOf(d)!, rr = ensureSpots(LL, r); relineup(LL, r, rr, team); saveLineup(d, LL); toast(d, 'Formation rebuilt'); })}>Rebuild formation</button></div>
            <FixPanel onlyR={r} /></div>
        </div></div>
      <Designer L={L} r={r} team={team} />
    </div></div>
  );
}
