/* Shared app state. Both are const: modules hold these same objects, so mutate them, never reassign. */
// UI state: current team, lineups, view, open dialogs, live set
export const S = { team: null, lineups: [], cur: null, view: 'board', bd: { r: 1 }, ed: null, sug: null, dlg: null,
  confirmDel: false, fixLog: null, live: null };
// everything saved to localStorage (see storage.js)
export const DB = { v: 1, teams: {}, lineups: {}, cur: null };   // const: storage.js holds this same object, so never reassign it
