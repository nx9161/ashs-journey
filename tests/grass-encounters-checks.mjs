// grass-encounters-checks.mjs — tall-grass kind-matching + the
// empty-table crash guard (skills-audit fix wave 2, 2026-11-29;
// fault hunt M1 / M2 / m2). Wave 3 (same day) narrows the grass
// law again: grassground leaves the GLOBAL kind set and Lake of
// Rage stays live through its per-map encounters.grassKinds
// opt-in — case F below now proves the RESTORED density law on
// lake-verity and case G proves it on mt-silver (fault hunt
// round 2, M1).
//
// The base grass branch keyed on the raw ',' glyph, so Lake of
// Rage's authored land table — on a meadow authored entirely in the
// grassground kind ('_') from the map's first commit — could never
// fire; and four Amber sea lanes shipped encounters.table = [] beside
// a walkable ',' islet tile, so a won roll reached pickWeighted([])
// and threw mid-step. The fixes: the branch matches tall grass by
// tile KIND via TALL_GRASS_KINDS, both encounter entry points guard
// empty/missing tables, and the six empty tables are removed from
// the data. scripts/audit-encounter-tables.mjs guards the data +
// branches statically; this suite proves the behavior:
//
//   A. orange-sea-west (shipped data, no land table): stepping on
//      its ',' islet tile at rate 1 starts nothing and throws
//      nothing;
//   B. the engine guard itself: with a table forced to [] in test
//      scaffolding, the same step still cannot crash or start a
//      battle (the guard, not the data cleanup, is what holds);
//   C. the systems-branch guard: a dungeon map (rocktunnel) with its
//      table forced to [] steps on a floor tile quietly;
//   D. lake-of-rage: a grassground shore tile rolls its authored
//      land table (foe from furret/pidgeotto/noctowl/girafarig);
//   E. negative control: frontierhub carries tall-grass-kind tiles
//      (',' and '_') but NO encounters block — stepping on either
//      rolls nothing (the table check, not the terrain, is the gate);
//   F. density restored (wave 3): lake-verity's grassground field
//      tiles are inert ground again — only its ',' patches roll
//      its land table;
//   G. density restored (wave 3): mt-silver's '_' tiles roll
//      nothing while its ',' tiles still roll — the exact
//      pre-wave-2 pacing on a round-2 overshoot map.
// Rates are forced to 1 inside the test only, to make rolls
// deterministic; tables, tiles and the branches under test are the
// shipped ones.
// Run: node tests/grass-encounters-checks.mjs

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildGameJs } = await import(join(ROOT, 'scripts/build.mjs'));

globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
globalThis.__SEED__ = 4242;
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
  st.party = [mk('partner', ['thunderbolt', 'quickattack', 'thunderwave', 'surf']), mk('snorlax', ['bodyslam', 'hyperbeam', 'rest', 'earthquake'])];
  st.money = 50000;
  // Surf-qualified: the BUG-009 load rescue in enter() relocates a
  // non-surfing save standing on open water to the lane's town, which
  // would silently move the sea-lane cases below onto Valencia.
  if (!st.badges.kanto.includes('soulbadge')) st.badges.kanto.push('soulbadge');

  // Map-entry story dialogue is modal: while ui.dlg is open the
  // scene update returns early and encounter transitions freeze.
  // Drain it the way the headless audit suites do (inject 'a').
  function drainDlg() {
    let n = 0;
    while (ui.dlg && n++ < 80) {
      game.input.inject('a'); tick(2);
      game.input.release('a'); tick(2);
    }
  }
  function gotoMap(map, x, y) {
    st.story.position = { map, x, y, dir: 'down' };
    const ow = new OverworldScene();
    game.scenes.replace(ow); ow.enter(); tick(4);
    drainDlg();
    return ow;
  }
  const inWildBattle = () => game.scenes.top instanceof BattleScene && game.scenes.top.kind === 'wild';
  function findTile(ow, ch, minY) {
    const warps = new Set((ow.map.warps || []).map((w) => w.x + ',' + w.y));
    for (let y = (minY || 0); y < ow.map.rows.length; y++) {
      const row = ow.map.rows[y];
      for (let x = 0; x < row.length; x++) {
        if (row[x] === ch && !warps.has(x + ',' + y)) return { x, y };
      }
    }
    return null;
  }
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
  // Step and capture a throw instead of dying: pre-fix, case A/B/C
  // steps threw a TypeError out of pickWeighted.
  function stepOn(ow, x, y) {
    ow.player.tx = x; ow.player.ty = y;
    ow.player.px = x * 16; ow.player.py = y * 16;
    let threw = null;
    try { ow.onStep(x, y); } catch (e) { threw = e; }
    tick(3);
    return threw;
  }
  function awaitBattle() {
    for (let i = 0; i < 150 && !inWildBattle(); i++) { if (ui.dlg) drainDlg(); else tick(2); }
    return inWildBattle();
  }

  // ---- A. orange-sea-west: the islet tile is quiet on shipped data ----
  {
    const ow = gotoMap('orange-sea-west', 5, 5);
    ok('A: the scene is really on the sea lane (no load rescue)', ow.mapId === 'orange-sea-west', 'mapId=' + ow.mapId);
    const tile = findTile(ow, ',');
    ok('A: orange-sea-west has its islet grass tile', !!tile);
    ok('A: shipped data carries no land table on the lane', !('table' in ow.map.encounters));
    ow.map.encounters.rate = 1; // test scaffolding: deterministic roll
    const threw = stepOn(ow, tile.x, tile.y);
    ok('A: stepping on the islet tile does not throw', !threw, threw && String(threw));
    ok('A: no encounter is staged on the sea lane', !ow.enc && !inWildBattle());
  }

  // ---- B. the base-branch guard holds even with an empty table ----
  {
    const ow = gotoMap('orange-sea-west', 5, 5);
    const tile = findTile(ow, ',');
    ow.map.encounters.table = []; // scaffolding: the pre-fix shipped shape
    ow.map.encounters.rate = 1;
    const threw = stepOn(ow, tile.x, tile.y);
    ok('B: an empty land table cannot throw through the grass branch', !threw, threw && String(threw));
    ok('B: an empty land table starts no battle', !ow.enc && !inWildBattle());
    // Direct proof the guard lives in startEncounter itself, not in
    // some branch declining to call it:
    let directThrew = null;
    try { ow.startEncounter(); } catch (e) { directThrew = e; }
    ok('B: startEncounter() on an empty table is a no-op, not a throw', !directThrew && !ow.enc, directThrew && String(directThrew));
    delete ow.map.encounters.table;
  }

  // ---- C. the systems-branch guard: dungeon floor, empty table ----
  {
    const ow = gotoMap('rocktunnel', 2, 2);
    const tile = findFloorTile(ow);
    ok('C: rocktunnel has dungeon floor tiles', !!tile);
    ow.map.encounters.table = []; // scaffolding
    ow.map.encounters.rate = 1;
    const threw = stepOn(ow, tile.x, tile.y);
    ok('C: an empty dungeon table cannot throw through sysEncounterStep', !threw, threw && String(threw));
    ok('C: an empty dungeon table starts no battle', !inWildBattle());
  }

  // ---- D. lake-of-rage: grassground rolls the authored land table ----
  {
    // Scaffolding: entering the lake auto-runs the scripted Red
    // WRATHWYRM event (ev_johto_redgyarados) on a pre-story save;
    // this case grades the random land table, so it enters on a
    // post-story save where that appointment is already resolved.
    st.story.flags.red_gyarados_done = true;
    const ow = gotoMap('lake-of-rage', 5, 15);
    // The shore meadow (rows 15-16) is the authored land-table ground;
    // the lake islet '_' tiles further north are dressing on water.
    // Wave 3: the meadow fires through the map's own opt-in —
    // encounters.grassKinds names grassground; the global set no
    // longer carries it (cases F/G prove the other side).
    ok('D: lake-of-rage opts in via encounters.grassKinds', Array.isArray(ow.map.encounters.grassKinds) && ow.map.encounters.grassKinds.includes('grassground'),
      'grassKinds=' + JSON.stringify(ow.map.encounters.grassKinds));
    const tile = findTile(ow, '_', 15);
    ok('D: lake-of-rage has grassground shore tiles', !!tile);
    ow.map.encounters.rate = 1;
    const threw = stepOn(ow, tile.x, tile.y);
    ok('D: stepping on grassground does not throw', !threw, threw && String(threw));
    ok('D: grassground rolls a wild battle', awaitBattle());
    const table = ow.map.encounters.table.map((e) => e.species);
    ok('D: the foe comes from the authored land table', inWildBattle() && table.includes(game.scenes.top.foe.speciesId),
      inWildBattle() ? 'foe=' + game.scenes.top.foe.speciesId : 'no battle');
  }

  // ---- E. frontierhub: grass-kind tiles, no table — silence ----
  {
    const ow = gotoMap('frontierhub', 5, 5);
    ok('E: frontierhub carries no encounters block', !ow.map.encounters);
    for (const ch of [',', '_']) {
      const tile = findTile(ow, ch);
      ok('E: frontierhub has a ' + ch + ' tile to step on', !!tile);
      if (tile) {
        const threw = stepOn(ow, tile.x, tile.y);
        ok('E: stepping on ' + ch + ' with no table does not throw', !threw, threw && String(threw));
        ok('E: stepping on ' + ch + ' with no table rolls nothing', !inWildBattle());
      }
    }
  }

  // ---- F. lake-verity (wave 3): grassground inert, ',' rolls ----
  {
    const ow = gotoMap('lake-verity', 5, 5);
    const tile = findTile(ow, '_');
    ok('F: lake-verity has grassground field tiles', !!tile);
    ow.map.encounters.rate = 1;
    const threw = stepOn(ow, tile.x, tile.y);
    ok('F: stepping on grassground does not throw', !threw, threw && String(threw));
    ok('F: grassground rolls nothing (restored ground texture)', !ow.enc && !inWildBattle());
    const gtile = findTile(ow, ',');
    ok('F: lake-verity has tall-grass patches', !!gtile);
    const threw2 = stepOn(ow, gtile.x, gtile.y);
    ok('F: stepping on tall grass does not throw', !threw2, threw2 && String(threw2));
    ok('F: tall grass still rolls a wild battle', awaitBattle());
    const table = ow.map.encounters.table.map((e) => e.species);
    ok('F: the foe comes from the map land table', inWildBattle() && table.includes(game.scenes.top.foe.speciesId),
      inWildBattle() ? 'foe=' + game.scenes.top.foe.speciesId : 'no battle');
  }

  // ---- G. mt-silver (wave 3): '_' quiet, ',' rolls ----
  {
    const ow = gotoMap('mt-silver', 5, 5);
    const tile = findTile(ow, '_');
    ok('G: mt-silver has grassground tiles', !!tile);
    ow.map.encounters.rate = 1;
    const threw = stepOn(ow, tile.x, tile.y);
    ok('G: stepping on grassground does not throw', !threw, threw && String(threw));
    ok('G: grassground rolls nothing on an overshoot map', !ow.enc && !inWildBattle());
    const gtile = findTile(ow, ',');
    ok('G: mt-silver has tall-grass patches', !!gtile);
    const threw2 = stepOn(ow, gtile.x, gtile.y);
    ok('G: stepping on tall grass does not throw', !threw2, threw2 && String(threw2));
    ok('G: tall grass still rolls a wild battle', awaitBattle());
    const table = ow.map.encounters.table.map((e) => e.species);
    ok('G: the foe comes from the map land table', inWildBattle() && table.includes(game.scenes.top.foe.speciesId),
      inWildBattle() ? 'foe=' + game.scenes.top.foe.speciesId : 'no battle');
  }

  console.log('GRASS-ENCOUNTERS-TOTAL ' + pass + '/' + (pass + fail));
})();
`;
const logs = [];
const orig = console.log;
console.log = (...a) => { logs.push(a.join(' ')); orig(...a); };
try { eval(gameJs + driver); } finally { console.log = orig; }
const total = logs.find((l) => l.startsWith('GRASS-ENCOUNTERS-TOTAL'));
const fails = logs.filter((l) => l.startsWith('FAIL'));
console.log('\ngrass-encounters-checks: ' + (total || 'CRASHED') + (fails.length ? ' — failures: ' + fails.join('; ') : ''));
process.exit(fails.length || !total ? 1 : 0);
