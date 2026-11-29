// audit-encounter-tables.mjs — encounter-table liveness guard
// (cave-encounters fix wave, 2026-11-18; landed with the skills-audit
// fix wave, 2026-11-29; hardened by skills-audit fix wave 2, same day).
//
// The bug class this guards: wild encounters keyed on RAW map glyphs
// while the re-dressing waves replaced floor/grass glyphs with tile
// KINDS — so authored encounter tables silently died (the dungeon
// tables, run 5's SEV-1, BUG-010 / BUG-012). The reachability audit
// could not see it: the tables existed, the maps were reachable,
// only the trigger glyphs were gone.
//
// Wave 2 closed the two holes the post-wave fault hunt found in the
// wave-1 version of this gate (it classified liveness purely
// structurally and never looked at table CONTENT):
//   M1: four Amber sea lanes carried encounters.table = [] beside a
//       walkable ',' islet tile — the gate counted them "land live"
//       while the shipped engine crashed in pickWeighted([]) on a
//       won roll. Rule now: a present table (land or water) must be
//       NON-EMPTY, unconditionally — an empty table is a crash
//       vector, not flavor, and no exemption can cover it.
//   M2: Lake of Rage's authored land table (Lv 160-169, band-matched
//       to its own water table) was dead because its grass is the
//       grassground kind ('_') and the base grass branch keyed on
//       the raw ',' glyph — and the old rule-based "shore" exemption
//       waved it through. Rules now: (a) tall grass is matched by
//       tile KIND via TALL_GRASS_KINDS (tiles.mjs), the same shared
//       set the engine consumes; (b) exemptions are an ENUMERATED
//       list with a printed reason per map — no class rules — and an
//       exemption is only valid while the map authors NO tall-grass
//       terrain: a map with an authored table AND authored
//       tall-grass tiles can never hide behind an exemption (the
//       lake-of-rage tripwire). A stale exemption (map live, table
//       gone, map gone) fails too, so the list cannot rot.
//
// Liveness mirror (from overworld.mjs + overworld-systems.mjs):
//   land table: a tall-grass-kind tile (TALL_GRASS_KINDS via
//               TILE_CHARS — base branch, any map with a table);
//               marshbog kind on a safari-session map (session
//               branch); a dungeon-floor tile on a dungeon-gated map
//               (enc.cave || map.indoor || map.underwater — the
//               dungeon branch, where a dungeon floor is a legacy
//               '.'/'R' glyph, a base floor kind (cavefloor & family),
//               or any kind classified 'floor' in a *_KIND_DEFS
//               family).
//   water table: surf terrain '~'/'W' present (the water branch keys
//               on those glyphs directly, so presence == liveness).
// A water table on a map with no water terrain is inapplicable, not
// dead — counted and printed, never silent.
//
// DISCLOSED, not gated: tropgrass ('ẟ') patches on the Amber Isles
// are not a trigger kind (intent unverified — possibly deliberate
// decorative dressing). The census prints the affected maps so the
// fact cannot rot silently; it never fails on it.
//
// The mirror is only as good as the engine branches it mirrors, so —
// the audit-hm-grants teacher-pattern idiom — the engine side is
// asserted against source patterns: if a branch is deleted or
// rewired back to raw glyphs, this gate turns red even though the
// data still passes.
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
import { TILE_CHARS, ALL_FLOOR_KINDS, TALL_GRASS_KINDS } from '../src/engine/tiles.mjs';

// The audit consumes the SAME kind sets the engine does
// (ALL_FLOOR_KINDS / TALL_GRASS_KINDS, tiles.mjs) — if a future kind
// family ships without joining those unions, its maps fail here,
// not silently.
const FLOOR_KINDS = ALL_FLOOR_KINDS;
const BASE_FLOOR_KINDS = new Set(['cavefloor', 'towerfloor', 'silphfloor', 'plantfloor', 'housefloor']);
function isDungeonFloor(ch) {
  if (ch === '.' || ch === 'R') return true;
  const kind = TILE_CHARS[ch];
  return !!kind && (BASE_FLOOR_KINDS.has(kind) || FLOOR_KINDS.has(kind));
}
function isTallGrass(ch) {
  return TALL_GRASS_KINDS.has(TILE_CHARS[ch]);
}

let failures = 0;
const fail = (msg) => { failures++; console.log('FAIL ' + msg); };

// ---------- engine branches: the mirror's other half ----------
const SYSTEMS = readFileSync(new URL('../src/game/overworld-systems.mjs', import.meta.url), 'utf8');
if (!/ALL_FLOOR_KINDS/.test(SYSTEMS)) fail('engine: overworld-systems.mjs does not consume ALL_FLOOR_KINDS — the dungeon encounter branch is gone or rewired');
if (!/isDungeonFloor/.test(SYSTEMS)) fail('engine: no isDungeonFloor test in overworld-systems.mjs — the dungeon encounter branch is gone or rewired');
if (!/enc\.cave \|\| this\.map\.indoor \|\| this\.map\.underwater/.test(SYSTEMS)) fail('engine: the dungeon branch gate (enc.cave || map.indoor || map.underwater) not found in overworld-systems.mjs');
if (/enc\.cave && \(t === '\.' \|\| t === 'R'\)/.test(SYSTEMS)) fail("engine: the legacy cave branch (enc.cave && '.'/'R' glyphs) is back — raw-glyph triggering is the BUG-010 class");
if (!/TALL_GRASS_KINDS/.test(SYSTEMS)) fail('engine: overworld-systems.mjs does not consume TALL_GRASS_KINDS — the safari branch is not kind-matched');
if (/\(t === ',' \|\| TILE_CHARS\[t\] === 'marshbog'\)/.test(SYSTEMS)) fail("engine: the safari branch keys tall grass on the raw ',' glyph again — kind-matching (TALL_GRASS_KINDS) is the law");
const OVERWORLD = readFileSync(new URL('../src/game/overworld.mjs', import.meta.url), 'utf8');
if (!/TALL_GRASS_KINDS/.test(OVERWORLD)) fail('engine: overworld.mjs does not consume TALL_GRASS_KINDS — the base grass branch is not kind-matched (the lake-of-rage class)');
if (/t === ',' && this\.map\.encounters/.test(OVERWORLD)) fail("engine: the base grass branch keys on the raw ',' glyph again — kind-matching (TALL_GRASS_KINDS) is the law");

// Safari session map set as shipped (overworld-systems: saf.maps ||
// ['safari'] — the Arden session's set is ['safari']).
const SAFARI_MAPS = new Set(['safari']);

// Enumerated land-table exemptions — the ONLY maps whose land table
// may be dead, each with its reviewed reason. There are no class
// rules anymore (the wave-1 town/shore rules are what let Lake of
// Rage hide): a dead land table on any map not listed here fails,
// an entry whose map authors tall-grass terrain fails (authored
// table + authored terrain is content, not flavor), and an entry
// that stops applying fails as stale. Do not extend without the
// same review: the map must author NO tall-grass-kind tiles and its
// land table must be generator flavor, not an authored table.
const EXEMPT_LAND = {
  // Towns: paved/service maps; the generator town table is vestigial.
  'canalave': 'town — authors no tall-grass terrain; generator town table is vestigial',
  'celestic': 'town — authors no tall-grass terrain; generator town table is vestigial',
  'fight-area': 'post-game town — authors no tall-grass terrain; generator town table is vestigial',
  'floaroma': 'town — authors no tall-grass terrain; generator town table is vestigial',
  'pastoria': 'town marsh dressing — marshbog is a safari-session terrain, not a town trigger; authors no tall-grass terrain',
  'resort-area': 'post-game town — authors no tall-grass terrain; generator town table is vestigial',
  'sandgem': 'town — authors no tall-grass terrain; generator town table is vestigial',
  'survival-area': 'post-game town — authors no tall-grass terrain; generator town table is vestigial',
  // Sea routes and lanes: open water. The water table is the live
  // table; the land table is generator shore flavor and the map
  // authors no land encounter terrain at all.
  'r105': 'sea route — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r106': 'sea route — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r107': 'sea route — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r108': 'sea route — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r109': 'sea route — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r124': 'sea lane — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r125': 'sea lane — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r126': 'sea lane — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r127': 'sea lane — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r128': 'sea lane — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r129': 'sea lane — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r130': 'sea lane — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r131': 'sea lane — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r132': 'sea lane — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r133': 'sea lane — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r134': 'sea lane — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r218': 'sea route — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r219': 'sea route — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r220': 'sea route — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r223': 'sea route — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r229': 'sea route — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  'r230': 'sea route — open water; water table live, land table is generator shore flavor, no tall-grass terrain authored',
  // Shore / special locations.
  'flower-paradise': 'flowerfield island — water table live; its ground is flowerfield, not tall grass; land table is generator shore flavor',
  'pokemon-league': 'league shore — water table live; authors no tall-grass terrain, land table is generator shore flavor',
  'seabreak-path': 'shore path — water table live; authors no tall-grass terrain, land table is generator shore flavor',
  'amity-square': 'park — flowerfield floors, no encounter terrain authored',
  'spear-pillar': 'event summit — no random encounters by design',
};

let withTables = 0, landLive = 0, landExempt = 0, waterLive = 0, waterInapplicable = 0;
const exemptUsed = new Set();
const tropDisclosure = [];

for (const [id, m] of Object.entries(MAPS)) {
  const enc = m.encounters;
  if (!enc || (!enc.table && !enc.water)) continue;
  withTables++;
  const h = {};
  for (const row of m.rows || []) for (const ch of row) h[ch] = (h[ch] || 0) + 1;
  const hasTallGrass = Object.keys(h).some((ch) => isTallGrass(ch));
  const hasSurf = ((h['~'] || 0) + (h['W'] || 0)) > 0;
  const hasMarsh = Object.keys(h).some((ch) => TILE_CHARS[ch] === 'marshbog');
  const dungeonGated = !!(enc.cave || m.indoor || m.underwater);
  const hasDungeonFloor = Object.keys(h).some((ch) => isDungeonFloor(ch));
  const tropTiles = Object.keys(h).filter((ch) => TILE_CHARS[ch] === 'tropgrass').reduce((n, ch) => n + h[ch], 0);
  if (enc.table && tropTiles > 0) tropDisclosure.push(`${id} (${tropTiles} tropgrass tiles)`);

  // Content law (wave 2): a present table must be non-empty. An
  // empty land table beside a trigger tile is the M1 crash; an
  // empty table anywhere is a latent one. No exemption covers this.
  if (enc.table !== undefined && (!Array.isArray(enc.table) || enc.table.length === 0)) {
    fail(`${id}: land encounter table is EMPTY — a won roll on a trigger tile reaches pickWeighted([]) and throws (the orange-sea crash class); populate the table or remove the field`);
  }
  if (enc.water !== undefined && (!Array.isArray(enc.water) || enc.water.length === 0)) {
    fail(`${id}: water encounter table is EMPTY — a won surf roll reaches pickWeighted([]) and throws; populate the table or remove the field`);
  }

  if (enc.water) {
    if (hasSurf) waterLive++;
    else { waterInapplicable++; console.log(`note ${id}: water table inapplicable — no surf terrain on the map`); }
  }
  if (enc.table && enc.table.length) {
    const live = hasTallGrass
      || (SAFARI_MAPS.has(id) && hasMarsh)
      || (dungeonGated && hasDungeonFloor);
    if (live) { landLive++; continue; }
    // A dungeon-gated map with a dead land table is the SEV-1 class
    // itself — never exemptable (several dungeons also carry surf
    // terrain and would otherwise slip into a shore exemption).
    if (dungeonGated) { fail(`${id}: DUNGEON encounter table resolves to no trigger tile on its own map (tallGrass=${hasTallGrass} dungeonFloor=${hasDungeonFloor})`); continue; }
    // Enumerated exemptions only, each printed with its reason.
    if (EXEMPT_LAND[id]) {
      // The lake-of-rage tripwire: an exemption is void the moment
      // the map authors tall-grass terrain — authored terrain plus
      // an authored table is content that must be live, not flavor
      // that may be exempt.
      if (hasTallGrass) { fail(`${id}: exemption claimed ("${EXEMPT_LAND[id]}") but the map authors tall-grass terrain — an authored table on authored terrain must be LIVE, not exempt (the lake-of-rage class)`); continue; }
      exemptUsed.add(id); landExempt++;
      console.log(`exempt ${id}: ${EXEMPT_LAND[id]}`);
      continue;
    }
    fail(`${id}: encounter table resolves to no trigger tile on its own map (tallGrass=${hasTallGrass} dungeonGated=${dungeonGated} dungeonFloor=${hasDungeonFloor} marsh=${hasMarsh}) — and no enumerated exemption covers it`);
  }
}

// Stale exemptions fail: the list is a reviewed census, not a
// graveyard. An entry whose map went live, lost its table, or
// vanished must be removed in the same change that made it stale.
for (const id of Object.keys(EXEMPT_LAND)) {
  if (!exemptUsed.has(id)) fail(`exemption for '${id}' is STALE — the map no longer has a dead land table (live, table removed, or map gone); remove the entry`);
}

console.log(`disclosed: tropgrass is not a trigger kind (intent unverified, never gated) — ${tropDisclosure.length} maps carry a land table beside tropgrass tiles: ${tropDisclosure.join('; ')}`);
console.log(`encounter tables: ${withTables} maps | land live ${landLive} | land exempt-enumerated ${landExempt} | water live ${waterLive} | water inapplicable ${waterInapplicable}`);
if (failures) { console.log(`audit-encounter-tables: ${failures} FAILURE(S)`); process.exit(1); }
console.log('audit-encounter-tables: PASS');
