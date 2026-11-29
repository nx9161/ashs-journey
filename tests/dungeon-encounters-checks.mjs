// dungeon-encounters-checks.mjs — dungeon floor tables actually fire
// (skills-audit fix wave, 2026-11-29; the BUG-010/012 class).
//
// sysEncounterStep's cave branch keyed on the raw glyphs '.'/'R'
// while the re-dressing waves had replaced cave floors with floor
// KINDS ('L' = cavefloor and family) — every dungeon floor table was
// dead, and Dragon's Den's table was doubly dead (no cave flag; its
// floors are 'L'). The fix matches dungeon floors by tile KIND,
// gated on the map being a dungeon (enc.cave || map.indoor ||
// map.underwater) so floor-kind ground in towns/routes stays inert.
// scripts/audit-encounter-tables.mjs guards the data + branch
// statically; this suite proves the behavior in the real bundle:
//
//   A. rocktunnel (cave:true): stepping on an 'L' cave floor rolls a
//      wild battle whose species comes from the map's floor table;
//   B. dragons-den (indoor, no cave flag): same on its floor tiles —
//      the foe is from the FLOOR table (dratini/dragonair), never
//      the water table's magikarp;
//   C. route negative control: route1 is not dungeon-gated, but its
//      ground is dressed in floor-class kinds and it carries an
//      encounter table — stepping on that ground rolls nothing even
//      at rate 1 (the map gate, not luck, is what keeps it quiet);
//   D. route regression: tall grass on a normal route still rolls
//      through the untouched base branch.
// Rates are forced to 1 inside the test only, to make the roll
// deterministic; tables, tiles and the branch under test are the
// shipped ones.
// Run: node tests/dungeon-encounters-checks.mjs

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
  const game = new Game(null);
  game.state.settings.battleStyle = 'classic';
  game.ui.init(); game.input.bindKeyboard(); game.buildSprites(); game.applyLayout();
  game.scenes.push(new BootScene());
  const ui = game.ui, st = game.state;
  const tick = (n) => game.loop.stepTicks(n || 2);
  const mk = (id, moves) => { const m = makeMon(id, 75, SPECIES, MOVES); m.moves = moves.map((x) => ({ id: x, pp: MOVES[x].pp, maxPp: MOVES[x].pp })); return m; };
  st.party = [mk('partner', ['thunderbolt', 'quickattack', 'thunderwave', 'slam']), mk('snorlax', ['bodyslam', 'hyperbeam', 'rest', 'earthquake'])];
  st.money = 50000;

  function gotoMap(map, x, y) {
    st.story.position = { map, x, y, dir: 'down' };
    const ow = new OverworldScene();
    game.scenes.replace(ow); ow.enter(); tick(4);
    return ow;
  }
  const inWildBattle = () => game.scenes.top instanceof BattleScene && game.scenes.top.kind === 'wild';
  function findTile(ow, ch) {
    const warps = new Set((ow.map.warps || []).map((w) => w.x + ',' + w.y));
    for (let y = 0; y < ow.map.rows.length; y++) {
      const row = ow.map.rows[y];
      for (let x = 0; x < row.length; x++) {
        if (row[x] === ch && !warps.has(x + ',' + y)) return { x, y };
      }
    }
    return null;
  }
  // A dungeon floor tile, found by KIND — the same test the engine's
  // isDungeonFloor performs (legacy glyphs, the base floor kinds, or
  // any kind in ALL_FLOOR_KINDS). The data rows carry dressed kind
  // chars (rocktunnel walks on stratadeepfloor), not ASCII 'L'.
  const BASE_FLOOR = new Set(['cavefloor', 'towerfloor', 'silphfloor', 'plantfloor', 'housefloor']);
  function findFloorTile(ow) {
    const warps = new Set((ow.map.warps || []).map((w) => w.x + ',' + w.y));
    for (let y = 0; y < ow.map.rows.length; y++) {
      const row = ow.map.rows[y];
      for (let x = 0; x < row.length; x++) {
        if (warps.has(x + ',' + y)) continue;
        const ch = row[x];
        if (ch === '.' || ch === 'R') return { x, y };
        const kind = TILE_CHARS[ch];
        if (kind && (BASE_FLOOR.has(kind) || ALL_FLOOR_KINDS.has(kind))) return { x, y };
      }
    }
    return null;
  }
  function stepOn(ow, x, y) {
    ow.player.tx = x; ow.player.ty = y;
    ow.player.px = x * 16; ow.player.py = y * 16;
    ow.onStep(x, y);
    tick(3);
  }

  // ---- A. rocktunnel: cave floor rolls the floor table ----
  {
    const ow = gotoMap('rocktunnel', 2, 2);
    const tile = findFloorTile(ow);
    ok('A: rocktunnel has cave-floor tiles to step on', !!tile);
    ow.map.encounters.rate = 1; // test scaffolding: deterministic roll
    stepOn(ow, tile.x, tile.y);
    const table = ow.map.encounters.table.map((e) => e.species);
    ok('A: stepping on a cave floor starts a wild battle', inWildBattle());
    ok('A: the foe comes from the floor table', inWildBattle() && table.includes(game.scenes.top.foe.speciesId),
      inWildBattle() ? 'foe=' + game.scenes.top.foe.speciesId : 'no battle');
  }

  // ---- B. dragons-den: floor table reachable on foot ----
  {
    const ow = gotoMap('dragons-den', 9, 11);
    const tile = findFloorTile(ow);
    ok("B: dragons-den has floor tiles to step on", !!tile);
    ow.map.encounters.rate = 1;
    stepOn(ow, tile.x, tile.y);
    const floorSpecies = ow.map.encounters.table.map((e) => e.species);
    ok('B: stepping on a den floor starts a wild battle', inWildBattle());
    ok('B: the foe is from the FLOOR table, not the water table', inWildBattle() && floorSpecies.includes(game.scenes.top.foe.speciesId),
      inWildBattle() ? 'foe=' + game.scenes.top.foe.speciesId : 'no battle');
  }

  // ---- C. route1: the map gate keeps non-dungeon ground quiet ----
  {
    const ow = gotoMap('route1', 5, 5);
    // route1's ground is dressed in floor-class kinds and the map
    // carries an encounter table — only the dungeon gate on the
    // branch keeps those tiles inert. At rate 1 a kind-only branch
    // would fire here every step.
    ow.map.encounters.rate = 1;
    const tile = findFloorTile(ow);
    ok('C: route1 has floor-kind ground tiles to step on', !!tile);
    stepOn(ow, tile.x, tile.y);
    ok('C: no encounter rolls on non-dungeon floor ground at rate 1', !inWildBattle());
  }

  // ---- D. route grass: the base branch is untouched ----
  {
    let ow = null, tile = null;
    for (const m of ['route3', 'route1', 'route2', 'route4']) {
      ow = gotoMap(m, 5, 5);
      if (ow.map.encounters && ow.map.encounters.table) { tile = findTile(ow, ','); if (tile) break; }
      tile = null;
    }
    ok('D: a route with tall grass exists', !!tile);
    if (tile) {
      ow.map.encounters.rate = 1;
      stepOn(ow, tile.x, tile.y);
      // The base grass path defers through the rustle/! transition
      // (~900ms of scene updates) before the battle scene lands —
      // unlike the systems-layer branches, which push immediately.
      for (let i = 0; i < 150 && !inWildBattle(); i++) tick(2);
      ok('D: tall grass still rolls a wild battle', inWildBattle());
    }
  }

  console.log('DUNGEON-ENCOUNTERS-TOTAL ' + pass + '/' + (pass + fail));
})();
`;
const logs = [];
const orig = console.log;
console.log = (...a) => { logs.push(a.join(' ')); orig(...a); };
try { eval(gameJs + driver); } finally { console.log = orig; }
const total = logs.find((l) => l.startsWith('DUNGEON-ENCOUNTERS-TOTAL'));
const fails = logs.filter((l) => l.startsWith('FAIL'));
console.log('\ndungeon-encounters-checks: ' + (total || 'CRASHED') + (fails.length ? ' — failures: ' + fails.join('; ') : ''));
process.exit(fails.length || !total ? 1 : 0);
