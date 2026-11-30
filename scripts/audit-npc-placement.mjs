// audit-npc-placement.mjs — NPC placement census: every authored
// NPC stands on a tile the player can walk on (skills-audit fix
// wave 4, 2026-11-29; fault-hunt round 3 finding m1, uplift U12).
//
// The bug class this guards: map dressing waves re-terrain tiles
// (props, lamps, rocks, water) without re-seating the NPCs authored
// against the old floor — the NPC stays talkable (interaction is
// adjacency-based) and gates nothing, so the fault is invisible to
// reachability and story audits; it only shows on screen, as a
// sailor standing on a lamp or a keeper standing on open water.
// Round 3's census found 11 of 603: two on water (r218's causeway
// keeper one row below the deck; r227's ash walker on a shoreline
// water tile) and nine on prop tiles (lamp / rock / lifering /
// sign / coil / underelm / honeytree). Wave 4 reseated all 11 onto
// the adjacent floor tile each was dressed against.
//
// The rule is the shipped movement law: a tile is standable iff
// its glyph is in WALKABLE (src/data/maps.mjs) — the same base set
// OverworldScene.walkable() consults (its dynamic extras, cut
// trees and surf-state water, are runtime states, not authored
// placements, and never legitimize a static seat).
//
// Exemptions are an ENUMERATED list with a printed reason per NPC
// — no class rules. An exemption is only valid while that exact
// NPC (map + name) still stands on a non-walkable tile: a stale
// exemption (NPC moved, renamed, or now on walkable ground) fails,
// so the list cannot rot. The list is EMPTY today: no authored NPC
// has a legitimate reason to stand on a non-walkable tile (a ferry
// captain belongs on the pier floor beside his boat, not on the
// lamp next to it).
//
// Usage: node scripts/audit-npc-placement.mjs
// Exit 0 = every NPC standable (or enumerated-exempt); 1 = failures.

import { MAPS, WALKABLE } from '../src/data/maps.mjs';
import { MAPS2 } from '../src/data/maps2.mjs';
import { MAPS3 } from '../src/data/maps3.mjs';
import { MAPS4 } from '../src/data/maps4.mjs';
import { MAPS5 } from '../src/data/maps5.mjs';
import { MAPS6 } from '../src/data/maps6.mjs';
import { MAPS7 } from '../src/data/maps7.mjs';
import { MAPS8 } from '../src/data/maps8.mjs';
import { MAPS9 } from '../src/data/maps9.mjs';
import { TILE_CHARS } from '../src/engine/tiles.mjs';

Object.assign(MAPS, MAPS2, MAPS3, MAPS4, MAPS5, MAPS6, MAPS7, MAPS8, MAPS9);

// Enumerated exemptions: { map, name, reason }. EMPTY — see header.
const EXEMPTIONS = [
];

const failures = [];
const exemptSeen = new Set();
let total = 0;
let exemptCount = 0;

for (const [id, m] of Object.entries(MAPS)) {
  if (!m || !Array.isArray(m.npcs) || !Array.isArray(m.rows)) continue;
  for (const n of m.npcs) {
    total++;
    const row = m.rows[n.y];
    const glyph = row !== undefined ? row[n.x] : undefined;
    if (glyph !== undefined && WALKABLE.has(glyph)) continue;
    const key = id + '|' + n.name;
    const ex = EXEMPTIONS.find((e) => e.map === id && e.name === n.name);
    if (ex) {
      if (exemptSeen.has(key)) failures.push(`duplicate exemption for ${key}`);
      exemptSeen.add(key);
      exemptCount++;
      continue;
    }
    const kind = glyph === undefined ? '(out of bounds)' : (TILE_CHARS[glyph] || 'unknown-kind');
    failures.push(`${id}: ${n.name} at (${n.x},${n.y}) stands on ${glyph === undefined ? 'no tile' : `'${glyph}' (${kind})`} — not walkable`);
  }
}

// Stale exemptions fail: an entry whose NPC no longer stands on a
// non-walkable tile (moved, renamed, or reseated) must be removed.
for (const e of EXEMPTIONS) {
  if (!exemptSeen.has(e.map + '|' + e.name)) {
    failures.push(`stale exemption: ${e.map}|${e.name} — no NPC by that name stands on a non-walkable tile there`);
  }
}

if (failures.length) {
  console.log('audit-npc-placement: FAIL');
  for (const f of failures) console.log('  FAIL  ' + f);
  console.log(`audit-npc-placement: ${total} NPCs censused, ${failures.length} failure(s)`);
  process.exit(1);
}
console.log(`audit-npc-placement: PASS — ${total} NPCs censused, ${total - exemptCount} on walkable tiles, ${exemptCount} exempt (enumerated)`);
