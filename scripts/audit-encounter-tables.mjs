// audit-encounter-tables.mjs — encounter-table liveness guard
// (cave-encounters fix wave, 2026-11-18; landed with the skills-audit
// fix wave, 2026-11-29).
//
// The bug this guards: wild encounters keyed on RAW map glyphs
// ('.'/'R' for the cave branch, src/game/overworld-systems.mjs) while
// the NO-SAME-KIT re-dressing waves had replaced those floor glyphs
// with per-map floor KINDS — so every dungeon encounter table in the
// game silently died (65 maps, all regions; run 5's SEV-1, BUG-010 /
// BUG-012). The reachability audit could not see it: the tables
// existed, the maps were reachable, only the trigger glyphs were gone.
//
// This audit computes, for every map with an encounter table, whether
// at least one trigger tile exists ON THAT MAP under the engine's own
// branch rules (mirrored from overworld.mjs + overworld-systems.mjs):
//   land table: ',' tall grass (base branch) — any map;
//               marshbog kind on a safari-session map (session branch);
//               a dungeon-floor tile on a dungeon-gated map
//               (enc.cave || map.indoor || map.underwater) — the
//               dungeon branch, where a dungeon floor is a legacy
//               '.'/'R' glyph, a base floor kind (cavefloor & family),
//               or any kind classified 'floor' in a *_KIND_DEFS family.
//   water table: surf terrain '~'/'W' present (the water branch keys
//               on those glyphs directly, so presence == liveness).
// A land table with no trigger FAILS unless the map matches one of the
// enumerated vestigial exemptions below (generator-emitted tables on
// maps that author no encounter terrain by design). Every exemption
// prints its reason: a NEW dead table anywhere fails the gate instead
// of passing silently. A water table on a map with no water terrain
// is inapplicable, not dead — counted and printed, never silent.
//
// The mirror is only as good as the engine branch it mirrors, so —
// the audit-hm-grants teacher-pattern idiom — the engine side is
// asserted against source patterns: if the dungeon branch is deleted
// or rewired, this gate turns red even though the data still passes.
import { readFileSync } from 'node:fs';
import { MAPS } from '../src/data/maps.mjs';
import { MAPS2 } from '../src/data/maps2.mjs';
import { MAPS3 } from '../src/data/maps3.mjs';
import { MAPS4 } from '../src/data/maps4.mjs';
import { MAPS5 } from '../src/data/maps5.mjs';
import { MAPS6 } from '../src/data/maps6.mjs';
import { MAPS7 } from '../src/data/maps7.mjs';
import { MAPS8 } from '../src/data/maps8.mjs';
import { MAPS9 } from '../src/data/maps9.mjs';
Object.assign(MAPS, MAPS2, MAPS3, MAPS4, MAPS5, MAPS6, MAPS7, MAPS8, MAPS9);
import { TILE_CHARS, ALL_FLOOR_KINDS } from '../src/engine/tiles.mjs';

// The audit consumes the SAME floor set the engine does
// (ALL_FLOOR_KINDS, tiles.mjs) — if a future kind family ships
// without joining that union, its dungeons fail here, not silently.
const FLOOR_KINDS = ALL_FLOOR_KINDS;
const BASE_FLOOR_KINDS = new Set(['cavefloor', 'towerfloor', 'silphfloor', 'plantfloor', 'housefloor']);
function isDungeonFloor(ch) {
  if (ch === '.' || ch === 'R') return true;
  const kind = TILE_CHARS[ch];
  return !!kind && (BASE_FLOOR_KINDS.has(kind) || FLOOR_KINDS.has(kind));
}

let failures = 0;
const fail = (msg) => { failures++; console.log('FAIL ' + msg); };

// ---------- engine branch: the mirror's other half ----------
const ENGINE = readFileSync(new URL('../src/game/overworld-systems.mjs', import.meta.url), 'utf8');
if (!/ALL_FLOOR_KINDS/.test(ENGINE)) fail('engine: overworld-systems.mjs does not consume ALL_FLOOR_KINDS — the dungeon encounter branch is gone or rewired');
if (!/isDungeonFloor/.test(ENGINE)) fail('engine: no isDungeonFloor test in overworld-systems.mjs — the dungeon encounter branch is gone or rewired');
if (!/enc\.cave \|\| this\.map\.indoor \|\| this\.map\.underwater/.test(ENGINE)) fail('engine: the dungeon branch gate (enc.cave || map.indoor || map.underwater) not found in overworld-systems.mjs');
if (/enc\.cave && \(t === '\.' \|\| t === 'R'\)/.test(ENGINE)) fail("engine: the legacy cave branch (enc.cave && '.'/'R' glyphs) is back — raw-glyph triggering is the BUG-010 class");

// Safari session map set as shipped (overworld-systems: saf.maps ||
// ['safari'] — the Arden session's set is ['safari']).
const SAFARI_MAPS = new Set(['safari']);
// Named vestigial specials — outdoor maps whose tables are
// generator-emitted but which author no encounter terrain and are not
// towns-with-services or shore maps (those are rule-exempted below).
// Each entry is a deliberate, reviewed exemption; do not extend
// without the same review.
const NAMED_VESTIGIAL = {
  'amity-square': 'park — flowerfield floors, no encounter terrain authored',
  'spear-pillar': 'event summit — no random encounters by design',
  'pastoria': 'town marsh dressing — marshbog is a safari-session terrain, not a town trigger',
};

let withTables = 0, landLive = 0, landExempt = 0, waterLive = 0, waterInapplicable = 0;
const centerTowns = new Set();
for (const [id, m] of Object.entries(MAPS)) {
  for (const w of m.warps || []) if (w.to && w.to.map === 'center') centerTowns.add(id);
}

for (const [id, m] of Object.entries(MAPS)) {
  const enc = m.encounters;
  if (!enc || (!enc.table && !enc.water)) continue;
  withTables++;
  const h = {};
  for (const row of m.rows || []) for (const ch of row) h[ch] = (h[ch] || 0) + 1;
  const hasGrass = (h[','] || 0) > 0;
  const hasSurf = ((h['~'] || 0) + (h['W'] || 0)) > 0;
  const hasMarsh = Object.keys(h).some((ch) => TILE_CHARS[ch] === 'marshbog');
  const dungeonGated = !!(enc.cave || m.indoor || m.underwater);
  const hasDungeonFloor = Object.keys(h).some((ch) => isDungeonFloor(ch));

  if (enc.water) {
    if (hasSurf) waterLive++;
    else { waterInapplicable++; console.log(`note ${id}: water table inapplicable — no surf terrain on the map`); }
  }
  if (enc.table) {
    const live = hasGrass
      || (SAFARI_MAPS.has(id) && hasMarsh)
      || (dungeonGated && hasDungeonFloor);
    if (live) { landLive++; continue; }
    // A dungeon-gated map with a dead land table is the SEV-1 class
    // itself — never exemptable (several dungeons also carry surf
    // terrain and would otherwise slip into the shore exemption).
    if (dungeonGated) { fail(`${id}: DUNGEON encounter table resolves to no trigger tile on its own map (grass=${hasGrass} dungeonFloor=${hasDungeonFloor})`); continue; }
    // Vestigial exemptions (each prints; the gate stays honest).
    if (centerTowns.has(id)) { landExempt++; console.log(`exempt ${id}: town table — town authors no encounter terrain (grass is the only town trigger)`); continue; }
    if (enc.water && hasSurf) { landExempt++; console.log(`exempt ${id}: shore table — water table live, land table is shore flavor`); continue; }
    if (NAMED_VESTIGIAL[id]) { landExempt++; console.log(`exempt ${id}: ${NAMED_VESTIGIAL[id]}`); continue; }
    fail(`${id}: encounter table resolves to no trigger tile on its own map (grass=${hasGrass} dungeonGated=${dungeonGated} dungeonFloor=${hasDungeonFloor} marsh=${hasMarsh})`);
  }
}

console.log(`encounter tables: ${withTables} maps | land live ${landLive} | land exempt-vestigial ${landExempt} | water live ${waterLive} | water inapplicable ${waterInapplicable}`);
if (failures) { console.log(`audit-encounter-tables: ${failures} FAILURE(S)`); process.exit(1); }
console.log('audit-encounter-tables: PASS');
