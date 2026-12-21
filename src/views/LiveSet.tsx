/* Live set tab: starting six (drag or tap), then score, rotation, subs and the log.
   The set is tracked by serving-order spot ("slot" 0-5). Each slot keeps its position, so whoever stands in it plays that position.
   Picking another lineup mid-set (say 6-2 → 5-1) keeps the score, rotation, players and subs; only the formation and calls change. */
import type React from 'react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { ENG, RT } from '../engine';
import type { Game, Lineup, LiveSet, SetRec, Team } from '../domain/types';
import { curOf, gameOfLive, gameSave, liveGameOf, liveSave, saveLineup, saveTeam, setOfLive, teamOf, toast, useStore, type D, type LiveSetup } from '../store';
import { clone, helpers, spotted, titleOf } from '../lib/helpers';
import { afterEvent, liveLineup, liveManualSub, liveNew, liveOverrides, liveRally, liveSetRot, liveSubAnswer, liveUndo, newGame, newSetRec, onCourtOf, setOver, setupFor, slotInZone, syncLab, withSubLog, zoneOfSlot } from '../lib/live';
import { LOSS_CODES, OUT, OUTCOMES, WIN_CODES, forSet, gameWinner, labelOf, setScore, setWinner, setsWon, type Stats } from '../lib/stats';
import { Court, FrontRowList } from '../components/Court';
import { NInput } from '../components/NInput';
import { startLineupDlg } from '../App';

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
  const chips = pl.length > 0 && <div className="planlist">{pl.map((p, i) => <span key={i} className="plan"><b>{h.nm(p.in)}</b> for <b>{h.nm(p.out)}</b> · R{p.r}<button data-act="plan-del" aria-label="Remove planned sub" onClick={() => del(i)}>×</button></span>)}</div>;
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
      <p className="small" style={{ margin: '6px 0 0' }}>When the rotation comes up, you’re asked before the sub is made.</p></div>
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
  // the team's game in progress: the next set continues it (or a set cut short resumes where it stopped)
  const lg = liveGameOf(s), lgSet = lg ? lg.sets[lg.sets.length - 1] || null : null;
  const resume = !!lgSet && !lgSet.final && lgSet.events.length > 0;
  const nextN = lg ? (lgSet && !lgSet.final ? lgSet.n : lg.sets.length + 1) : 1;
  const start = (serving0: 'us' | 'them') => {
    const th = document.getElementById('liveThem') as HTMLInputElement | null, them = th ? th.value.trim() || 'Them' : null;
    up(d => {
      const UU = ensureU(d), LL = curOf(d) as Lineup, tm = teamOf(d) as Team; if (!UU || !LL) return;
      if (them !== null) UU.them = them;
      const G = ((d.db.games || (d.db.games = {}))[tm.id] || (d.db.games[tm.id] = [])) as Game[];
      let g = G.find(x => x.status === 'live');
      if (!g) { G.unshift(newGame(tm.id, UU.them, LL.id)); g = G[0]; } else if (them !== null) g.opponent = UU.them || g.opponent;
      let set: SetRec | undefined = g.sets[g.sets.length - 1];
      const last = set && !set.final && set.events.length ? set.events[set.events.length - 1] : null;
      let serving = serving0;
      if (last) { const a = afterEvent(last); UU.r = a.r; serving = a.serving; }
      const st = liveNew(LL, UU as LiveSetup, serving);
      if (!set || set.final) { g.sets.push(newSetRec(g, st.startR, serving)); set = g.sets[g.sets.length - 1]; }
      else if (!last) { set.startRotation = st.startR; set.startServe = serving; }
      else { st.us = last.scoreAfter.us; st.them = last.scoreAfter.them; st.log.unshift(`Resumed set ${set.n} at ${st.us}-${st.them}`); }
      st.gameId = g.id; st.setN = set.n; st.evN = set.events.length; st.subN = set.subs.length; st.names.them = g.opponent;
      d.live = st; d.ui.liveSetup = null;
      if (!last) LL.liveStart = { start: st.start.slice(), startR: st.startR, lib: st.lib, plans: clone(st.plans), names: { them: st.names.them } };
      saveLineup(d, LL); gameSave(d);
    });
  };
  const lgW = lg ? setsWon(lg) : null, lgSc = resume && lgSet ? setScore(lgSet) : null;
  return (
    <div className="card lsetup" ref={box}>
      <div className="eyebrow">Live set · {titleOf(L)}</div>
      {lg && <div className="gamebar"><span><b>Game vs {lg.opponent}</b> · sets {lgW!.us}-{lgW!.them} · Set {nextN} to {lg.format.setTo[Math.min(nextN, lg.format.setTo.length) - 1]}{lgSc ? ` · stopped at ${lgSc.us}-${lgSc.them}` : ''}</span>
        <button className="btn ghost danger" data-act="game-end" onClick={() => { if (confirm(`End the game vs ${lg.opponent}? It’s saved with the sets played so far.`)) up(d => { const g = liveGameOf(d); if (g) endGame(d, g); }); }}>End game</button></div>}
      <h2 style={{ fontFamily: 'var(--display)', fontSize: 28, margin: '6px 0 2px' }}>{resume ? `Resume set ${nextN}` : lg ? `Set ${nextN} · starting six` : 'Starting six'}</h2>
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
      {resume
        ? <div style={{ marginTop: 16 }}><button className="bigbtn" style={{ background: 'var(--sun)', color: 'var(--sun-ink)', width: '100%' }} data-act="live-resume" onClick={() => start('us')}>Resume set {nextN} at {lgSc!.us}-{lgSc!.them}</button>
          <p className="small" style={{ margin: '6px 0 0' }}>Rotation and serve pick up from the last rally. Check the players in each spot first.</p></div>
        : <div className="row2" style={{ marginTop: 16 }}><button className="bigbtn" style={{ background: 'var(--sun)', color: 'var(--sun-ink)' }} data-act="live-start" data-serve="us" onClick={() => start('us')}>We serve</button>
          <button className="bigbtn" style={{ background: 'var(--ink)', color: 'var(--bg)' }} data-act="live-start" data-serve="them" onClick={() => start('them')}>We receive</button></div>}
    </div>
  );
}

/** End a game now: a set with no rallies is dropped, a set cut short keeps its rallies (no winner). */
export function endGame(d: D, g: Game) {
  const last = g.sets[g.sets.length - 1];
  if (last && !last.final && !last.events.length) g.sets.pop();
  g.sets.forEach(x => { if (!x.final && x.events.length) x.final = { ...setScore(x) }; });
  g.winner = gameWinner(g); g.status = 'final';
  if (d.live && d.live.gameId === g.id) { d.ui.lastSet = d.live; d.live = null; d.ui.liveSub = null; d.ui.liveRot = null; }
  d.ui.liveSetup = null;
  gameSave(d);
}

/** Rendered last inside the live view: the engine's live-set override is only on while the live view's own tree renders. */
function EndLive() { RT.liveEff = null; return null; }

function Modal({ L, st, team, lim }: { L: Lineup; st: LiveSet; team: Team; lim: number }) {
  const { s, up } = useStore();
  const h = helpers(team, L), U = s.ui;
  const bg = (fn: (d: D) => void) => (e: React.MouseEvent) => { if (e.target === e.currentTarget) up(fn); };
  if (st.pending) return (
    <div className="sheet"><div className="panel subask" role="dialog" aria-modal="true" aria-label="Sub due">
      <div className="phead"><h2>Sub now?</h2></div>
      <p className="small" style={{ margin: '0 0 10px' }}>Rotation {st.r} · {st.subs} of {lim} subs used. Nothing changes unless you tap Make sub.</p>
      <div id="subPick" className="zrows">{st.pending.ev.map(e => <label key={e.k} className="tog" style={{ fontSize: 15, color: 'var(--ink)' }}><input type="checkbox" data-k={e.k} defaultChecked={!e.blocked} /> {h.nm(e.inId)} in for {h.nm(e.outId)} at {h.lblBase(st.lab[e.k])}{e.blocked && <> <span className="unc">she already played {e.tieName} · check to override</span></>}</label>)}</div>
      <div className="btnrow" style={{ marginTop: 14 }}>
        <button className="btn primary" data-act="sub-yes" onClick={() => {
          const picked = new Set([...document.querySelectorAll<HTMLInputElement>('#subPick input[data-k]')].filter(i => i.checked).map(i => +i.dataset.k!));
          up(d => { if (d.live) { withSubLog(d.live as LiveSet, setOfLive(d), () => liveSubAnswer(d.live as LiveSet, picked, teamOf(d) as Team)); if (gameOfLive(d)) gameSave(d); else liveSave(d); } });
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
  if (U.liveSub) return <PlayerModal L={L} st={st} team={team} lim={lim} />;
  return null;
}

/** Tap a player: log how the rally ended (point for us / for them), or sub her out. */
function PlayerModal({ L, st, team, lim }: { L: Lineup; st: LiveSet; team: Team; lim: number }) {
  const { s, up } = useStore();
  const h = helpers(team, L), U = s.ui.liveSub!, set = setOfLive(s), g = gameOfLive(s);
  const isLib = U.k < 0, id = isLib ? st.lib! : st.slots[U.k];
  const slotName = (k: number) => h.lblBase(L.order[k]);
  const close = (d: D) => { d.ui.liveSub = null; };
  const bg = (e: React.MouseEvent) => { if (e.target === e.currentTarget) up(close); };
  const save = (d: D) => { if (gameOfLive(d)) gameSave(d); else liveSave(d); };
  if (!id) return null;
  const pos = isLib ? h.lblBase((L.liberos || [])[0] || '') || 'L' : h.lblBase(st.lab[U.k]);
  const zone = isLib ? (ENG.court(liveLineup(L, st), st.r).libero || { zone: 0 }).zone : zoneOfSlot(U.k, st.r);
  const mine = set ? set.events.filter(e => e.playerId === id) : [];
  const kills = mine.filter(e => e.code === 'kill').length, errs = mine.filter(e => LOSS_CODES.includes(e.code)).length;
  const sub = (pid: string, override: boolean) => up(d => {
    if (!d.live) return;
    withSubLog(d.live as LiveSet, setOfLive(d), () => liveManualSub(d.live as LiveSet, U.k, pid, override, teamOf(d) as Team));
    d.ui.liveSub = null; save(d);
  });
  const rally = (code: string) => up(d => {
    const LL = curOf(d) as Lineup, gg = gameOfLive(d); if (!LL || !d.live) return;
    if (liveRally(LL, d.live as LiveSet, setOfLive(d), code, id, teamOf(d) as Team, gg ? gg.format.winBy : 2)) { d.ui.liveSub = null; save(d); }
  });
  if (U.block) {
    const bid = U.block, tie = st.tie[bid], cur = st.slots[U.k];
    return (
      <div className="sheet" onClick={bg}><div className="panel subask" role="dialog" aria-modal="true" aria-label="Sub not allowed">
        <div className="phead"><h2>Can’t sub {h.nm(bid)} here</h2></div>
        <p style={{ margin: '0 0 8px' }}>{h.nm(bid)} already played the <b>{slotName(tie)}</b> spot this set. A player who subs into a spot can only come back into that same spot for the rest of the set, so she can’t come in for {h.nm(cur)} at {pos}.</p>
        <p className="small" style={{ margin: '0 0 12px' }}>For an injury or another exceptional case, you can override. It’s logged and counts as a sub.</p>
        <div className="btnrow"><button className="btn danger" data-act="live-sub-override" onClick={() => sub(bid, true)}>Override (injury)</button><button className="btn" data-act="live-sub-back" onClick={() => up(d => { d.ui.liveSub!.block = null; })}>Back</button></div></div></div>
    );
  }
  const mate = st.partner && st.partner[id];
  const bench = isLib ? [] : h.pool().filter(p => !st.slots.includes(p.id) && p.id !== st.lib).sort((a, b) => (b.id === mate ? 1 : 0) - (a.id === mate ? 1 : 0));
  const wins = OUTCOMES.filter(o => o.to === 'us' && !o.team), losses = OUTCOMES.filter(o => o.to === 'them' && !o.team);
  const libFor = isLib ? (ENG.court(liveLineup(L, st), st.r).libero || { replaces: '' }).replaces : '';
  return (
    <div className="sheet pm-sheet" onClick={bg}><div className="panel pm" role="dialog" aria-modal="true" aria-label={`${h.nm(id)}: log the rally or sub`}>
      <div className="pm-head">
        <span className={`pm-jer${isLib ? ' lib' : ''}`}>{h.jer(id) || pos}</span>
        <div className="pm-who"><b>{h.full(id)}</b><span>{pos} · zone {zone || '–'}{g ? ` · ${kills} K · ${errs} err this set` : ''}</span></div>
        <button className="btn ghost pm-x" data-act="live-sub-close" aria-label="Close" onClick={() => up(close)}>✕</button></div>
      <div className="pm-subs">
        <div className="pm-lbl">Substitution <span className="mono">{st.subs}/{lim} subs</span></div>
        {isLib ? <p className="small" style={{ margin: 0 }}>Libero{libFor ? `, in for ${h.nm(libFor)}` : ''}. Libero swaps aren’t subs.</p>
          : bench.length ? <div className="pm-bench">{bench.map(p => {
            const tie = st.tie[p.id], ok = tie === undefined || tie === U.k;
            const note = [p.id === mate ? `subbed with ${h.nm(id)}` : '', tie === U.k && p.id !== id ? 'back into her spot' : '', ok ? '' : `played ${slotName(tie)} this set`].filter(Boolean).join(' · ');
            return <button key={p.id} className={`subopt pm-b${ok ? '' : ' no'}${p.id === mate ? ' pair' : ''}`} data-act={ok ? 'live-sub-pick' : 'live-sub-block'} data-id={p.id} title={note || 'on the bench'}
              onClick={() => ok ? sub(p.id, false) : up(d => { d.ui.liveSub!.block = p.id; })}><b>{h.jer(p.id) ? '#' + h.jer(p.id) + ' ' : ''}{h.nm(p.id)}</b></button>;
          })}</div> : <p className="small" style={{ margin: 0 }}>No one on the bench.</p>}
      </div>
      <div className="pm-grid">
        <div className="pm-col win"><div className="pm-lbl">Point for us <span>+1 us</span></div>
          <div className="pm-btns">{wins.map(o => <button key={o.code} className="pm-o win" data-act="stat" data-code={o.code} onClick={() => rally(o.code)}>{o.label}</button>)}</div></div>
        <div className="pm-col lose"><div className="pm-lbl">Point for them <span>+1 them</span></div>
          <div className={`pm-btns${losses.length > 8 ? ' two' : ''}`}>{losses.map(o => <button key={o.code} className="pm-o lose" data-act="stat" data-code={o.code} onClick={() => rally(o.code)}>{o.label}</button>)}</div></div>
      </div>
    </div></div>
  );
}

/** Rotation +/- in six cells, the rotation with the most points lost highlighted. */
export function RotStrip({ st }: { st: Stats }) {
  return <div className="rotstrip">{st.rotations.map(r => <div key={r.r} className={`rs${st.worst && st.worst.r === r.r ? ' worst' : ''}`}><i>R{r.r}</i><b className="mono">{r.net > 0 ? '+' : ''}{r.net}</b><span>{r.won}-{r.lost}</span></div>)}</div>;
}
export const worstLine = (st: Stats) => st.worst ? `Most points lost: Rotation ${st.worst.r} (${st.worst.lost} lost, ${st.worst.net > 0 ? '+' : ''}${st.worst.net})` : '';
const countList = (o: Record<string, number>, codes: string[]) => codes.filter(c => o[c]).map(c => <li key={c}><span>{labelOf(c)}</span><b className="mono">{o[c]}</b></li>);
export const EARN_CODES = [...WIN_CODES, 'opp_error', 'us_other'], GAVE_CODES = [...LOSS_CODES, 'opp_kill', 'them_other'];
const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

/** The set just ended: team-only quick review, then save (and start the next set) or undo the last point. */
function SetEndModal({ g, set, st, team, onUndo }: { g: Game; set: SetRec; st: LiveSet; team: Team; onUndo: () => void }) {
  const { up } = useStore();
  const h = helpers(team);
  const w = setWinner(st.us, st.them, set.target, g.format.winBy)!;
  const sw = setsWon(g); sw[w]++;
  const need = Math.floor(g.format.bestOf / 2) + 1, over = sw[w] >= need;
  const usName = team.liveName || h.shortName(), name = (x: 'us' | 'them') => x === 'us' ? usName : g.opponent;
  const hi = Math.max(st.us, st.them), lo = Math.min(st.us, st.them);
  const title = over ? `Game over · ${name(w)} wins ${Math.max(sw.us, sw.them)}-${Math.min(sw.us, sw.them)}` : `Set ${set.n} · ${name(w)} ${hi}-${lo}`;
  const S = forSet(set), placeholder = !g.opponent || g.opponent === 'Them';
  const saveSet = () => {
    const opp = (document.getElementById('gameOpp') as HTMLInputElement | null)?.value.trim();
    up(d => {
      const gg = gameOfLive(d), ss = setOfLive(d), lv = d.live; if (!gg || !ss || !lv) return;
      const ww = setWinner(lv.us, lv.them, ss.target, gg.format.winBy); if (!ww) return;
      ss.final = { us: lv.us, them: lv.them }; ss.winner = ww;
      const gw = gameWinner(gg);
      d.ui.lastSet = lv; d.live = null; d.ui.liveSetup = null; d.ui.liveSub = null; d.ui.liveRot = null;
      if (gw) {
        gg.winner = gw; gg.status = 'final'; if (opp) gg.opponent = opp;
        d.ui.view = 'games'; d.ui.game = { id: gg.id, f: 0 }; toast(d, 'Game saved');
      } else toast(d, `Set ${ss.n} saved. Set up set ${ss.n + 1}.`);
      gameSave(d);
    });
    window.scrollTo(0, 0);
  };
  return (
    <div className="sheet pm-sheet"><div className="panel pm setend" role="dialog" aria-modal="true" aria-label={over ? 'Game over' : 'Set complete'}>
      <div className="eyebrow">{over ? 'Game complete' : 'Set complete'}</div>
      <h2 className="se-title">{title}</h2>
      <div className="se-grid">
        <div><div className="pm-lbl">Points we earned <b className="mono">{sum(S.earned)}</b></div><ul className="se-list win">{countList(S.earned, EARN_CODES)}</ul></div>
        <div><div className="pm-lbl">Points we gave away <b className="mono">{sum(S.gave)}</b></div><ul className="se-list lose">{countList(S.gave, GAVE_CODES)}</ul></div>
      </div>
      <div className="se-pct"><span>Sideout <b className="mono">{S.sideout.pct === null ? '–' : S.sideout.pct + '%'}</b> <small>{S.sideout.won}/{S.sideout.n}</small></span>
        <span>Point-scoring <b className="mono">{S.pointScoring.pct === null ? '–' : S.pointScoring.pct + '%'}</b> <small>{S.pointScoring.won}/{S.pointScoring.n}</small></span></div>
      <div className="pm-lbl">Points +/- by rotation</div>
      <RotStrip st={S} />
      {S.worst && <p className="se-worst">{worstLine(S)}</p>}
      {over && placeholder && <label className="lbl2" style={{ marginTop: 6 }}>Opponent<input type="text" id="gameOpp" placeholder="Opponent name" defaultValue="" /></label>}
      <div className="se-btns">
        <button className="btn primary" data-act="set-save" onClick={saveSet}>{over ? 'Save game' : `Save set & start set ${set.n + 1}`}</button>
        <button className="btn" data-act="set-undo" onClick={onUndo}>Undo last point</button></div>
    </div></div>
  );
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
  const g = gameOfLive(s), set = setOfLive(s), over = !!g && setOver(st, set, g.format.winBy);
  const lim = team.subLimit || 15, dis = !!st.pending || over;
  const save = (d: D) => { if (gameOfLive(d)) gameSave(d); else liveSave(d); };
  const undo = () => up(d => { const cur = d.live; if (!cur) return; const nx = liveUndo(cur as LiveSet, setOfLive(d)); if (!nx) return; d.live = nx; save(d); });
  const libOn = !!st.lib && onCourtOf(L, st).onCourt.includes(st.lib);
  const usName = team.liveName || h.shortName();
  const nameEl = (side: 'us' | 'them') => s.ui.liveRename === side
    ? <NInput type="text" id={`liveName-${side}`} className="rename" value={side === 'us' ? usName : st.names.them} autoFocus onFocus={e => e.currentTarget.select()}
      onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
      onCommit={v => up(d => {
        const val = v.trim();
        if (side === 'us') { (teamOf(d) as Team).liveName = val || ''; saveTeam(d); }
        else if (d.live) { d.live.names.them = val || 'Them'; const gg = gameOfLive(d); if (gg) gg.opponent = d.live.names.them; save(d); }
        d.ui.liveRename = null;
      })} />
    : <button className="team tname" data-act="live-rename" title="Rename" onClick={() => up(d => { d.ui.liveRename = side; })}>{side === 'us' ? usName : st.names.them}<span className={`serve ${st.serving === side ? 'on' : ''}`} /></button>;
  // the big score buttons log a point with no detail; the player modal and the two team buttons log how it was won or lost
  const rally = (code: string) => up(d => {
    const LL = curOf(d) as Lineup, gg = gameOfLive(d); if (!LL || !d.live) return;
    if (liveRally(LL, d.live as LiveSet, setOfLive(d), code, null, teamOf(d) as Team, gg ? gg.format.winBy : 2)) save(d);
  });
  const point = (us: boolean) => rally(us ? 'us_other' : 'them_other');
  const iss = ENG.callCheck(E, st.r, team, rot);
  const baseCell = (z: number) => {
    const k = slotInZone(z, st.r), id = st.slots[k], isSet = (L.setters || []).includes(st.lab[k]);
    return <button key={z} className={`pzc bcell${isSet ? ' set' : ' ' + h.roleCls(L, id)}${z === 1 && st.serving === 'us' ? ' srv' : ''}`} data-act="live-sub" data-k={k} disabled={dis}
      aria-label={`Zone ${z}: ${h.nm(id)}, ${h.lblBase(st.lab[k])}. Tap to log a point or sub`} onClick={() => up(d => { d.ui.liveSub = { k }; })}><i>{z}</i><b>{h.jer(id) || h.nm(id)}</b><span>{h.lblBase(st.lab[k])} · {h.nm(id)}</span></button>;
  };
  return <>
    <div className="two"><div className="card live-score" ref={scoreRef}>
      {g && set && <div className="eyebrow setline">Set {set.n} · to {set.target} · sets {setsWon(g).us}-{setsWon(g).them} vs {g.opponent}</div>}
      <div className="score"><div>{nameEl('us')}<button className="pts ptbtn us" data-act="pt-us" disabled={dis} aria-label="Point for us" onClick={() => point(true)}>{st.us}</button></div>
        <div><button className="num rotbtn" data-act="live-rot" disabled={dis} aria-label="Change rotation" onClick={() => up(d => { if (d.live) d.ui.liveRot = { r: d.live.r, serving: d.live.serving }; })}>{st.r}</button><div className="small" style={{ marginTop: 4 }}>rotation</div></div>
        <div>{nameEl('them')}<button className="pts ptbtn them" data-act="pt-them" disabled={dis} aria-label="Point for them" onClick={() => point(false)}>{st.them}</button></div></div>
      {st.subs >= lim - 2 && <div className="alert" style={{ marginTop: 8, background: 'var(--err-soft)', color: 'var(--err)' }}>{st.subs >= lim ? 'Sub limit reached.' : `${lim - st.subs} subs left this set.`}</div>}
      <div className="btnrow" style={{ marginTop: 10 }}>
        <button className="btn" data-act="undo" disabled={!st.hist.length} onClick={undo}>Undo</button>
        <button className="btn ghost danger" data-act="live-reset" onClick={() => {
          if (!confirm(g ? `End the game vs ${g.opponent}? It’s saved with the sets played so far.` : 'End this set?')) return;
          up(d => { const gg = gameOfLive(d); if (gg) { endGame(d, gg); return; } d.ui.lastSet = d.live; d.live = null; d.ui.liveSetup = null; d.ui.liveSub = null; d.ui.liveRot = null; liveSave(d); });
        }}>{g ? 'End game' : 'New set'}</button>
        <span style={{ marginLeft: 'auto' }} className="pill neutral mono">Subs {st.subs} / {lim}</span></div>
      <div className="teambtns">
        <button className="btn tb us" data-act="opp-error" disabled={dis} onClick={() => rally('opp_error')}>Their error <small>+1 us</small></button>
        <button className="btn tb them" data-act="opp-kill" disabled={dis} onClick={() => rally('opp_kill')}>Their kill (untouched) <small>+1 them</small></button></div>
      <div className="sec"><div className="basebox"><h3>Base · R{st.r} <span className="small" style={{ textTransform: 'none', letterSpacing: 0, fontWeight: 500 }}>tap a player to log a point or sub</span></h3><div className="pznet">Net</div><div className="pzcourt">{[4, 3, 2, 5, 6, 1].map(baseCell)}</div>
        {st.lib && <button className="libchip" data-act="live-lib" disabled={dis || !libOn} onClick={() => up(d => { d.ui.liveSub = { k: -1 }; })}>
          <b>L {h.jer(st.lib) ? '#' + h.jer(st.lib) : ''}</b> {h.nm(st.lib)} <span>{libOn && c.libero ? `in for ${h.nm(c.libero.replaces)}` : 'off court this rotation'}</span></button>}</div></div>
      {set && set.events.length > 0 && <div className="sec lastpts"><h3>Last points</h3><ol>{set.events.slice(-5).reverse().map(e => <li key={e.i} className={e.pointTo}>
        <b className="mono">{e.scoreAfter.us}-{e.scoreAfter.them}</b><span>{e.playerId ? `${h.jer(e.playerId) ? '#' + h.jer(e.playerId) + ' ' : ''}${h.nm(e.playerId)} · ` : ''}{labelOf(e.code)}</span><i>{OUT[e.code] && OUT[e.code].to === 'us' ? '+1 us' : '+1 them'}</i></li>)}</ol></div>}</div>
      <div className="card"><div className="eyebrow">{st.serving === 'us' ? `${h.nm(c.libero && c.libero.zone === 1 ? c.libero.replaces : c.zones[1])} serving · receive formation if we lose the rally` : `Serve receive · rotation ${st.r}`} · {L.system}</div>
        <div style={{ marginTop: 8 }}><Court L={E} r={st.r} h={h} issues={iss} /></div><FrontRowList L={E} r={st.r} calls={rot.calls} issues={iss} h={h} />
        {c.libero && <p className="small" style={{ margin: '8px 4px 0', textAlign: 'center' }}>{h.nm(c.libero.id)} is in for {h.nm(c.libero.replaces)}.</p>}</div></div>
    <div className="card livelog"><PlansBox plans={st.plans} ctx="live" team={team} /><div className="sec"><h3>Log</h3><ol className="log">{st.log.slice(0, 60).map((l, i) => <li key={st.log.length - i}>{l}</li>)}</ol></div></div>
    {over && g && set ? <SetEndModal g={g} set={set} st={st} team={team} onUndo={undo} /> : <Modal L={L} st={st} team={team} lim={lim} />}
    <EndLive />
  </>;
}

export function LiveView() {
  const { s, up } = useStore();
  const L = curOf(s) as Lineup | null, team = teamOf(s) as Team;
  if (!L) return (
    <div className="card"><div className="eyebrow">Live set</div>
      <h2 style={{ fontFamily: 'var(--display)', fontSize: 24, margin: '6px 0 4px' }}>Make a lineup first</h2>
      <p className="small" style={{ margin: '0 0 12px' }}>A set starts from one of this team’s lineups, and {team.name} doesn’t have one yet.</p>
      <button className="btn primary" data-act="live-new-lineup" onClick={() => up(d => startLineupDlg(d, 'new'))}>+ New lineup</button></div>
  );
  const st = s.live && s.live.lu === L.id ? s.live as LiveSet : null;
  return st ? <Live L={L} team={team} st0={st} /> : <Setup L={L} team={team} />;
}
