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
// Wave 3 closes the hole round 2 found in wave 2 (fault hunt
// round 2, M1): wave 2 put grassground ('_') in the GLOBAL
// TALL_GRASS_KINDS to light Lake of Rage, but grassground is the
// ground/path texture on 11 other table-carrying maps — their
// trigger share of walkable ground exploded (sky-pillar to 100%,
// mt-silver to ~92% on the round-2 census). Liveness was restored
// at the cost of density, and this gate had no density dimension
// to see it. Rules now: (a) TALL_GRASS_KINDS is back to the
// pre-wave-2 base set ({grass} — the ',' patch kind); grassground
// is a ground texture, NOT encounter terrain, exactly as the
// pre-wave-2 source defined it. (b) A map whose meadow genuinely
// is grassground opts in PER MAP via encounters.grassKinds — an
// enumerated census (GRASS_OPT_IN below), today exactly one map:
// lake-of-rage, whose shore meadow was authored in grassground
// from its first commit. The engine's grass branches consume the
// shared predicate isTallGrassKind(kind, enc) (tiles.mjs), which
// is the base set plus the map's own opt-in — no other map can
// inherit the trigger by dressing cells. (c) DENSITY: every map
// with a live land table carries an enumerated bound
// (DENSITY_BOUNDS below) — its trigger share of walkable ground
// (trigger tiles through ANY land branch / walkable tiles:
// WALKABLE glyphs plus floor-class dressed glyphs) under
// pre-wave-2 semantics; lake-of-rage's bound is its opt-in share.
// A live map with no enumerated bound fails, a bound whose map is
// no longer live fails as stale, and a share above its bound
// (beyond rounding tolerance) fails — a future kind-set or
// dressing change that ignites ground wholesale turns this gate
// red instead of shipping as a pacing regression.
//
// Liveness mirror (from overworld.mjs + overworld-systems.mjs):
//   land table: a tall-grass-kind tile (isTallGrassKind via
//               TILE_CHARS — the TALL_GRASS_KINDS base set plus
//               the map's own encounters.grassKinds opt-in; base
//               branch, any map with a table);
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
import { MAPS, WALKABLE } from '../src/data/maps.mjs';
import { MAPS2 } from '../src/data/maps2.mjs';
import { MAPS3 } from '../src/data/maps3.mjs';
import { MAPS4 } from '../src/data/maps4.mjs';
import { MAPS5 } from '../src/data/maps5.mjs';
import { MAPS6 } from '../src/data/maps6.mjs';
import { MAPS7 } from '../src/data/maps7.mjs';
import { MAPS8 } from '../src/data/maps8.mjs';
import { MAPS9 } from '../src/data/maps9.mjs';
Object.assign(MAPS, MAPS2, MAPS3, MAPS4, MAPS5, MAPS6, MAPS7, MAPS8, MAPS9);
import { TILE_CHARS, ALL_FLOOR_KINDS, TALL_GRASS_KINDS, isTallGrassKind } from '../src/engine/tiles.mjs';

// The audit consumes the SAME kind sets and predicate the engine
// does (ALL_FLOOR_KINDS / TALL_GRASS_KINDS / isTallGrassKind,
// tiles.mjs) — if a future kind family ships without joining
// those unions, its maps fail here, not silently.
const FLOOR_KINDS = ALL_FLOOR_KINDS;
const BASE_FLOOR_KINDS = new Set(['cavefloor', 'towerfloor', 'silphfloor', 'plantfloor', 'housefloor']);
function isDungeonFloor(ch) {
  if (ch === '.' || ch === 'R') return true;
  const kind = TILE_CHARS[ch];
  return !!kind && (BASE_FLOOR_KINDS.has(kind) || FLOOR_KINDS.has(kind));
}
// Effective tall grass FOR A MAP: the shared engine predicate —
// base kind set plus the map's own encounters.grassKinds opt-in.
function isTallGrass(ch, m) {
  return isTallGrassKind(TILE_CHARS[ch], m && m.encounters);
}
function isWalkable(ch) {
  const kind = TILE_CHARS[ch];
  return WALKABLE.has(ch) || BASE_FLOOR_KINDS.has(kind) || FLOOR_KINDS.has(kind);
}

let failures = 0;
const fail = (msg) => { failures++; console.log('FAIL ' + msg); };

// ---------- engine branches: the mirror's other half ----------
const SYSTEMS = readFileSync(new URL('../src/game/overworld-systems.mjs', import.meta.url), 'utf8');
if (!/ALL_FLOOR_KINDS/.test(SYSTEMS)) fail('engine: overworld-systems.mjs does not consume ALL_FLOOR_KINDS — the dungeon encounter branch is gone or rewired');
if (!/isDungeonFloor/.test(SYSTEMS)) fail('engine: no isDungeonFloor test in overworld-systems.mjs — the dungeon encounter branch is gone or rewired');
if (!/enc\.cave \|\| this\.map\.indoor \|\| this\.map\.underwater/.test(SYSTEMS)) fail('engine: the dungeon branch gate (enc.cave || map.indoor || map.underwater) not found in overworld-systems.mjs');
if (/enc\.cave && \(t === '\.' \|\| t === 'R'\)/.test(SYSTEMS)) fail("engine: the legacy cave branch (enc.cave && '.'/'R' glyphs) is back — raw-glyph triggering is the BUG-010 class");
if (!/isTallGrassKind/.test(SYSTEMS)) fail('engine: overworld-systems.mjs does not consume isTallGrassKind — the safari branch is not kind-matched');
if (/\(t === ',' \|\| TILE_CHARS\[t\] === 'marshbog'\)/.test(SYSTEMS)) fail("engine: the safari branch keys tall grass on the raw ',' glyph again — kind-matching (isTallGrassKind) is the law");
const OVERWORLD = readFileSync(new URL('../src/game/overworld.mjs', import.meta.url), 'utf8');
if (!/isTallGrassKind/.test(OVERWORLD)) fail('engine: overworld.mjs does not consume isTallGrassKind — the base grass branch is not kind-matched (the lake-of-rage class)');
if (/t === ',' && this\.map\.encounters/.test(OVERWORLD)) fail("engine: the base grass branch keys on the raw ',' glyph again — kind-matching (isTallGrassKind) is the law");
// Wave 3: the shared predicate and the global set, asserted at
// runtime against the imported tiles module (stronger than a
// source pattern — this is the exact code the engine runs).
const TILES_SRC = readFileSync(new URL('../src/engine/tiles.mjs', import.meta.url), 'utf8');
if (!/grassKinds/.test(TILES_SRC)) fail('tiles: isTallGrassKind does not consult encounters.grassKinds — the per-map opt-in is gone');
if (!/isTallGrassKind\(TILE_CHARS\[t\], enc\)/.test(SYSTEMS)) fail('engine: the safari branch does not pass the map encounters block (enc) to isTallGrassKind — the per-map opt-in cannot reach the safari branch');
if (!/isTallGrassKind\(TILE_CHARS\[t\], this\.map\.encounters\)/.test(OVERWORLD)) fail('engine: the base grass branch does not pass this.map.encounters to isTallGrassKind — the per-map opt-in cannot reach the base grass branch');
if (TALL_GRASS_KINDS.has('grassground')) fail("tiles: 'grassground' is in the GLOBAL TALL_GRASS_KINDS again — the wave-2 density regression (ground texture igniting 11 maps); grassground triggers only via a per-map encounters.grassKinds opt-in");
if (!isTallGrassKind('grass', null)) fail("tiles: isTallGrassKind('grass', null) is false — the base ',' patch kind must always trigger");
if (isTallGrassKind('grassground', null)) fail("tiles: isTallGrassKind('grassground', null) is true — grassground must stay inert without a map opt-in");
if (!isTallGrassKind('grassground', { grassKinds: ['grassground'] })) fail("tiles: isTallGrassKind ignores encounters.grassKinds — the lake-of-rage opt-in cannot fire");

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

// Enumerated grass opt-ins (wave 3) — the ONLY maps whose
// encounters.grassKinds may add trigger kinds beyond the global
// TALL_GRASS_KINDS base set, each with its reviewed reason. The
// census is exact in both directions: a map opting in unlisted
// fails, a listed map whose opt-in changed or vanished fails.
// Do not extend without the same review: the map's grass terrain
// must be a genuine meadow (its catching ground by design), not a
// ground/path texture other maps share.
const GRASS_OPT_IN = {
  'lake-of-rage': { kinds: ['grassground'], reason: "the shore meadow was authored in grassground from the map's first commit — the meadow IS the catching ground; grassground everywhere else is ground texture" },
};

// Enumerated density bounds (wave 3) — for every map with a live
// land table, the maximum trigger share of walkable ground, in
// percent (one decimal). Derived from pre-wave-2 semantics
// (','-only grass + the wave-1 dungeon branch + safari marsh) on
// the merged data; lake-of-rage's bound is its opt-in share. The
// comparison tolerates 0.6pp for the one-decimal rounding. A live
// map with no entry fails (derive and add with review); an entry
// whose map is no longer live fails as stale.
const DENSITY_TOLERANCE_PP = 0.6;
const DENSITY_BOUNDS = {
'aqua-hideout': 99.1, 'azalea': 3.6, 'bell-tower-1': 93.3, 'bell-tower-2': 97.7,
'blackthorn': 3.9, 'burned-tower-1': 98.0, 'burned-tower-2': 99.5, 'cave-of-origin': 99.1,
'ceruleancave': 94.8, 'cherrygrove': 1.5, 'cianwood': 2.4, 'dark-cave': 100.0,
'dewford': 2.4, 'distortion-abyss': 99.7, 'distortion-depths': 99.7, 'distortion-entrance': 99.6,
'distortion-falls': 100.0, 'distortion-isles': 99.4, 'distortion-platform': 92.8, 'dragons-den': 100.0,
'ecruteak': 5.1, 'eterna': 1.8, 'eterna-forest': 24.0, 'evergrande': 6.8,
'fallarbor': 2.2, 'fiery-path': 94.1, 'fire-isle': 6.4, 'fortree': 2.0,
'fuego-ironworks': 97.5, 'fullmoon-island': 13.2, 'goldenrod': 3.4, 'granite-cave': 100.0,
'great-marsh-east': 7.7, 'great-marsh-north': 6.1, 'great-marsh-west': 8.5, 'hearthome': 1.6,
'ice-isle': 6.2, 'ice-path-1': 99.7, 'ice-path-2': 99.7, 'ilex-forest': 18.5,
'iron-island': 15.4, 'iron-island-mine': 100.0, 'jagged-pass': 17.2, 'jubilife': 1.4,
'kumquat': 6.6, 'lake-acuity': 9.9, 'lake-acuity-cave': 100.0, 'lake-of-rage': 87.5,
'lake-valor': 9.7, 'lake-valor-cave': 100.0, 'lake-verity': 10.7, 'lake-verity-cave': 100.0,
'lavaridge': 2.9, 'lightning-isle': 6.3, 'lilycove': 4.5, 'littleroot': 2.9,
'lost-tower': 98.9, 'magma-hideout': 92.1, 'mahogany': 4.7, 'mansion': 98.6,
'mauville': 3.4, 'meteor-falls': 100.0, 'mikan': 7.1, 'moon1': 98.3,
'moon2': 98.3, 'moro': 7.5, 'mossdeep': 6.8, 'mt-chimney': 13.8,
'mt-coronet-central': 99.6, 'mt-coronet-north': 100.0, 'mt-coronet-south': 100.0, 'mt-mortar-1': 99.5,
'mt-mortar-2': 99.5, 'mt-pyre': 61.4, 'mt-silver': 6.8, 'mt-silver-cave': 97.4,
'national-park': 13.5, 'navel': 7.1, 'newbark': 3.1, 'newmoon-island': 13.9,
'old-chateau': 98.0, 'oldale': 3.8, 'olivine': 1.2, 'oreburgh': 1.8,
'oreburgh-mine': 100.0, 'pacifidlog': 4.7, 'petalburg': 2.9, 'petalburg-woods': 20.1,
'powerplant': 99.3, 'pummelo': 5.5, 'r101': 15.3, 'r102': 12.8,
'r103': 7.4, 'r104': 15.8, 'r110': 14.5, 'r111': 10.2,
'r112': 11.8, 'r113': 12.7, 'r114': 11.5, 'r115': 14.7,
'r116': 12.5, 'r117': 9.2, 'r118': 13.0, 'r119': 12.7,
'r120': 16.2, 'r121': 15.1, 'r122': 10.7, 'r123': 9.7,
'r124-underwater': 97.1, 'r126-underwater': 97.7, 'r127-underwater': 97.0, 'r128-underwater': 98.0,
'r201': 13.8, 'r202': 13.9, 'r203': 12.0, 'r204': 15.7,
'r205': 14.6, 'r206': 15.0, 'r207': 14.3, 'r208': 15.0,
'r209': 14.4, 'r210': 14.0, 'r210-north': 19.9, 'r211': 12.7,
'r212': 13.4, 'r212-south': 12.8, 'r213': 15.8, 'r214': 15.0,
'r215': 12.5, 'r216': 10.7, 'r217': 11.5, 'r221': 15.4,
'r222': 17.0, 'r224': 14.7, 'r225': 14.9, 'r226': 17.9,
'r227': 14.0, 'r228': 9.8, 'r29': 14.2, 'r30': 14.8,
'r31': 14.5, 'r32': 12.4, 'r33': 13.5, 'r34': 12.3,
'r35': 16.3, 'r36': 13.6, 'r37': 10.5, 'r38': 15.0,
'r39': 15.5, 'r42': 13.8, 'r43': 14.5, 'r44': 11.1,
'r45': 13.3, 'r46': 14.4, 'ravaged-path': 100.0, 'rocktunnel': 100.0,
'route-silver': 16.5, 'route1': 56.1, 'route10': 16.1, 'route11': 19.5,
'route12': 16.1, 'route15': 19.5, 'route16': 20.8, 'route19': 12.3,
'route2': 59.3, 'route20': 8.5, 'route22': 19.8, 'route3': 23.8,
'route4': 19.7, 'route5': 31.6, 'route6': 26.8, 'route7': 16.9,
'route8': 20.0, 'route9': 19.5, 'rustboro': 3.3, 'rusturf-tunnel': 100.0,
'safari': 24.5, 'scorched-slab': 82.5, 'seafloor-cavern': 93.3, 'seafoam': 92.0,
'sendoff-spring': 9.2, 'shamouti': 4.7, 'shoal-cave': 100.0, 'silvertown': 3.7,
'sky-pillar': 78.1, 'slateport': 2.6, 'slowpoke-well': 100.0, 'snowpoint': 1.2,
'solaceon': 2.0, 'solaceon-ruins': 100.0, 'sootopolis': 7.4, 'spring-path': 18.7,
'sprout-tower-1': 97.8, 'sprout-tower-2': 99.3, 'stark-interior': 100.0, 'stark-mountain': 12.2,
'sunnyshore': 3.0, 'tower1': 94.4, 'tower2': 96.3, 'trovita': 7.2,
'turnback-cave': 100.0, 'twinleaf': 2.2, 'union-cave': 99.0, 'valencia': 5.6,
'veilstone': 0.5, 'verdanturf': 6.1, 'victory-road': 100.0, 'victory-road-maris': 94.9,
'victoryroad': 100.0, 'violet': 9.0, 'wayward-cave': 100.0, 'whirl-islands-1': 99.5,
'whirl-islands-2': 98.6,
};

let withTables = 0, landLive = 0, landExempt = 0, waterLive = 0, waterInapplicable = 0;
const exemptUsed = new Set();
const densityUsed = new Set();
const tropDisclosure = [];

for (const [id, m] of Object.entries(MAPS)) {
  const enc = m.encounters;
  if (!enc || (!enc.table && !enc.water)) continue;
  withTables++;
  const h = {};
  for (const row of m.rows || []) for (const ch of row) h[ch] = (h[ch] || 0) + 1;
  const hasTallGrass = Object.keys(h).some((ch) => isTallGrass(ch, m));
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
    if (live) {
      landLive++;
      // Density (wave 3): a live table must also be PACED — its
      // trigger share of walkable ground may not exceed the
      // enumerated pre-wave-2 bound for this map. Trigger tiles
      // are counted through every land branch (effective tall
      // grass incl. the map's opt-in, safari marsh, dungeon
      // floors); walkable ground is WALKABLE glyphs plus
      // floor-class dressed glyphs.
      let walk = 0, trig = 0;
      for (const [ch, n] of Object.entries(h)) {
        if (!isWalkable(ch)) continue;
        walk += n;
        if (isTallGrass(ch, m)
          || (SAFARI_MAPS.has(id) && TILE_CHARS[ch] === 'marshbog')
          || (dungeonGated && isDungeonFloor(ch))) trig += n;
      }
      const bound = DENSITY_BOUNDS[id];
      if (bound === undefined) {
        fail(`${id}: live land table has NO enumerated density bound — derive its pre-wave-2 trigger share and add it to DENSITY_BOUNDS with review`);
      } else {
        densityUsed.add(id);
        if (walk > 0) {
          const share = (trig / walk) * 100;
          console.log(`density ${id}: ${share.toFixed(1)}% (bound ${bound.toFixed(1)}%)`);
          if (share > bound + DENSITY_TOLERANCE_PP) {
            fail(`${id}: encounter density ${share.toFixed(1)}% of walkable ground exceeds its enumerated bound ${bound.toFixed(1)}% — a kind-set or dressing change ignited ground (the wave-2 grassground class); restore patch-based pacing or re-derive the bound with review`);
          }
        }
      }
      continue;
    }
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

// Grass opt-in census (wave 3): encounters.grassKinds must match
// GRASS_OPT_IN exactly, in both directions — an unlisted opt-in
// is an unreviewed trigger expansion, a listed opt-in that
// changed or vanished is a stale census. Opted-in kinds must be
// real tile kinds.
const KNOWN_KINDS = new Set(Object.values(TILE_CHARS));
for (const [id, m] of Object.entries(MAPS)) {
  const actual = ((m.encounters && m.encounters.grassKinds) || []).slice().sort();
  const expected = ((GRASS_OPT_IN[id] && GRASS_OPT_IN[id].kinds) || []).slice().sort();
  if (actual.join('|') !== expected.join('|')) {
    fail(`${id}: encounters.grassKinds [${actual.join(', ')}] does not match the enumerated opt-in census [${expected.join(', ')}] — a per-map grass opt-in needs review and a GRASS_OPT_IN entry (or removal)`);
    continue;
  }
  for (const k of actual) {
    if (!KNOWN_KINDS.has(k)) fail(`${id}: encounters.grassKinds names '${k}', which is not a tile kind in TILE_CHARS`);
  }
  if (actual.length) console.log(`opt-in ${id}: encounters.grassKinds = [${actual.join(', ')}] — ${GRASS_OPT_IN[id].reason}`);
}

// Stale density bounds fail, same law as stale exemptions: an
// entry whose map lost its live land table (or vanished) must be
// removed in the same change that made it stale.
for (const id of Object.keys(DENSITY_BOUNDS)) {
  if (!densityUsed.has(id)) fail(`density bound for '${id}' is STALE — the map no longer has a live land table; remove the entry`);
}

console.log(`disclosed: tropgrass is not a trigger kind (intent unverified, never gated) — ${tropDisclosure.length} maps carry a land table beside tropgrass tiles: ${tropDisclosure.join('; ')}`);
console.log(`encounter tables: ${withTables} maps | land live ${landLive} | land exempt-enumerated ${landExempt} | water live ${waterLive} | water inapplicable ${waterInapplicable}`);
if (failures) { console.log(`audit-encounter-tables: ${failures} FAILURE(S)`); process.exit(1); }
console.log('audit-encounter-tables: PASS');
