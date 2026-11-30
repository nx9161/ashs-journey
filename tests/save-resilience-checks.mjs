// save-resilience-checks.mjs — guest save .bak fallback
// (skills-audit fix wave 3, 2026-11-29; audit save-systems Major).
//
// Before wave 3 the guest store was a single slot: a corrupt
// primary returned 'corrupt-json' and the run was over. The store
// now rotates the previous GOOD primary into SAVE_KEY_BAK on every
// successful save, and load() falls back to it when the primary is
// corrupt JSON — announcing the recovery in the result
// (recovered: 'backup', primaryReason: 'corrupt-json') instead of
// silently substituting. This suite proves:
//   A. the normal round-trip is byte-identical to the old law
//      (save -> load, no recovered field, data unchanged);
//   B. a second save rotates the FIRST state into the backup;
//   C. corrupt primary + good backup loads the backup, flagged;
//   D. corrupt primary + no backup still returns corrupt-json;
//   E. corrupt primary + corrupt backup still returns corrupt-json;
//   F. a corrupt primary is never rotated into the backup by a
//      later save (the backup cannot be poisoned);
//   G. a parseable-but-invalid primary keeps the legacy 'invalid'
//      verdict — the fallback is for corrupt JSON only.
// The schema is untouched (v2): every state here is the shipped
// freshState() shape, the same vocabulary a parked Run 5 save is
// written in.
//
// Wave 4 (save-slot separation, the U4 residual): manual saves and
// autosaves no longer share a primary. This suite proves:
//   H. an autosave never touches the manual slot (byte-identical
//      primary, no manual backup created or rotated);
//   I. Continue (load() with no slot) picks the NEWEST valid save
//      across slots, ties to the manual save;
//   J. a corrupt autosave falls back to the AUTOSAVE slot's own
//      backup, flagged, with the manual slot untouched;
//   K. a legacy single-slot save (exactly what the wave-3 store
//      wrote) still loads — it IS a manual-slot save;
//   L. an autosave-only player still gets Continue;
//   M. erase() clears all four keys, and the Game-side routing
//      (autosave entry points -> 'auto', Save-now -> 'manual',
//      the title's both-slots pick) is as designed, asserted on
//      the shipped sources in the repo's gate idiom.
// Run: node tests/save-resilience-checks.mjs

// In-memory localStorage, installed BEFORE the store module is
// imported (the store resolves the global at call time).
const backing = new Map();
globalThis.localStorage = {
  getItem: (k) => (backing.has(k) ? backing.get(k) : null),
  setItem: (k, v) => { backing.set(k, String(v)); },
  removeItem: (k) => { backing.delete(k); },
};

const { SaveStore, freshState, SAVE_KEY_BAK, SAVE_KEY_AUTO_BAK } = await import('../src/save/store.mjs');
const { SAVE_KEY, SAVE_KEY_AUTO } = await import('../src/save/schema.mjs');

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  if (cond) { pass++; console.log('pass  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (extra ? ' — ' + extra : '')); }
};
const reset = () => { backing.clear(); };

// ---- A. round-trip unchanged ----
reset();
{
  const store = new SaveStore();
  const st = freshState();
  st.player.name = 'KIAN';
  const sv = store.save(st);
  ok('A: save succeeds', sv.ok === true, JSON.stringify(sv));
  const ld = store.load();
  ok('A: load succeeds', ld.ok === true, JSON.stringify(ld));
  ok('A: no recovered flag on a healthy load', ld.recovered === undefined);
  ok('A: loaded data equals the saved state', JSON.stringify(ld.data) === JSON.stringify(st),
    'loaded player: ' + (ld.data && ld.data.player.name));
  ok('A: no backup exists after a single save (nothing to rotate yet)', backing.get(SAVE_KEY_BAK) === undefined);
}

// ---- B. rotation: the second save backs up the first state ----
reset();
let firstJson;
{
  const store = new SaveStore();
  const st1 = freshState();
  st1.player.name = 'FIRST';
  store.save(st1);
  firstJson = backing.get(SAVE_KEY);
  const st2 = freshState();
  st2.player.name = 'SECOND';
  const sv2 = store.save(st2);
  ok('B: second save succeeds', sv2.ok === true);
  ok('B: the backup holds the first state verbatim', backing.get(SAVE_KEY_BAK) === firstJson);
  const ld = store.load();
  ok('B: the primary still loads the second state', ld.ok && ld.data.player.name === 'SECOND' && ld.recovered === undefined);
}

// ---- C. corrupt primary + good backup: flagged recovery ----
{
  const store = new SaveStore();
  backing.set(SAVE_KEY, '{corrupt json, truncated');
  const ld = store.load();
  ok('C: load succeeds from the backup', ld.ok === true, JSON.stringify(ld).slice(0, 120));
  ok('C: the recovery is announced (recovered: backup)', ld.recovered === 'backup');
  ok('C: the primary failure is named (primaryReason: corrupt-json)', ld.primaryReason === 'corrupt-json');
  ok('C: the recovered state is the first (backed-up) state', ld.data && ld.data.player.name === 'FIRST');
}

// ---- D. corrupt primary + no backup: honest corrupt-json ----
reset();
{
  const store = new SaveStore();
  backing.set(SAVE_KEY, 'not json at all');
  const ld = store.load();
  ok('D: load fails', ld.ok === false);
  ok('D: reason is corrupt-json, exactly as before wave 3', ld.reason === 'corrupt-json', 'reason=' + ld.reason);
}

// ---- E. corrupt primary + corrupt backup: still corrupt-json ----
reset();
{
  const store = new SaveStore();
  backing.set(SAVE_KEY, '{broken');
  backing.set(SAVE_KEY_BAK, '{also broken');
  const ld = store.load();
  ok('E: a corrupt backup is no fallback', ld.ok === false && ld.reason === 'corrupt-json', JSON.stringify(ld).slice(0, 120));
}

// ---- F. a corrupt primary never poisons the backup ----
reset();
{
  const store = new SaveStore();
  const st1 = freshState();
  st1.player.name = 'GOOD';
  store.save(st1);
  const st2 = freshState();
  st2.player.name = 'GOOD2';
  store.save(st2); // backup now holds GOOD
  const goodBak = backing.get(SAVE_KEY_BAK);
  backing.set(SAVE_KEY, '{"v":2,"truncated'); // primary corrupts in the wild
  const st3 = freshState();
  st3.player.name = 'NEWEST';
  const sv3 = store.save(st3); // saving over a corrupt primary...
  ok('F: save over a corrupt primary still succeeds', sv3.ok === true);
  ok('F: ...and the backup still holds the last GOOD state, not the corrupt bytes', backing.get(SAVE_KEY_BAK) === goodBak);
  backing.set(SAVE_KEY, 'garbage again');
  const ld = store.load();
  ok('F: recovery still reaches the good backup afterwards', ld.ok && ld.recovered === 'backup' && ld.data.player.name === 'GOOD');
}

// ---- G. invalid (parseable, fails validation): legacy verdict ----
reset();
{
  const store = new SaveStore();
  const st = freshState();
  store.save(st);
  const st2 = freshState();
  store.save(st2); // a good backup now exists
  backing.set(SAVE_KEY, JSON.stringify({ v: 999, player: { name: 'X' } }));
  const ld = store.load();
  ok('G: an invalid primary returns invalid, no backup substitution', ld.ok === false && ld.reason === 'invalid', JSON.stringify(ld).slice(0, 120));
}

// ---- H. an autosave never touches the manual slot ----
reset();
{
  const store = new SaveStore();
  const stM = freshState();
  stM.player.name = 'MANUAL';
  store.save(stM); // no slot arg: the wave-3 default still targets the manual slot
  const manualBytes = backing.get(SAVE_KEY);
  ok('H: the default save() writes the manual slot', typeof manualBytes === 'string' && manualBytes.includes('MANUAL'));
  const stA = freshState();
  stA.player.name = 'AUTO';
  const sv = store.save(stA, 'auto');
  ok('H: autosave succeeds', sv.ok === true);
  ok('H: the manual primary is byte-identical after the autosave', backing.get(SAVE_KEY) === manualBytes);
  ok('H: the autosave created no manual backup', backing.get(SAVE_KEY_BAK) === undefined);
  ok('H: the autosave lives under its own key', (backing.get(SAVE_KEY_AUTO) || '').includes('AUTO'));
  ok('H: load(auto) reads the autosave', store.load('auto').data.player.name === 'AUTO');
  ok('H: load(manual) still reads the manual save', store.load('manual').data.player.name === 'MANUAL');
}

// ---- I. Continue picks the newest valid save across slots ----
reset();
{
  const store = new SaveStore();
  const setAge = (key, ts) => { const o = JSON.parse(backing.get(key)); o.meta.updatedAt = ts; backing.set(key, JSON.stringify(o)); };
  const stM = freshState();
  stM.player.name = 'OLDER-MANUAL';
  store.save(stM);
  setAge(SAVE_KEY, 1000);
  const stA = freshState();
  stA.player.name = 'NEWER-AUTO';
  store.save(stA, 'auto');
  setAge(SAVE_KEY_AUTO, 2000);
  let ld = store.load();
  ok('I: Continue picks the newer autosave', ld.ok && ld.data.player.name === 'NEWER-AUTO' && ld.slot === 'auto', JSON.stringify(ld).slice(0, 120));
  const stM2 = freshState();
  stM2.player.name = 'NEWER-MANUAL';
  store.save(stM2);
  setAge(SAVE_KEY, 3000);
  ld = store.load();
  ok('I: Continue picks the newer manual save', ld.ok && ld.data.player.name === 'NEWER-MANUAL' && ld.slot === 'manual');
  setAge(SAVE_KEY_AUTO, 3000);
  ld = store.load();
  ok('I: a tie goes to the deliberate manual save', ld.ok && ld.slot === 'manual' && ld.data.player.name === 'NEWER-MANUAL');
}

// ---- J. corrupt autosave: its OWN backup answers, manual untouched ----
reset();
{
  const store = new SaveStore();
  const stM = freshState();
  stM.player.name = 'KEEP-ME';
  store.save(stM);
  const manualBytes = backing.get(SAVE_KEY);
  const a1 = freshState();
  a1.player.name = 'AUTO-ONE';
  store.save(a1, 'auto');
  const a2 = freshState();
  a2.player.name = 'AUTO-TWO';
  store.save(a2, 'auto'); // the auto backup now holds AUTO-ONE
  ok('J: the autosave backup rotated within the auto slot', (backing.get(SAVE_KEY_AUTO_BAK) || '').includes('AUTO-ONE'));
  backing.set(SAVE_KEY_AUTO, '{corrupt auto');
  const ld = store.load('auto');
  ok('J: corrupt autosave recovers from the AUTOSAVE backup, flagged', ld.ok && ld.recovered === 'backup' && ld.data.player.name === 'AUTO-ONE' && ld.slot === 'auto', JSON.stringify(ld).slice(0, 120));
  ok('J: the manual slot is byte-identical throughout', backing.get(SAVE_KEY) === manualBytes);
  const ldm = store.load('manual');
  ok('J: the manual save still loads, unrecovered', ldm.ok && ldm.data.player.name === 'KEEP-ME' && ldm.recovered === undefined);
}

// ---- K. a legacy single-slot save (pre-wave-4 shape) still loads ----
reset();
{
  const store = new SaveStore();
  const st = freshState();
  st.player.name = 'RUN5-ERA';
  backing.set(SAVE_KEY, JSON.stringify(st)); // exactly what the wave-3 store wrote: primary only, no auto keys ever
  ok('K: exists() sees the legacy save', store.exists() === true);
  const ld = store.load();
  ok('K: the legacy save loads via Continue, as the manual slot', ld.ok && ld.data.player.name === 'RUN5-ERA' && ld.slot === 'manual', JSON.stringify(ld).slice(0, 120));
  ok('K: ...and via the explicit manual slot', store.load('manual').ok === true);
  ok('K: the auto slot honestly reports empty', store.load('auto').reason === 'empty');
}

// ---- L. an autosave-only player still gets Continue ----
reset();
{
  const store = new SaveStore();
  const st = freshState();
  st.player.name = 'AUTO-ONLY';
  store.save(st, 'auto');
  ok('L: exists() is true for an autosave-only player', store.exists() === true);
  const ld = store.load();
  ok('L: Continue loads the autosave', ld.ok && ld.data.player.name === 'AUTO-ONLY' && ld.slot === 'auto');
  ok('L: peek(manual) is null while peek(auto) names the save', store.peek('manual') === null && (store.peek('auto') || {}).name === 'AUTO-ONLY');
}

// ---- M. erase clears all four keys; Game-side routing as designed ----
reset();
{
  const store = new SaveStore();
  const st = freshState();
  store.save(st); store.save(st);
  store.save(st, 'auto'); store.save(st, 'auto');
  store.erase();
  ok('M: erase clears all four keys', backing.get(SAVE_KEY) === undefined && backing.get(SAVE_KEY_BAK) === undefined
    && backing.get(SAVE_KEY_AUTO) === undefined && backing.get(SAVE_KEY_AUTO_BAK) === undefined);
  ok('M: exists() is false after erase', store.exists() === false);

  const { readFileSync } = await import('node:fs');
  const main = readFileSync(new URL('../src/game/main.mjs', import.meta.url), 'utf8');
  const title = readFileSync(new URL('../src/game/title.mjs', import.meta.url), 'utf8');
  ok('M: autosave() routes to the auto slot', main.includes("this.saveGame(true, 'auto')"));
  ok('M: autosaveGymWin() routes to the auto slot', main.includes("this.saveGame(false, 'auto')"));
  ok('M: saveGame defaults the guest store to the auto slot', main.includes("this.store.save(this.state, slot || 'auto')"));
  ok('M: both Save-now actions write the manual slot', (main.match(/saveGame\(false, 'manual'\)/g) || []).length === 2);
  ok('M: continueGame consumes a picked slot', main.includes('this._continueSlot') && main.includes('this.store.load(slot)'));
  ok('M: the title offers the pick only when both slots hold valid saves', title.includes("st.peek('manual')") && title.includes("st.peek('auto')"));
}

console.log(`\nsave-resilience-checks: ${pass}/${pass + fail}` + (fail ? ` — ${fail} FAILURE(S)` : ''));
process.exit(fail ? 1 : 0);
