// battle-ai-checks.mjs — the wave-5 utility scorer proofs
// (skills-audit uplift U2, 2026-11-29).
//
// The audit's game-ai Major: the "smart" battle AI scored moves by
// ONE factor — effectiveness × (0.5 + rng) — skipped every status
// move, and took a flat 25% random override, so every smart trainer
// played as a pure damage race. aiActionFor's smart branch is now a
// utility scorer (aiScoreMove in src/game/battle.mjs): normalized
// considerations combined additively — expected damage vs the
// target's remaining HP with a lethal bonus, status/setup/debuff/
// heal value gated on state, self-preservation at low HP — with a
// deterministic core and an epsilon-greedy override (smart 10%,
// opener tier 5%). These proofs run the SHIPPED bundle:
//
//   1. the AI picks the expected-KO move over a resisted
//      stronger-power move;
//   2. it uses a status move against a healthy unstatused target
//      (the old scorer never did, after the turn-1 opener);
//   3. it does NOT re-use the status move once the target carries
//      that condition (score collapses to 0);
//   4. at low HP it takes the priority finishing line over setup;
//   5. decisions are reproducible under a seeded battle RNG;
//   6. the random-override share matches the designed epsilon per
//      tier (smart ~7.5% non-argmax over 4 moves, opener ~3.75%);
//   7. it heals when badly hurt instead of chipping;
//   8. setup competes mid-fight (not just the scripted opener), and
//      its value collapses at the +6 stage ceiling;
//   9. scoring consumes no RNG (only the epsilon roll does);
//  10. the non-smart band is untouched: uniform among usable moves,
//      PP/disable respected, Struggle when nothing is usable;
//  11. the scripted turn-1 opener for 'opener-setup' still fires.
// Run: node tests/battle-ai-checks.mjs

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildGameJs } = await import(join(ROOT, 'scripts/build.mjs'));

globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
globalThis.__SEED__ = 777;
const gameJs = buildGameJs();

const driver = `
;(function () {
  let pass = 0, fail = 0;
  const ok = (name, cond, extra) => {
    if (cond) { pass++; console.log('pass  ' + name); }
    else { fail++; console.log('FAIL  ' + name + (extra ? ' — ' + extra : '')); }
  };
  const mon = (sp, lv, moveIds, hpFrac, hpAbs) => {
    const m = makeMon(sp, lv, SPECIES, MOVES);
    m.moves = moveIds.map((id) => ({ id, pp: MOVES[id].pp, maxPp: MOVES[id].pp }));
    if (hpAbs !== undefined) m.hp = hpAbs;
    else if (hpFrac !== undefined) m.hp = Math.max(1, Math.floor(m.maxHp * hpFrac));
    return m;
  };
  const picks = (u, t, opts, n, seed) => {
    const g = { rng: { battle: mulberry32(seed) } };
    const counts = u.moves.map(() => 0);
    for (let i = 0; i < n; i++) counts[aiActionFor(g, u, t, opts).idx]++;
    return counts;
  };

  // 1. Expected-KO beats resisted raw power: Thunder Punch (75,
  //    STAB, 2x vs Charizard) KOs at 80 HP; Flamethrower (95, 0.5x)
  //    does not come close.
  {
    const u = mon('electabuzz', 50, ['flamethrower', 'thunderpunch']);
    const t = mon('charizard', 50, ['flamethrower'], undefined, 80);
    const c = picks(u, t, { smart: true, tier: 'smart' }, 300, 11);
    ok('1: KO move is the modal pick (>=85%)', c[1] / 300 >= 0.85, JSON.stringify(c));
  }

  // 2. Status competes: Sleep Powder (0.655) over Tackle (0.101)
  //    into a healthy Snorlax.
  {
    const u = mon('venusaur', 50, ['sleeppowder', 'tackle']);
    const t = mon('snorlax', 50, ['bodyslam']);
    const c = picks(u, t, { smart: true, tier: 'smart' }, 300, 22);
    ok('2: status move is the modal pick (>=70%)', c[0] / 300 >= 0.70, JSON.stringify(c));
  }

  // 3. No status spam: with the target already asleep the same
  //    move scores 0 and the damaging move takes over.
  {
    const u = mon('venusaur', 50, ['sleeppowder', 'tackle']);
    const t = mon('snorlax', 50, ['bodyslam']);
    t.status = 'sleep';
    ok('3a: status score collapses on a statused target', aiScoreMove(u, t, MOVES.sleeppowder, null, null) === 0);
    const c = picks(u, t, { smart: true, tier: 'smart' }, 300, 33);
    ok('3b: damaging move is the modal pick (>=85%)', c[1] / 300 >= 0.85, JSON.stringify(c));
  }

  // 4. Self-preservation: at 20% HP, Quick Attack (expected KO +
  //    priority) beats Swords Dance, whose payoff factor fades.
  {
    const u = mon('machamp', 50, ['quickattack', 'swordsdance'], 0.2);
    const t = mon('rattata', 50, ['tackle'], undefined, 30);
    const c = picks(u, t, { smart: true, tier: 'smart' }, 300, 44);
    ok('4: priority finisher is the modal pick at low HP (>=85%)', c[0] / 300 >= 0.85, JSON.stringify(c));
  }

  // 5. Determinism: same seed, same 60-pick sequence.
  {
    const u = mon('venusaur', 50, ['sleeppowder', 'tackle']);
    const t = mon('snorlax', 50, ['bodyslam']);
    const seq = (seed) => {
      const g = { rng: { battle: mulberry32(seed) } };
      const out = [];
      for (let i = 0; i < 60; i++) out.push(aiActionFor(g, u, t, { smart: true, tier: 'smart' }).idx);
      return out.join(',');
    };
    ok('5: seeded decisions are reproducible', seq(42) === seq(42));
  }

  // 6. Epsilon distribution: 4 usable moves, argmax Sleep Powder.
  //    Non-argmax share = eps x (3/4): smart 7.5%, opener 3.75%.
  {
    const u = mon('venusaur', 50, ['sleeppowder', 'tackle', 'growl', 'vinewhip']);
    const t = mon('snorlax', 50, ['bodyslam']);
    const cs = picks(u, t, { smart: true, tier: 'smart' }, 4000, 777);
    const shareS = (4000 - cs[0]) / 4000;
    ok('6a: smart override share ~7.5% (band 5.5-9.5%)', shareS >= 0.055 && shareS <= 0.095, shareS.toFixed(4));
    const co = picks(u, t, { smart: true, tier: 'opener' }, 4000, 778);
    const shareO = (4000 - co[0]) / 4000;
    ok('6b: opener override share ~3.75% (band 2.2-5.3%)', shareO >= 0.022 && shareO <= 0.053, shareO.toFixed(4));
  }

  // 7. Healing: at 30% HP Recover (0.86) beats chipping Tackle.
  {
    const u = mon('venusaur', 50, ['recover', 'tackle'], 0.3);
    const t = mon('snorlax', 50, ['bodyslam']);
    const c = picks(u, t, { smart: true, tier: 'smart' }, 300, 55);
    ok('7: heal is the modal pick when badly hurt (>=70%)', c[0] / 300 >= 0.70, JSON.stringify(c));
  }

  // 8. Setup competes after turn 1 (the audit's core complaint),
  //    and stage headroom caps its value at +6.
  {
    const u = mon('machamp', 50, ['swordsdance', 'tackle']);
    const t = mon('snorlax', 50, ['bodyslam']);
    const c = picks(u, t, { smart: true, tier: 'smart' }, 300, 66);
    ok('8a: setup is the modal pick vs a bulky target (>=70%)', c[0] / 300 >= 0.70, JSON.stringify(c));
    const capped = aiScoreMove(u, t, MOVES.swordsdance, { atk: 6, def: 0, spa: 0, spd: 0, spe: 0, acc: 0, eva: 0 }, null);
    const open = aiScoreMove(u, t, MOVES.swordsdance, null, null);
    ok('8b: setup value collapses at the +6 ceiling', capped < 0.05 && open > 0.8, capped.toFixed(3) + ' vs ' + open.toFixed(3));
  }

  // 9. Scoring is deterministic: one epsilon roll per decision,
  //    plus one pick roll only when the override fires.
  {
    const u = mon('venusaur', 50, ['sleeppowder', 'tackle']);
    const t = mon('snorlax', 50, ['bodyslam']);
    let rolls = 0;
    const stream = mulberry32(99);
    const g = { rng: { battle: () => { rolls++; return stream(); } } };
    for (let i = 0; i < 50; i++) aiActionFor(g, u, t, { smart: true, tier: 'smart' });
    ok('9: smart path consumes 1-2 RNG rolls per decision', rolls >= 50 && rolls <= 100, String(rolls));
  }

  // 10. Non-smart band untouched: uniform over usable moves only;
  //     Struggle when nothing is usable.
  {
    const u = mon('venusaur', 50, ['sleeppowder', 'tackle', 'growl']);
    u.moves[2].pp = 0;
    const t = mon('snorlax', 50, ['bodyslam']);
    const c = picks(u, t, {}, 400, 88);
    ok('10a: non-smart picks only usable moves, near-uniformly',
      c[2] === 0 && c[0] / 400 >= 0.35 && c[1] / 400 >= 0.35, JSON.stringify(c));
    for (const s of u.moves) s.pp = 0;
    const a = aiActionFor({ rng: { battle: mulberry32(1) } }, u, t, {});
    ok('10b: no usable moves means Struggle', a.struggle === true);
  }

  // 11. The scripted turn-1 opener still fires for opener-setup,
  //     ahead of scoring and of the epsilon roll.
  {
    const u = mon('machamp', 50, ['tackle', 'swordsdance']);
    const t = mon('snorlax', 50, ['bodyslam']);
    const a = aiActionFor({ rng: { battle: () => 0.99 } }, u, t, { smart: true, tier: 'opener', openerSetup: true });
    ok('11: turn-1 opener picks the self-buff', a.idx === 1, JSON.stringify(a));
  }

  console.log('BATTLE-AI-TOTAL ' + pass + '/' + (pass + fail));
})();
`;
const logs = [];
const orig = console.log;
console.log = (...a) => { logs.push(a.join(' ')); orig(...a); };
try { eval(gameJs + driver); } finally { console.log = orig; }
const total = logs.find((l) => l.startsWith('BATTLE-AI-TOTAL'));
const fails = logs.filter((l) => l.startsWith('FAIL'));
console.log('\nbattle-ai-checks: ' + (total || 'CRASHED') + (fails.length ? ' — failures: ' + fails.join('; ') : ''));
process.exit(fails.length || !total ? 1 : 0);
