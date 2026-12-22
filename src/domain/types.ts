/* Saved data shapes. These match what is in users' localStorage and backup files today:
   never rename or drop a field here without a migration (see tests/fixtures/README.md). */

export type Role = 'S' | 'OH' | 'M' | 'OPP' | 'L' | 'DS';
export type System = '5-1' | '5-2' | '6-2' | '4-2';
export type Zone = 1 | 2 | 3 | 4 | 5 | 6;
/** Court point: x 0..1 left to right, y 0..1 from the net to the end line. */
export type Pt = [number, number];
export type Spots = Record<string, Pt>;

export interface Player {
  id: string;
  first: string;
  last: string;
  roles: Role[];
  backRow?: boolean;
  passer?: boolean;
  jersey?: string;
  height?: string;
  hand?: 'L' | 'R';
  notes?: string;
  calls?: string[];
  cant?: string[];
}

export interface SetCall {
  code: string;
  desc?: string;
  roles?: Role[];
  row: 'F' | 'B';
  tempo: 1 | 2 | 3;
  x: number;
  h?: number;
  oneFoot?: boolean;
  confirmed?: boolean;
  seam?: 'L' | 'R';
  /** moves with the setter target */
  rel?: boolean;
  off?: number;
}

export interface Team {
  id: string;
  name: string;
  season?: string;
  source?: 'custom' | 'sample' | 'backup';
  players: Player[];
  /** real players, when `players` holds position tokens (sample team v7) */
  roster?: Player[];
  sixMap?: Record<string, string>;
  glossary: SetCall[];
  subLimit?: number;
  setterX?: number;
  coverMode?: 'set' | 'quick';
  liveName?: string;
  createdAt?: string;
  updatedAt?: string;
  sampleV?: number;
  relV2?: number;
  glossaryRel?: number;
  subV?: number;
}

export interface Swap { starter: string; sub: string }
export interface Sub { in: string; out: string; rs: number[]; keep?: Record<number, string>; noSet?: boolean }
export interface LiberoIn { id: string; replaces: string }
export interface AttackLine { to: Pt; off: Pt }

export interface Rotation {
  r: number;
  spots: Spots;
  calls: Record<string, string>;
  libero: LiberoIn | null;
  note?: string;
  passers?: string[];
  lines?: Record<string, AttackLine>;
  sr?: { showGo: string | null; hide: string[] };
  cover?: Record<string, string>;
  libCover?: string;
  libKeep?: Record<string, { call?: string; line?: AttackLine }>;
}

export interface PlannedSub { in: string; out: string; r: number }

export interface LiveStart {
  start: string[];
  startR: number;
  lib: string | null;
  plans: PlannedSub[];
  names: { them: string };
}

export interface Lineup {
  id: string;
  name: string;
  system: System;
  order: string[];
  setters: string[];
  swaps: Swap[];
  subs: Sub[];
  liberos: string[];
  rotations: Rotation[];
  source?: string;
  sort?: number;
  updatedAt?: string;
  liveStart?: LiveStart;
}

/** Everything under the `courtside-v1` localStorage key. */
export interface DBState {
  v: 1;
  teams: Record<string, Team>;
  lineups: Record<string, Lineup[]>;
  cur: string | null;
  /** saved games (matches) with their rally-by-rally stats, per team */
  games?: Record<string, Game[]>;
  seeded?: boolean;
  savedAt?: string;
}

export interface LiveSet {
  lu: string;
  r: number;
  startR: number;
  serving: 'us' | 'them';
  us: number;
  them: number;
  subs: number;
  start: string[];
  slots: string[];
  lab: string[];
  lib: string | null;
  tie: Record<string, number>;
  partner: Record<string, string>;
  plans: PlannedSub[];
  names: { them: string };
  log: string[];
  hist: Omit<LiveSet, 'hist'>[];
  pending: { ev: LiveSubDue[] } | null;
  /** the game this set belongs to (sets started before games existed have none) */
  gameId?: string;
  setN?: number;
  /** events and subs logged in the game's set when this state was current: undo trims back to them */
  evN?: number;
  subN?: number;
}

export interface LiveSubDue { k: number; inId: string; outId: string; blocked: boolean; tieName: string }

/* ---------- games and stats ---------- */
export type Side = 'us' | 'them';
export interface GameFormat { bestOf: number; setTo: number[]; winBy: number }
export interface RallyEvent {
  i: number;
  t: string;
  code: string;
  playerId: string | null;
  pointTo: Side;
  serving: Side;
  rotation: number;
  /** our 6 players actually on court during the rally (after subs and libero) */
  onCourt: string[];
  /** the ones in zones 2, 3, 4 */
  frontRow: string[];
  scoreAfter: { us: number; them: number };
}
export interface SetRec {
  n: number;
  target: number;
  startRotation: number;
  startServe: Side;
  events: RallyEvent[];
  subs: { at: number; out: string; in: string }[];
  final: { us: number; them: number } | null;
  winner: Side | null;
}
export interface Game {
  id: string;
  teamId: string;
  opponent: string;
  date: string;
  lineupId: string;
  format: GameFormat;
  sets: SetRec[];
  winner: Side | null;
  status: 'live' | 'final';
}

/** Backup file format v1 (the compatibility contract). */
export interface Backup {
  app: 'courtside' | 'sunshine-lineup-builder';
  v: 1;
  exportedAt: string;
  teams: Record<string, Team>;
  lineups: Record<string, Lineup[]>;
  /** optional: backups made before games existed have none */
  games?: Record<string, Game[]>;
}
