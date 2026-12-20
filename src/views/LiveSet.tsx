/* Live set tab: starting six (drag or tap), then score, rotation, subs and the log.
   The set is tracked by serving-order spot ("slot" 0-5). Each slot keeps its position, so whoever stands in it plays that position.
   Picking another lineup mid-set (say 6-2 → 5-1) keeps the score, rotation, players and subs; only the formation and calls change. */
import type React from 'react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { ENG, RT } from '../engine';
import type { Lineup, LiveSet, Team } from '../domain/types';
import { curOf, liveSave, saveLineup, saveTeam, teamOf, toast, useStore, type D, type LiveSetup } from '../store';
import { clone, helpers, spotted, titleOf } from '../lib/helpers';
import { liveLineup, liveManualSub, liveNew, liveOverrides, oppositeRot, livePoint, liveSetRot, liveSubAnswer, setupFor, slotInZone, syncLab, zoneOfSlot } from '../lib/live';
import { Court, FrontRowList } from '../components/Court';
import { NInput } from '../components/NInput';

type Plan = { in: string; out: string; r: number };

/** The setup being edited, created from the last set (or the lineup) when there isn't one for this lineup. */
function ensureU(d: D): LiveSetup | null {
  const L = curOf(d) as Lineup | null, team = teamOf(d) as Team; if (!L) return null;
  if (!d.ui.liveSetup || d.ui.liveSetup.lu !== L.id) d.ui.liveSetup = setupFor(L, team, d.live as LiveSet | null, d.ui.lastSet as LiveSet | null);
  return d.ui.liveSetup as LiveSetup;
}
function setupDrop(d: D, src: { id: string; from: string; k?: number }, kind: string, k2?: number) {
  const U = ensureU(d); if (!U || !src) return;
  if (kind === 'slot' && k2 !== undefined) {
    if (src.from === 'slot') { if (src.k === k2) return; const a = U.slots[src.k!]; U.slots[src.k!] = U.slots[k2]; U.slots[k2] = a; }
    else U.slots[k2] = src.id;
  } else if (kind === 'bench' && src.from === 'slot') { toast(d, 'Drop a bench player onto a spot to swap them'); return; }
  U.sel = null;
}

function PlansBox({ plans, ctx, ins, outs, r0, team }: { plans: Plan[]; ctx: 'setup' | 'live'; ins?: string[]; outs?: string[]; r0?: number; team: Team }) {
  const { up } = useStore();
  const h = helpers(team), pl = plans || [];
  const opt = (id: string) => <option key={id} value={id}>{(h.jer(id) ? h.jer(id) + ' ' : '') + h.nm(id)}</option>;
  const del = (i: number) => up(d => { const o = ctx === 'setup' ? ensureU(d) : d.live; if (o && o.plans) { o.plans.splice(i, 1); if (ctx === 'live') liveSave(d); } });
  const chips = pl.length > 0 && <div className="planlist">{pl.map((p, i) => <span key={i} className="plan"><b>{h.nm(p.in)}</b> for <b>{h.nm(p.out)}</b> · R{p.r} · back R{oppositeRot(p.r)}<button data-act="plan-del" aria-label="Remove planned sub" onClick={() => del(i)}>×</button></span>)}</div>;
  if (ctx === 'live') return pl.length ? <div className="sec plans"><h3>Planned subs</h3>{chips}</div> : null;
  return (
    <div className="plans"><div className="lbl2">Planned subs</div>{chips}
      <div className="planrow"><select id="planIn" aria-label="Player in" defaultValue=""><option value="">In (bench)</option>{(ins || []).map(opt)}</select><span>for</span>
        <select id="planOut" aria-label="Player out" defaultValue=""><option value="">Out (on court)</option>{(outs || []).map(opt)}</select><span>in</span>
        <select id="planR" aria-label="Rotation" defaultValue={r0}>{[1, 2, 3, 4, 5, 6].map(r => <option key={r} value={r}>R{r}</option>)}</select>
        <button className="btn" data-act="plan-add" onClick={() => {
          const v = (id: string) => (document.getElementById(id) as HTMLSelectElement).value;
          const i = v('planIn'), o = v('planOut'), r = +v('planR');
          up(d => {
            const U = ensureU(d); if (!U) return;
            if (!i || !o) { toast(d, 'Pick who comes in and who goes out'); return; }
            U.plans = (U.plans || []).filter(p => !(p.r === r && p.out === o)).concat({ in: i, out: o, r });
          });
        }}>Add</button></div>
      <p className="small" style={{ margin: '6px 0 0' }}>When the rotation comes up, you’re asked before the sub is made. At the opposite rotation (1↔4, 2↔5, 3↔6) you’re asked to sub the starter back in.</p></div>
  );
}

function Setup({ L, team }: { L: Lineup; team: Team }) {
  const { s, up, get } = useStore();
  const h = helpers(team, L);
  const U = s.ui.liveSetup && s.ui.liveSetup.lu === L.id ? s.ui.liveSetup as LiveSetup : setupFor(L, team, s.live as LiveSet | null, s.ui.lastSet as LiveSet | null);
  const box = useRef<HTMLDivElement>(null);

  // drag players between spots and the bench (pointer events, so it works with touch); a tap picks, a second tap places
  useEffect(() => {
    let drag: { id: string; from: string; k?: number; x0: number; y0: number; ghost: HTMLElement | null; el: HTMLElement } | null = null;
    const down = (e: PointerEvent) => {
      const ch = (e.target as Element).closest<HTMLElement>('.lsetup [data-drag]'); if (!ch) return;
      drag = { id: ch.dataset.drag!, from: ch.dataset.from!, k: ch.dataset.k === '' ? undefined : +ch.dataset.k!, x0: e.clientX, y0: e.clientY, ghost: null, el: ch };
      e.preventDefault();
    };
    const move = (e: PointerEvent) => {
      if (!drag) return;
      if (!drag.ghost) {
        if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 6) return;
        const g = drag.el.cloneNode(true) as HTMLElement; g.classList.add('ghost'); document.body.appendChild(g); drag.ghost = g; drag.el.classList.add('lifting');
      }
      drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = e.clientY + 'px';
      document.querySelectorAll('.lsetup [data-drop].over').forEach(x => x.classList.remove('over'));
      const over = document.elementFromPoint(e.clientX, e.clientY), dz = over && over.closest('.lsetup [data-drop]'); if (dz) dz.classList.add('over');
    };
    const upH = (e: PointerEvent) => {
      if (!drag) return;
      const g = drag; drag = null;
      if (g.ghost) {
        g.ghost.remove(); g.el.classList.remove('lifting');
        document.querySelectorAll('.lsetup [data-drop].over').forEach(x => x.classList.remove('over'));
        const over = document.elementFromPoint(e.clientX, e.clientY), dz = over && over.closest<HTMLElement>('.lsetup [data-drop]');
        if (dz) up(d => setupDrop(d, g, dz.dataset.drop!, dz.dataset.k === undefined ? undefined : +dz.dataset.k));
        return;
      }
      const cur = get().ui.liveSetup, sel = cur && cur.lu === get().ui.cur ? cur.sel : null;
      up(d => {
        const UU = ensureU(d); if (!UU) return;
        if (!sel) { UU.sel = { id: g.id, from: g.from, k: g.k }; return; }
        if (sel.id === g.id) { UU.sel = null; return; }
        if (g.from === 'slot') setupDrop(d, sel, 'slot', g.k);
        else if (sel.from === 'slot') setupDrop(d, { id: g.id, from: 'bench' }, 'slot', sel.k);
        else UU.sel = { id: g.id, from: g.from, k: g.k };
      });
    };
    document.addEventListener('pointerdown', down); document.addEventListener('pointermove', move); document.addEventListener('pointerup', upH);
    return () => { document.removeEventListener('pointerdown', down); document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', upH); };
  }, [up, get]);

  const chip = (id: string, from: string, k?: number) => <span key={id + from} className={`dchip${U.sel && U.sel.id === id ? ' sel' : ''}`} data-drag={id} data-from={from} data-k={k === undefined ? '' : k}>{h.nm(id)}<small>{h.jer(id)}</small></span>;
  const bench = h.pool().map(p => p.id).filter(id => !U.slots.includes(id) && id !== U.lib);
  const libs = h.pool().filter(p => !U.slots.includes(p.id));
  const start = (serving: 'us' | 'them') => {
    const th = document.getElementById('liveThem') as HTMLInputElement | null, them = th ? th.value.trim() || 'Them' : null;
    up(d => {
      const UU = ensureU(d), LL = curOf(d) as Lineup; if (!UU || !LL) return;
      if (them !== null) UU.them = them;
      const st = liveNew(LL, UU as LiveSetup, serving);
      d.live = st; d.ui.liveSetup = null; liveSave(d);
      LL.liveStart = { start: st.start.slice(), startR: st.startR, lib: st.lib, plans: clone(st.plans), names: { them: st.names.them } };
      saveLineup(d, LL);
    });
  };
  return (
    <div className="card lsetup" ref={box}>
      <div className="eyebrow">Live set · {titleOf(L)}</div>
      <h2 style={{ fontFamily: 'var(--display)', fontSize: 28, margin: '6px 0 2px' }}>Starting six</h2>
      <p className="small" style={{ margin: '0 0 12px' }}>Drag players into the spots, or tap a player and then tap a spot. Each spot keeps its position (S1, OH1, MB1…), so whoever you put there plays it this set.</p>
      <div className="lsetup-grid"><div>
        <div className="pznet">Net</div><div className="pzcourt">{[4, 3, 2, 5, 6, 1].map(z => {
          const k = slotInZone(z, U.r), id = U.slots[k];
          return <div key={z} className={`pzc dz${(L.setters || []).includes(L.order[k]) ? ' set' : ''}`} data-drop="slot" data-k={k}><i>{z}</i><b>{h.lblBase(L.order[k])}</b>{chip(id, 'slot', k)}</div>;
        })}</div>
        <div className="lbl2" style={{ marginTop: 10 }}>Bench</div><div className="bench" data-drop="bench">{bench.length ? bench.map(id => chip(id, 'bench')) : <span className="small">Everyone is on court.</span>}</div>
      </div><div>
        <label className="lbl2">Starting rotation<select id="liveR" value={U.r} onChange={e => { const v = +e.target.value; up(d => { ensureU(d)!.r = v; }); }}>{[1, 2, 3, 4, 5, 6].map(r => <option key={r} value={r}>R{r}</option>)}</select></label>
        <label className="lbl2" style={{ marginTop: 8 }}>Libero<select id="liveLib" value={U.lib || ''} onChange={e => { const v = e.target.value || null; up(d => { ensureU(d)!.lib = v; }); }}><option value="">No libero</option>
          {libs.map(p => <option key={p.id} value={p.id}>{h.full(p.id)}{h.jer(p.id) ? ' · ' + h.jer(p.id) : ''}</option>)}</select></label>
        <label className="lbl2" style={{ marginTop: 8 }}>Opponent<NInput type="text" id="liveThem" value={U.them || ''} placeholder="Them" onCommit={v => up(d => { ensureU(d)!.them = v.trim() || 'Them'; })} /></label>
        <button className="btn ghost" style={{ marginTop: 8 }} data-act="live-setup-reset" onClick={() => up(d => {
          const UU = ensureU(d)!, LL = curOf(d) as Lineup, hh = helpers(teamOf(d) as Team);
          UU.slots = LL.order.map(hh.tokP); UU.lib = hh.tokP((LL.liberos || [])[0] || '') || null; UU.sel = null;
        })}>Reset to lineup</button>
      </div></div>
      <PlansBox plans={U.plans} ctx="setup" ins={bench} outs={U.slots} r0={4} team={team} />
      <div className="row2" style={{ marginTop: 16 }}><button className="bigbtn" style={{ background: 'var(--sun)', color: 'var(--sun-ink)' }} data-act="live-start" data-serve="us" onClick={() => start('us')}>We serve</button>
        <button className="bigbtn" style={{ background: 'var(--ink)', color: 'var(--bg)' }} data-act="live-start" data-serve="them" onClick={() => start('them')}>We receive</button></div>
    </div>
  );
}

/** Rendered last inside the live view: the engine's live-set override is only on while the live view's own tree renders. */
function EndLive() { RT.liveEff = null; return null; }

function Modal({ L, st, team, lim }: { L: Lineup; st: LiveSet; team: Team; lim: number }) {
  const { s, up } = useStore();
  const h = helpers(team, L), U = s.ui;
  const slotName = (k: number) => h.lblBase(L.order[k]);
  const bg = (fn: (d: D) => void) => (e: React.MouseEvent) => { if (e.target === e.currentTarget) up(fn); };
  if (st.pending) return (
    <div className="sheet"><div className="panel subask" role="dialog" aria-modal="true" aria-label="Sub due">
      <div className="phead"><h2>Sub now?</h2></div>
      <p className="small" style={{ margin: '0 0 10px' }}>Rotation {st.r} · {st.subs} of {lim} subs used. Nothing changes unless you tap Make sub.</p>
      <div id="subPick" className="zrows">{st.pending.ev.map(e => <label key={e.k} className="tog" style={{ fontSize: 15, color: 'var(--ink)' }}><input type="checkbox" data-k={e.k} defaultChecked={!e.blocked} /> {h.nm(e.inId)} in for {h.nm(e.outId)} at {h.lblBase(st.lab[e.k])}{e.blocked && <> <span className="unc">she already played {e.tieName} · check to override</span></>}</label>)}</div>
      <div className="btnrow" style={{ marginTop: 14 }}>
        <button className="btn primary" data-act="sub-yes" onClick={() => {
          const picked = new Set([...document.querySelectorAll<HTMLInputElement>('#subPick input[data-k]')].filter(i => i.checked).map(i => +i.dataset.k!));
          up(d => { if (d.live) { liveSubAnswer(d.live as LiveSet, picked, teamOf(d) as Team); liveSave(d); } });
        }}>Make sub</button>
        <button className="btn" data-act="sub-no" onClick={() => up(d => { if (d.live) { liveSubAnswer(d.live as LiveSet, new Set(), teamOf(d) as Team); liveSave(d); } })}>Not now</button></div></div></div>
  );
  if (U.liveRot) {
    const close = (d: D) => { d.ui.liveRot = null; };
    return (
      <div className="sheet" onClick={bg(close)}><div className="panel subask" role="dialog" aria-modal="true" aria-label="Change rotation">
        <div className="phead"><h2>Change rotation</h2><span className="grow" /><button className="btn" data-act="live-rot-close" onClick={() => up(close)}>Cancel</button></div>
        <p className="small" style={{ margin: '0 0 10px' }}>For when the ref corrects the rotation. Players stay in their spots; the court, base and calls move to the rotation you pick.</p>
        <div className="stepper" style={{ justifyContent: 'center', marginBottom: 12 }}>{[1, 2, 3, 4, 5, 6].map(r => <button key={r} data-act="live-rot-r" aria-current={r === U.liveRot!.r} onClick={() => up(d => { d.ui.liveRot!.r = r; })}>{r}</button>)}</div>
        <div className="viewtog" style={{ display: 'flex', justifyContent: 'center' }}>{(['us', 'them'] as const).map(sv => <button key={sv} data-act="live-rot-s" aria-selected={U.liveRot!.serving === sv} onClick={() => up(d => { d.ui.liveRot!.serving = sv; })}>{sv === 'us' ? 'We serve' : 'We receive'}</button>)}</div>
        <button className="btn primary" style={{ width: '100%', marginTop: 6 }} data-act="live-rot-apply" onClick={() => up(d => {
          const LL = curOf(d) as Lineup, R = d.ui.liveRot!; if (!LL || !d.live) return;
          liveSetRot(LL, d.live as LiveSet, R.r, R.serving, teamOf(d) as Team); d.ui.liveRot = null; liveSave(d);
        })}>Use rotation {U.liveRot.r}</button></div></div>
    );
  }
  if (U.liveSub) {
    const k = U.liveSub.k, cur = st.slots[k], pos = h.lblBase(st.lab[k]);
    const close = (d: D) => { d.ui.liveSub = null; };
    const sub = (id: string, override: boolean) => up(d => { if (!d.live) return; liveManualSub(d.live as LiveSet, k, id, override, teamOf(d) as Team); d.ui.liveSub = null; liveSave(d); });
    if (U.liveSub.block) {
      const id = U.liveSub.block, tie = st.tie[id];
      return (
        <div className="sheet" onClick={bg(close)}><div className="panel subask" role="dialog" aria-modal="true" aria-label="Sub not allowed">
          <div className="phead"><h2>Can’t sub {h.nm(id)} here</h2></div>
          <p style={{ margin: '0 0 8px' }}>{h.nm(id)} already played the <b>{slotName(tie)}</b> spot this set. A player who subs into a spot can only come back into that same spot for the rest of the set, so she can’t come in for {h.nm(cur)} at {pos}.</p>
          <p className="small" style={{ margin: '0 0 12px' }}>For an injury or another exceptional case, you can override. It’s logged and counts as a sub.</p>
          <div className="btnrow"><button className="btn danger" data-act="live-sub-override" onClick={() => sub(id, true)}>Override (injury)</button><button className="btn" data-act="live-sub-back" onClick={() => up(d => { d.ui.liveSub!.block = null; })}>Back</button></div></div></div>
      );
    }
    const mate = st.partner && st.partner[cur];
    const bench = h.pool().filter(p => !st.slots.includes(p.id) && p.id !== st.lib).sort((a, b) => (b.id === mate ? 1 : 0) - (a.id === mate ? 1 : 0));
    return (
      <div className="sheet" onClick={bg(close)}><div className="panel subask" role="dialog" aria-modal="true" aria-label="Substitution">
        <div className="phead"><h2>Sub for {h.nm(cur)}</h2><span className="grow" /><button className="btn" data-act="live-sub-close" onClick={() => up(close)}>Cancel</button></div>
        <p className="small" style={{ margin: '0 0 10px' }}>{pos} spot · zone {zoneOfSlot(k, st.r)} · {st.subs} of {lim} subs used</p>
        <div className="sublist">{bench.length ? bench.map(p => {
          const tie = st.tie[p.id], ok = tie === undefined || tie === k;
          const note = [p.id === mate ? `subbed with ${h.nm(cur)}` : '', tie === k && p.id !== cur ? 'back into her spot' : '', ok ? '' : `played ${slotName(tie)} this set`].filter(Boolean).join(' · ') || 'on the bench';
          return <button key={p.id} className={`subopt${ok ? '' : ' no'}${p.id === mate ? ' pair' : ''}`} data-act={ok ? 'live-sub-pick' : 'live-sub-block'} data-id={p.id}
            onClick={() => ok ? sub(p.id, false) : up(d => { d.ui.liveSub!.block = p.id; })}><b>{h.jer(p.id) ? h.jer(p.id) + ' ' : ''}{h.full(p.id)}</b><span>{note}</span></button>;
        }) : <p className="small">No one on the bench.</p>}</div></div></div>
    );
  }
  return null;
}

function Live({ L, team, st0 }: { L: Lineup; team: Team; st0: LiveSet }) {
  const { s, up } = useStore();
  const st: LiveSet = { ...st0, lab: st0.lab.slice() }; syncLab(L, st);
  const ov = liveOverrides(L, st, team), h = helpers(team, L, ov);
  const P = helpers(team).P;
  const scoreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Snap the score card to the top only when a scroll stops within SNAP px of it.
    const SNAP = 72, GAP = 8; let t = 0, snapping = false;
    const settle = () => {
      const el = scoreRef.current; if (!el) return;
      const d = el.getBoundingClientRect().top - GAP;
      if (Math.abs(d) > 2 && Math.abs(d) <= SNAP) { snapping = true; window.scrollBy({ top: d, behavior: 'smooth' }); }
    };
    const onScroll = () => { if (snapping) { clearTimeout(t); t = window.setTimeout(() => { snapping = false; }, 150); return; } clearTimeout(t); t = window.setTimeout(settle, 140); };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); clearTimeout(t); };
  }, []);
  RT.liveEff = {}; st.slots.forEach((id, k) => { RT.liveEff![id] = P(st.lab[k]); }); if (st.lib) RT.liveEff[st.lib] = P((L.liberos || [])[0] || '');
  useLayoutEffect(() => { RT.liveEff = null; });
  const E = liveLineup(L, st), c = ENG.court(E, st.r), rot = spotted(E, st.r);
  const lim = team.subLimit || 15, dis = !!st.pending;
  const usName = team.liveName || h.shortName();
  const nameEl = (side: 'us' | 'them') => s.ui.liveRename === side
    ? <NInput type="text" id={`liveName-${side}`} className="rename" value={side === 'us' ? usName : st.names.them} autoFocus onFocus={e => e.currentTarget.select()}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
      onCommit={v => up(d => {
        const val = v.trim();
        if (side === 'us') { (teamOf(d) as Team).liveName = val || ''; saveTeam(d); } else if (d.live) { d.live.names.them = val || 'Them'; liveSave(d); }
        d.ui.liveRename = null;
      })} />
    : <button className="team tname" data-act="live-rename" title="Rename" onClick={() => up(d => { d.ui.liveRename = side; })}>{side === 'us' ? usName : st.names.them}<span className={`serve ${st.serving === side ? 'on' : ''}`} /></button>;
  const point = (us: boolean) => up(d => { const LL = curOf(d) as Lineup; if (!LL || !d.live || d.live.pending) return; livePoint(LL, d.live as LiveSet, us, teamOf(d) as Team); liveSave(d); });
  const iss = ENG.callCheck(E, st.r, team, rot);
  const baseCell = (z: number) => {
    const k = slotInZone(z, st.r), id = st.slots[k], isSet = (L.setters || []).includes(st.lab[k]);
    return <button key={z} className={`pzc bcell${isSet ? ' set' : ' ' + h.roleCls(L, id)}${z === 1 && st.serving === 'us' ? ' srv' : ''}`} data-act="live-sub" data-k={k} disabled={dis}
      aria-label={`Zone ${z}: ${h.nm(id)}, ${h.lblBase(st.lab[k])}. Tap to sub`} onClick={() => up(d => { d.ui.liveSub = { k }; })}><i>{z}</i><b>{h.jer(id) || h.nm(id)}</b><span>{h.lblBase(st.lab[k])} · {h.nm(id)}</span></button>;
  };
  return <>
    <div className="two"><div className="card live-score" ref={scoreRef}>
      <div className="score"><div>{nameEl('us')}<button className="pts ptbtn us" data-act="pt-us" disabled={dis} aria-label="Point for us" onClick={() => point(true)}>{st.us}</button></div>
        <div><button className="num rotbtn" data-act="live-rot" disabled={dis} aria-label="Change rotation" onClick={() => up(d => { if (d.live) d.ui.liveRot = { r: d.live.r, serving: d.live.serving }; })}>{st.r}</button><div className="small" style={{ marginTop: 4 }}>rotation</div></div>
        <div>{nameEl('them')}<button className="pts ptbtn them" data-act="pt-them" disabled={dis} aria-label="Point for them" onClick={() => point(false)}>{st.them}</button></div></div>
      {st.subs >= lim - 2 && <div className="alert" style={{ marginTop: 8, background: 'var(--err-soft)', color: 'var(--err)' }}>{st.subs >= lim ? 'Sub limit reached.' : `${lim - st.subs} subs left this set.`}</div>}
      <div className="btnrow" style={{ marginTop: 10 }}>
        <button className="btn" data-act="undo" disabled={!st.hist.length} onClick={() => up(d => {
          const cur = d.live; if (!cur) return; const prev = cur.hist.pop(); if (!prev) return;
          d.live = { ...prev, hist: cur.hist, plans: cur.plans, lu: cur.lu } as LiveSet; liveSave(d);   // undo never switches the lineup back
        })}>Undo</button>
        <button className="btn ghost danger" data-act="live-reset" onClick={() => up(d => { d.ui.lastSet = d.live; d.live = null; d.ui.liveSetup = null; d.ui.liveSub = null; d.ui.liveRot = null; liveSave(d); })}>New set</button>
        <span style={{ marginLeft: 'auto' }} className="pill neutral mono">Subs {st.subs} / {lim}</span></div>
      <div className="sec"><div className="basebox"><h3>Base · R{st.r} <span className="small" style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 500 }}>tap to sub</span></h3><div className="pznet">Net</div><div className="pzcourt">{[4, 3, 2, 5, 6, 1].map(baseCell)}</div></div></div></div>
      <div className="card"><div className="eyebrow">{st.serving === 'us' ? `${h.nm(c.libero && c.libero.zone === 1 ? c.libero.replaces : c.zones[1])} serving · receive formation if we lose the rally` : `Serve receive · rotation ${st.r}`} · {L.system}</div>
        <div style={{ marginTop: 8 }}><Court L={E} r={st.r} h={h} issues={iss} /></div><FrontRowList L={E} r={st.r} calls={rot.calls} issues={iss} h={h} />
        {c.libero && <p className="small" style={{ margin: '8px 4px 0', textAlign: 'center' }}>{h.nm(c.libero.id)} is in for {h.nm(c.libero.replaces)}.</p>}</div></div>
    <div className="card livelog"><PlansBox plans={st.plans} ctx="live" team={team} /><div className="sec"><h3>Log</h3><ol className="log">{st.log.slice(0, 60).map((l, i) => <li key={st.log.length - i}>{l}</li>)}</ol></div></div>
    <Modal L={L} st={st} team={team} lim={lim} />
    <EndLive />
  </>;
}

export function LiveView() {
  const { s } = useStore();
  const L = curOf(s) as Lineup | null, team = teamOf(s) as Team; if (!L) return null;
  const st = s.live && s.live.lu === L.id ? s.live as LiveSet : null;
  return st ? <Live L={L} team={team} st0={st} /> : <Setup L={L} team={team} />;
}
