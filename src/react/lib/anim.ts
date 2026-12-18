/* Animated combo: start spots, routes and tempo. The model is pure; drawFrame moves the SVG elements directly
   each animation frame (by id), as the legacy app did. Ported from the legacy app.js. */
import { ENG, type Evaluation } from '../../engine';
import type { Lineup, Pt, SetCall, Team } from '../../domain/types';
import { TEMPO, hOf } from './constants';
import { helpers, isF, spotted, SXT } from './helpers';

export const T_PASS = 0.35, T_SET = 1.1;
export const AX = (x: number) => 22 + x * 276, AY = (y: number) => 76 + y * 200;     // court → svg

export interface Anim {
  k: string; model: Model | null; t: number; playing: boolean; speed: number; feature: number; cycle: boolean;
  raf: number | null; last: number; fresh?: boolean; featId?: string | null; serve?: number; changed?: string;
}
const mkAnim = (k: string): Anim => ({ k, model: null, t: 0, playing: true, speed: 1, feature: 0, cycle: true, raf: null, last: 0 });
/** The two players: the rotation's current combo (top) and the option being browsed (opt). Kept across renders, like the legacy app. */
export const anims: Record<'top' | 'opt', Anim> = { top: mkAnim('top'), opt: mkAnim('opt') };
anims.top.playing = false; anims.top.fresh = true;

const ease = (u: number) => u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
const accel = (u: number) => u * u;
function hitTimeOf(g: SetCall) {
  if (g.row === 'B') return T_SET + (g.tempo === 1 ? 0.5 : 0.75);
  return T_SET + (g.tempo === 1 ? 0.28 : g.tempo === 2 ? 0.62 : 1.05);
}

export interface MP {
  id: string; kind: 'setter' | 'still' | 'hitter'; p0: Pt; p1?: Pt; p2?: Pt; g?: SetCall; tGo?: number; tA?: number; tHit?: number;
  cov?: Pt; covPath?: Pt[]; passer?: boolean; read?: { label?: string; why?: string }; route?: number;
  segs?: [Pt, Pt][]; backLanes?: number[]; libMid?: MP | null; covMode?: string; isLib?: boolean; _paths?: Record<string, Pt[]>;
}
export interface Model {
  L: Lineup; r: number; team: Team; players: MP[]; hitters: MP[]; passers: string[]; showGo: string | null; mover: string | null;
  lib: MP | null; coverers: MP[]; covLanes: { id: string; lib: boolean }[]; setter: string | null; T: number; T0: number; read: Evaluation['read'];
}

const T_COV = T_PASS * 0.8;
const lerp = (a: Pt, b: Pt, k: number): Pt => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
function covAt(p: MP, t: number): Pt { if (!p.cov || t <= 0) return p.p0; const k = ease(Math.min(1, t / T_COV)); return p.covPath ? alongPath(p.covPath, k) : lerp(p.p0, p.cov, k); }
/* ---------- paths that never cross a back-row hitter's route (libero, DS) ---------- */
function routeSegs(players: MP[]) { const segs: [Pt, Pt][] = []; players.forEach(p => { if (p.kind === 'hitter' && p.g!.row === 'B') { const s0 = p.cov || p.p0; segs.push([s0, p.p1!], [p.p1!, p.p2!], [p.p2!, [p.p2![0], 0.03]]); } }); return segs; }   // her route plus the lane in front of her to the net
function segDist(q: Pt, a: Pt, b: Pt) { const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy; let u = L2 ? ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / L2 : 0; u = Math.max(0, Math.min(1, u)); return Math.hypot(q[0] - a[0] - u * dx, q[1] - a[1] - u * dy); }
function pathClear(pts: Pt[], segs: [Pt, Pt][], ex?: Pt) {
  ex = ex || pts[0];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], c = pts[i], n = Math.max(2, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / 0.01));
    for (let k = 0; k <= n; k++) { const q = lerp(a, c, k / n); if (Math.hypot(q[0] - ex[0], q[1] - ex[1]) < 0.07) continue; if (segs.some(([s, e]) => segDist(q, s, e) < 0.05)) return false; }
  }
  return true;
}
function planPath(s: Pt, f: Pt, segs: [Pt, Pt][]): Pt[] {
  if (!segs.length) return [s, f];
  const side = (d: number): Pt => [Math.min(0.95, Math.max(0.05, s[0] + d)), s[1]];
  const cands: Pt[][] = [[s, f], [s, [s[0], 0.28], [f[0], 0.28], f], [s, [f[0], s[1]], f], [s, [s[0], f[1]], f]];
  [0.08, -0.08, 0.14, -0.14].forEach(d => { const q = side(d); cands.push([s, q, f], [s, q, [q[0], 0.28], [f[0], 0.28], f]); });   // step out of a lane first
  cands.push([s, [s[0], 0.97], [f[0], 0.97], f]);
  return cands.find(c => pathClear(c, segs)) || gridPath(s, f, segs) || cands[1];
}
// fallback: shortest way around on a grid, then straightened
function gridPath(s: Pt, f: Pt, segs: [Pt, Pt][]): Pt[] | null {
  const N = 50, cell = (v: number) => Math.max(0, Math.min(N - 1, Math.round(v * (N - 1)))), pt = (i: number, j: number): Pt => [i / (N - 1), j / (N - 1)];
  const free = (i: number, j: number) => { const q = pt(i, j); if (Math.hypot(q[0] - s[0], q[1] - s[1]) < 0.07 || Math.hypot(q[0] - f[0], q[1] - f[1]) < 0.03) return true; return !segs.some(([a, c]) => segDist(q, a, c) < 0.055); };
  const si = cell(s[0]), sj = cell(s[1]), fi = cell(f[0]), fj = cell(f[1]), key = (i: number, j: number) => i * N + j;
  const prev = new Map<number, number>([[key(si, sj), -1]]), q: [number, number][] = [[si, sj]];
  for (let hh = 0; hh < q.length; hh++) {
    const [i, j] = q[hh]; if (i === fi && j === fj) break;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const a = i + di, c = j + dj; if (a < 0 || c < 0 || a >= N || c >= N || prev.has(key(a, c)) || !free(a, c)) continue;
      prev.set(key(a, c), key(i, j)); q.push([a, c]);
    }
  }
  if (!prev.has(key(fi, fj))) return null;
  const raw: Pt[] = []; for (let k = key(fi, fj); k !== -1; k = prev.get(k)!) raw.unshift(pt(Math.floor(k / N), k % N));
  raw[0] = s; raw[raw.length - 1] = f;
  const out: Pt[] = [s]; let i = 0;
  while (i < raw.length - 1) { let j = raw.length - 1; while (j > i + 1 && !pathClear([raw[i], raw[j]], segs, s)) j--; out.push(raw[j]); i = j; }
  return out;
}
function alongPath(pts: Pt[], u: number): Pt {
  const lens: number[] = []; let tot = 0; for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); lens.push(d); tot += d; }
  if (!tot) return pts[0].slice() as Pt; let d = u * tot;
  for (let i = 0; i < lens.length; i++) { if (d <= lens[i] || i === lens.length - 1) return lerp(pts[i], pts[i + 1], lens[i] ? Math.min(1, d / lens[i]) : 1); d -= lens[i]; }
  return pts[pts.length - 1].slice() as Pt;
}

export function buildModel(L: Lineup, r: number, team: Team, calls: Record<string, string>, ev: Pick<Evaluation, 'read'>, spotsOverride?: Record<string, Pt>): Model {
  const rot = spotted(L, r), c = ENG.court(L, r), G = (code: string) => team.glossary.find(g => g.code === code), P = helpers(team, L).P;
  const sx = SXT(team);
  const spots = spotsOverride || rot.spots;
  const hitters = Object.entries(calls).map(([id, code]) => ({ id, g: G(code)! })).filter(h => h.g && c.zoneOf[h.id] !== undefined && spots[h.id])
    .sort((p, q) => (p.g.row === q.g.row ? p.g.x - q.g.x : p.g.row === 'F' ? -1 : 1));
  const on = Object.values(c.zones).filter(id => spots[id]);
  const passers = ENG.passersOf(L, r, team, rot).filter(id => spots[id]), showGo = ENG.srOpts(L, r, rot).showGo;
  // show & go: once she leaves, the real passers re-split the court so her lane is covered (the one next to her slides over most)
  const cov: Record<string, Pt> = {};
  if (showGo && spots[showGo]) {
    const line = passers.filter(id => spots[id]).sort((a, b) => spots[a][0] - spots[b][0]), n = line.length;
    line.forEach((id, k) => { const x = (k + 0.5) / n; if (Math.abs(x - spots[id][0]) > 0.02) cov[id] = [x, spots[id][1]]; });
  }
  const players: MP[] = on.map(id => {
    const h = hitters.find(x => x.id === id), p0 = spots[id];
    if (id === c.setter) return { id, kind: 'setter', p0, p2: [sx, 0.07], tGo: 0, tHit: 0.85 };
    if (!h) return { id, kind: 'still', p0, cov: cov[id], passer: passers.includes(id) };
    const tHit = hitTimeOf(h.g), p1 = ENG.approachStart(h.g), p2: Pt = [h.g.x, h.g.row === 'F' ? 0.05 : 0.4];
    const dApp = h.g.tempo === 1 ? 0.42 : 0.55;
    const tGo = passers.includes(id) ? T_PASS + 0.05 : id === showGo ? 0 : 0.12;   // passers hold until the ball is passed; show & go leaves on the serve
    return { id, kind: 'hitter', g: h.g, p0, cov: cov[id], p1, p2, tHit, tA: Math.max(tGo + 0.15, tHit - dApp), tGo, passer: passers.includes(id), read: (ev.read.per[id] || {}), route: ENG.routeM(p0, h.g) };
  });
  const T = Math.max(...players.map(p => p.tHit || 0)) + 1.1;
  // before the serve, everyone holds the receive formation; longer when someone shows pass then goes
  const T0 = showGo ? 0.9 : 0.3;
  // libero coverage after the pass: shadow the middle's route (default), the hitter getting the set, or stay home
  const segs = routeSegs(players), isDef = (id: string) => (c.libero && c.libero.id === id) || P(id).roles.includes('DS') || (L.subs || []).some(s => s.in === id);
  const onRoute = (q: Pt) => segs.some(([s0, s1]) => segDist(q, s0, s1) < 0.07);
  players.forEach(p => {
    if (!p.cov || !isDef(p.id) || p.kind === 'hitter') return;
    if (onRoute(p.cov)) { for (let d = 0.01; d <= 0.3; d += 0.01) { const cv = p.cov; const a: Pt = [cv[0] + d, cv[1]], z: Pt = [cv[0] - d, cv[1]]; const ok = [a, z].filter(q => q[0] >= 0.05 && q[0] <= 0.95 && !onRoute(q)).sort((u, v) => Math.abs(u[0] - p.p0[0]) - Math.abs(v[0] - p.p0[0]))[0]; if (ok) { p.cov = ok; break; } } }
    let pth = planPath(p.p0, p.cov, segs);
    if (!pathClear(pth, segs)) {
      const dir = Math.sign(p.p0[0] - p.cov[0]);
      for (let x = p.cov[0]; Math.sign(p.p0[0] - x) === dir; x += dir * 0.01) { const q: Pt = [x, p.cov[1]]; if (!onRoute(q) && pathClear([p.p0, q], segs)) { p.cov = q; pth = [p.p0, q]; break; } }
      if (!pathClear(pth, segs)) { p.cov = p.p0.slice() as Pt; pth = [p.p0, p.p0]; }
    }
    if (pth.length > 2) p.covPath = pth;
  });
  // coverage after the pass: the libero and any DS each cover a hitter (the middle, whoever gets the set, or one named hitter)
  const hs = players.filter(p => p.kind === 'hitter');
  const mid = hs.find(h => h.id === ev.read.quickId && h.g!.row === 'F') || hs.find(h => h.g!.row === 'F' && P(h.id).roles.includes('M')) || hs.find(h => h.g!.row === 'F' && h.g!.tempo === 1) || null;
  const libId = c.libero && c.libero.id;
  const coverers = players.filter(p => p.kind === 'still' && p.id !== c.setter && !isF(c.zoneOf[p.id]) && (p.id === libId || isDef(p.id)));
  coverers.forEach(p => {
    p.segs = segs; p.backLanes = hs.filter(h => h.g!.row === 'B').map(h => h.g!.x); p.libMid = mid;
    p.covMode = team.coverMode === 'quick' && p.id === libId ? 'mb' : 'set';   // coach's choice: libero on the quick, or everyone behind the set
    p.isLib = p.id === libId;
  });
  const covLanes = coverers.map(p => ({ id: p.id, lib: !!p.isLib }));
  const lp = libId ? players.find(p => p.id === libId) : null;
  const mover = Object.keys(cov).sort((a, b) => Math.abs(cov[b][0] - spots[b][0]) - Math.abs(cov[a][0] - spots[a][0]))[0] || null;
  const serveOrder = mover ? [mover].concat(passers.filter(x => x !== mover)) : passers;     // first serve goes to the lane she just covered
  return { L, r, team, players, hitters: players.filter(p => p.kind === 'hitter'), passers: serveOrder, showGo, mover, lib: lp || null, coverers, covLanes, setter: c.setter, T, T0, read: ev.read };
}

// where the libero is at time t when she covers hitter H: a step behind H's route, clear of back-row approach lanes
const coverDx = (k: number) => k === 0 ? 0 : (k % 2 ? 0.11 : -0.11) * Math.ceil(k / 2);     // two players covering one hitter stand side by side
function coverTarget(p: MP, m: Model, f: MP | null) { if (p.covMode === 'home') return null; if (p.covMode === 'set') return f; if (p.covMode === 'mb') return p.libMid || f; return m.hitters.find(h => h.id === p.covMode) || f; }
function libFinal(p: MP, H: MP, dx = 0): Pt {
  const iv = (p.backLanes || []).map(bx => [bx - 0.14, bx + 0.14]), inside = (v: number) => iv.some(([a, c]) => v > a && v < c);
  const bx = Math.min(0.95, Math.max(0.05, H.p2![0]));
  let fx = bx + dx; if (fx > 0.95 || fx < 0.05) fx = bx - dx;          // near an antenna, stand on the inside instead
  if (inside(fx)) { const cands = iv.flatMap(([a, c]) => [a, c]).filter(v => !inside(v) && v >= 0.05 && v <= 0.95); if (cands.length) fx = cands.sort((u, v) => Math.abs(u - fx) - Math.abs(v - fx))[0]; }
  return [fx, 0.3];                                                         // just behind the 10-ft line, behind her hitter
}
function libPath(p: MP, H: MP, dx = 0): Pt[] {
  p._paths = p._paths || {}; const k = H.id + '|' + dx;
  if (!p._paths[k]) {
    const t0 = T_PASS + 0.05, s = covAt(p, t0), segs = p.segs || [], f = libFinal(p, H, dx);
    // if back-row lanes wall off that spot, use the closest spot she can reach without crossing one
    const xs = [f[0]].concat((p.backLanes || []).flatMap(bx => [bx - 0.14, bx + 0.14, bx - 0.2, bx + 0.2]), [0.05, 0.95, s[0]]).filter(x => x >= 0.05 && x <= 0.95).sort((a, b) => Math.abs(a - f[0]) - Math.abs(b - f[0]));
    let best: Pt[] | null = null;
    for (const x of xs) { const pth = planPath(s, [x, f[1]], segs); if (pathClear(pth, segs)) { best = pth; break; } }
    p._paths[k] = best || [s, s];
  }
  return p._paths[k];
}
function libAt(p: MP, t: number, H: MP | null, dx = 0): Pt {
  const t0 = T_PASS + 0.05;
  if (!H || t <= t0) return covAt(p, t);
  return alongPath(libPath(p, H, dx), ease(Math.min(1, (t - t0) / Math.max(0.2, H.tHit! + 0.1 - t0))));
}
function posAt(p: MP, t: number): Pt {
  if (p.kind === 'still') return covAt(p, t);
  if (p.kind === 'setter') { const u = Math.min(1, Math.max(0, t / p.tHit!)); const k = ease(u); return [p.p0[0] + (p.p2![0] - p.p0[0]) * k, p.p0[1] + (p.p2![1] - p.p0[1]) * k]; }
  if (t <= p.tGo!) return covAt(p, t);
  const s0 = p.cov || p.p0;
  if (t <= p.tA!) { const k = ease((t - p.tGo!) / (p.tA! - p.tGo!)); return lerp(s0, p.p1!, k); }
  if (t <= p.tHit!) { const k = accel((t - p.tA!) / (p.tHit! - p.tA!)); return [p.p1![0] + (p.p2![0] - p.p1![0]) * k, p.p1![1] + (p.p2![1] - p.p1![1]) * k]; }
  return p.p2!;
}
export function featureHitter(m: Model, A: Anim): MP | null {
  if (A.featId) { const h = m.hitters.find(x => x.id === A.featId); if (h) return h; }
  return m.hitters.length ? m.hitters[((A.feature % m.hitters.length) + m.hitters.length) % m.hitters.length] : null;
}
function ballAt(m: Model, t: number, A: Anim) {
  const f = featureHitter(m, A); if (!f) return null;
  if (t < 0) return { x: AX(0.5), y: 2, lift: 0 };                 // in the server's hand
  const rid = m.passers.length ? m.passers[(A.serve || 0) % m.passers.length] : null;
  const pas = m.players.find(p => p.id === rid), pp = pas ? posAt(pas, T_PASS) : [0.5, 0.7] as Pt;
  const tgt: Pt = [SXT(m.team), 0.07];
  const arc = (a: Pt, b: Pt, u: number, hpx: number) => ({ x: AX(a[0] + (b[0] - a[0]) * u), y: AY(a[1] + (b[1] - a[1]) * u), lift: Math.sin(Math.PI * u) * hpx });
  if (t < T_PASS) { const u = t / T_PASS; return { x: AX(0.5) + (AX(pp[0]) - AX(0.5)) * u, y: 0 + (AY(pp[1]) - 0) * u, lift: Math.sin(Math.PI * u) * 10 }; }
  if (t < T_SET) return arc(pp, tgt, (t - T_PASS) / (T_SET - T_PASS), 34);
  if (t < f.tHit!) return arc(tgt, f.p2!, (t - T_SET) / (f.tHit! - T_SET), 6 + hOf(f.g!) * 9);
  const u = Math.min(1, (t - f.tHit!) / 0.25), land = [f.p2![0] + (0.5 - f.p2![0]) * 0.15, -0.28];
  return u >= 1 ? null : { x: AX(f.p2![0] + (land[0] - f.p2![0]) * u), y: AY(f.p2![1] + (land[1] - f.p2![1]) * u), lift: 0 };
}
function blockAt(m: Model, t: number, i: number, A: Anim) {
  const home = [0.18, SXT(m.team), 0.82][i];
  const q = m.read.quickId ? m.hitters.find(h => h.id === m.read.quickId) : undefined, f = featureHitter(m, A);
  const lane = (x: number) => x < 0.42 ? 0 : x > 0.62 ? 2 : 1;
  let to = home, when = T_SET + 0.6;
  const sl = m.read.slideId ? m.hitters.find(h => h.id === m.read.slideId) : undefined;
  // their outside blocker mirrors the slide along the net; their middle stays just inside her unless a middle quick holds her
  const ohX = (tt: number) => Math.min(0.95, Math.max(0.45, posAt(sl!, tt)[0]));
  const s0 = sl ? Math.max(T_PASS, sl.tGo!) : 0;
  if (sl && i === 2) { if (t <= s0) return home; const u = Math.min(1, (t - s0) / 0.35); return home + (ohX(t) - home) * ease(u); }
  if (sl && i === 1 && !q) { if (t <= s0) return home; const u = Math.min(1, (t - s0) / 0.35); return home + (Math.min(home + 0.2, Math.max(0.3, ohX(t) - 0.14)) - home) * ease(u); }
  if (i === 1) { if (q) { to = q.g!.x; when = q.tHit!; } else if (f) { to = (f.g!.x + home) / 2; when = f.tHit! + 0.15; } }
  else { const h = m.hitters.find(x => x.g!.row === 'F' && lane(x.g!.x) === i && x !== q); if (h) { to = Math.min(0.92, Math.max(0.08, h.g!.x)); when = h.tHit!; } }
  const start = T_SET - 0.05; if (t <= start) return home;
  const u = Math.min(1, (t - start) / Math.max(0.1, when - start));
  return home + (to - home) * ease(u);
}

export function drawFrame(A: Anim) {
  const m = A.model, K = A.k, $id = (s: string) => document.getElementById(K + s) as (HTMLElement & SVGElement & { _k?: string; _len?: number }) | null;
  if (!m || !$id('-svg')) return;
  const h = helpers(m.team, m.L), nm = h.nm;
  const t = A.t - (m.T0 || 0), f = featureHitter(m, A);
  const covNow = new Map<MP, { H: MP; dx: number }>(), seen: Record<string, number> = {};
  (m.coverers || []).forEach(p => {
    const H = coverTarget(p, m, f); if (!H) return;
    const k = seen[H.id] = (seen[H.id] === undefined ? 0 : seen[H.id] + 1); covNow.set(p, { H, dx: coverDx(k) });
    const ln = $id('-cl-' + p.id);
    if (ln) { const key = H.id + '|' + coverDx(k); if (ln._k !== key) { ln._k = key; ln.setAttribute('points', libPath(p, H, coverDx(k)).map(q => `${AX(q[0]).toFixed(1)},${AY(q[1]).toFixed(1)}`).join(' ')); } }
  });
  m.players.forEach(p => {
    const g = $id('-p-' + p.id); if (!g) return;
    g.classList.toggle('showing', p.id === m.showGo && t < 0.05);
    const cv = covNow.get(p), pos = cv ? libAt(p, t, cv.H, cv.dx) : posAt(p, t);
    g.setAttribute('transform', `translate(${AX(pos[0]).toFixed(1)},${AY(pos[1]).toFixed(1)})`);
    if (p.kind === 'hitter') {
      const tr = $id('-tr-' + p.id) as unknown as (SVGPathElement & { _len?: number }) | null;
      if (tr) { const len = tr._len || (tr._len = tr.getTotalLength()); const u = t <= p.tGo! ? 0 : Math.min(1, (t - p.tGo!) / (p.tHit! - p.tGo!)); tr.style.strokeDasharray = `${len}`; tr.style.strokeDashoffset = `${len * (1 - u)}`; }
      const lab = $id('-l-' + p.id); if (lab) lab.setAttribute('opacity', t >= p.tHit! ? '1' : '0');
      g.classList.toggle('feat', f === p);
    }
  });
  [0, 1, 2].forEach(i => { const b = $id('-b-' + i); if (b) b.setAttribute('transform', `translate(${AX(blockAt(m, t, i, A)).toFixed(1)},38)`); });
  const ball = ballAt(m, t, A), bg = $id('-ball');
  if (bg) {
    bg.style.display = ball ? '' : 'none';
    if (ball) { $id('-shadow')!.setAttribute('cx', String(ball.x)); $id('-shadow')!.setAttribute('cy', String(ball.y + 3)); const bc = $id('-bc')!; bc.setAttribute('cx', String(ball.x)); bc.setAttribute('cy', String(ball.y - ball.lift)); }
  }
  const prog = $id('-prog'); if (prog) prog.style.width = `${Math.max(0, Math.min(100, (t / m.T) * 100))}%`;
  const ph = $id('-phase');
  const rcv = m.passers.length ? m.passers[(A.serve || 0) % m.passers.length] : null;
  if (ph) ph.textContent = t < 0 ? (m.showGo ? `Show: ${nm(m.showGo)} lines up like a passer…` : 'Serve receive formation')
    : m.showGo && t < T_PASS ? `Go: ${nm(m.showGo)} leaves for her approach${m.mover ? `; ${nm(m.mover)} slides over to cover her lane` : ''}. Serve to ${rcv ? nm(rcv) : 'the passers'}`
    : t < T_PASS ? `Serve to ${rcv ? nm(rcv) : 'the passers'}`
    : t < T_SET ? 'Pass to the setter; hitters move to their approach'
    : f && t < f.tHit! ? `Set to ${nm(f.id)} – ${f.g!.code} (${TEMPO[f.g!.tempo].toLowerCase()})${[...covNow.entries()].map(([p, v]) => ` · ${nm(p.id)} covers ${nm(v.H.id)}`).join('')}`
    : f ? `${nm(f.id)} hits: ${f.read!.label || ''}` : '';
  const pb = $id('-play'); if (pb) pb.textContent = A.playing ? 'Pause' : 'Play';
}
function tickFor(A: Anim) {
  return (now: number) => {
    A.raf = null;
    const m = A.model; if (!m || !document.getElementById(A.k + '-svg')) return;
    const dt = A.last ? Math.min(0.05, (now - A.last) / 1000) : 0; A.last = now;
    if (A.playing) {
      A.t += dt * A.speed * 0.55;          // real volleyball is fast; slow it down to read
      if (A.t > m.T + (m.T0 || 0)) { A.t = 0; A.serve = (A.serve || 0) + 1; if (A.cycle) A.feature++; }
    }
    drawFrame(A);
    if (A.playing) A.raf = requestAnimationFrame(tickFor(A));
  };
}
export function startAnim(A: Anim) {
  if (A.raf) { cancelAnimationFrame(A.raf); A.raf = null; }
  if (!A.model || !document.getElementById(A.k + '-svg')) return;
  A.last = 0;
  if (A.fresh) { A.fresh = false; if (!A.playing) A.t = A.model.T + (A.model.T0 || 0) - 0.6; }   // top court opens on the finished picture
  if (typeof window.matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches && A.t === 0) { A.playing = false; A.t = A.model.T + (A.model.T0 || 0) - 0.6; }
  drawFrame(A);
  if (A.playing) A.raf = requestAnimationFrame(tickFor(A));
}
export function stopAnim(A: Anim) { if (A.raf) { cancelAnimationFrame(A.raf); A.raf = null; } }
