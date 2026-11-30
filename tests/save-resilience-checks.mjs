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
// Run: node tests/save-resilience-checks.mjs

// In-memory localStorage, installed BEFORE the store module is
// imported (the store resolves the global at call time).
const backing = new Map();
globalThis.localStorage = {
  getItem: (k) => (backing.has(k) ? backing.get(k) : null),
  setItem: (k, v) => { backing.set(k, String(v)); },
  removeItem: (k) => { backing.delete(k); },
};

const { SaveStore, freshState, SAVE_KEY_BAK } = await import('../src/save/store.mjs');
const { SAVE_KEY } = await import('../src/save/schema.mjs');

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

console.log(`\nsave-resilience-checks: ${pass}/${pass + fail}` + (fail ? ` — ${fail} FAILURE(S)` : ''));
process.exit(fail ? 1 : 0);
