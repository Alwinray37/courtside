/* Roster: players, positions, jersey numbers. */
import { useRef } from 'react';
import { lineupsOf, saveTeam, teamOf, toast, useStore, type D } from '../store';
import { PASTE_EXAMPLE, ROLES } from '../lib/constants';
import { helpers } from '../lib/helpers';
import { assignIds, parseRoster } from '../lib/teams';
import { NInput } from '../components/NInput';
import type { Player } from '../../domain/types';

/** The (draft) list players are edited in: the real roster when the team has one, else its players. */
const poolD = (d: D): Player[] => { const t = teamOf(d)!; return t.roster || t.players; };
const playerD = (d: D, id: string) => poolD(d).find(p => p.id === id) || teamOf(d)!.players.find(p => p.id === id);

export function RosterView() {
  const { s, up } = useStore();
  const team = teamOf(s)!, h = helpers(team), isR = !!team.roster, PL = h.pool();
  const firstRef = useRef<HTMLInputElement>(null), lastRef = useRef<HTMLInputElement>(null), pasteRef = useRef<HTMLTextAreaElement>(null);
  const used = isR ? new Set<string>() : new Set(lineupsOf(s).flatMap(L => L.order.concat((L.swaps || []).map(x => x.sub), (L.subs || []).map(x => x.in), L.liberos || [])));
  const need = PL.filter(p => !p.roles.length).length;
  const setField = (id: string, f: keyof Player, v: string | boolean) => up(d => { const p = playerD(d, id); if (p) { (p as unknown as Record<string, unknown>)[f] = v; saveTeam(d); } });
  return (<>
    {need > 0 && <div className="alert warn" style={{ marginBottom: 12 }}><span><b>{need} player{need > 1 ? 's need' : ' needs'} a position.</b> Tap S, OH, M, OPP, L or DS on each card. Lineups and set suggestions need these.</span></div>}
    <p className="small" style={{ margin: '-4px 0 14px' }}>Players aren’t tied to a spot. Lineups use position tokens (S, OH1, MB1…) and you choose who plays each one when you start a live set. Jersey numbers (or initials, if a player has no number) show on the live set tokens.</p>
    <div className="roster">{PL.map(p => (
      <div key={p.id} className="pc" data-pid={p.id}>
        <div className="hd"><span className={`chipi ${isR ? '' : p.roles.includes('S') ? 's' : p.roles.includes('L') ? 'l' : h.roleCls(null, p.id)}`}>{isR ? h.jer(p.id) : h.lbl(p.id)}</span>
          <div><b>{p.first} {p.last}</b><small>{isR ? (p.jersey ? 'Jersey ' + h.jer(p.id) : 'No number yet, token shows initials') : used.has(p.id) ? 'In a saved lineup' : 'Not in a lineup yet'}{p.roles.length ? '' : <> · <span style={{ color: 'var(--warn)' }}>needs a position</span></>}</small></div>
          {!used.has(p.id) && <button className="btn ghost danger" style={{ marginLeft: 'auto' }} data-act="rm-player" onClick={() => up(d => {
            const t = teamOf(d)!; if (t.roster) t.roster = t.roster.filter(x => x.id !== p.id); else t.players = t.players.filter(x => x.id !== p.id);
            saveTeam(d); toast(d, 'Player removed');
          })}>Remove</button>}</div>
        <div className="row2"><label className="lbl2">First<NInput type="text" data-pf="first" value={p.first} onCommit={v => setField(p.id, 'first', v)} /></label>
          <label className="lbl2">Last<NInput type="text" data-pf="last" value={p.last} onCommit={v => setField(p.id, 'last', v)} /></label></div>
        <div className="f3" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
          <label>Jersey<NInput type="text" data-pf="jersey" value={p.jersey || ''} placeholder="#" onCommit={v => setField(p.id, 'jersey', v)} /></label>
          <label>Height<NInput type="text" data-pf="height" value={p.height || ''} placeholder={'5\'8"'} onCommit={v => setField(p.id, 'height', v)} /></label></div>
        <div className="roles" aria-label="Positions">{ROLES.map(r => <button key={r} className="rchip" aria-pressed={p.roles.includes(r)} data-role={r} onClick={() => up(d => {
          const q = playerD(d, p.id); if (!q) return; q.roles = q.roles.includes(r) ? q.roles.filter(x => x !== r) : q.roles.concat(r); saveTeam(d);
        })}>{r}</button>)}</div>
      </div>
    ))}
      <div className="pc" style={{ alignContent: 'start' }}><b style={{ fontFamily: 'var(--display)', fontSize: 20 }}>Add a player</b>
        <div className="row2"><input type="text" id="npFirst" placeholder="First" ref={firstRef} /><input type="text" id="npLast" placeholder="Last" ref={lastRef} /></div>
        <button className="btn primary" data-act="add-player" onClick={() => {
          const f = (firstRef.current!.value || '').trim(), l = (lastRef.current!.value || '').trim();
          up(d => {
            if (!f) { toast(d, 'Add a first name'); return; }
            const pool = poolD(d);
            let id = (f[0] + (l[0] || f[1] || 'X')).toUpperCase(), n = 2; while (pool.some(p => p.id === id)) id = (f[0] + (l[0] || '') + n++).toUpperCase();
            pool.push({ id, first: f, last: l, roles: [], backRow: false, passer: false, jersey: '', height: '', hand: 'R', notes: '', calls: [] }); saveTeam(d);
          });
          if (f) { firstRef.current!.value = ''; lastRef.current!.value = ''; }
        }}>Add to roster</button>
        <details className="pastebox"><summary>Paste several players</summary><textarea id="pasteMore" rows={5} placeholder={PASTE_EXAMPLE} ref={pasteRef} />
          <button className="btn" data-act="paste-more" onClick={() => {
            const { players } = parseRoster(pasteRef.current ? pasteRef.current.value : '');
            up(d => {
              if (!players.length) { toast(d, 'No players found. One player per line.'); return; }
              const pool = poolD(d); assignIds(players, pool.map(p => p.id)); pool.push(...players); saveTeam(d); toast(d, `Added ${players.length} player${players.length > 1 ? 's' : ''}`);
            });
            if (players.length && pasteRef.current) pasteRef.current.value = '';
          }}>Add these players</button></details></div>
    </div>
  </>);
}
