// audit-item-sources.mjs — item obtainability census guard
// (skills-audit fix wave 6, 2026-11-29; the wiring wave for U3, the
// skills audit's last carried Major).
//
// The bug class this guards: items that exist in the ITEMS catalog
// (and in the owner-kept Cheat Terminal, which stocks the whole
// table by pocket at $0) but have NO legitimate source in normal
// play — the Nov 18 unwired-objects audit counted 66 cheat-only
// items and 3 dead ones on the then-main, including 44 of 50 TMs,
// all three fishing rods, the bicycle, the Itemfinder, the Sun
// Stone (7 evolution edges hang on it), the PP ether line, the
// burn/ice heals, and the sell-treasures stardust/starpiece. The
// wiring sat on a stale branch for eleven days because no gate
// watched the census. This audit IS the census, permanently: it
// re-derives every item's legitimate sources from the shipped data
// and fails if any item is left with none.
//
// Legitimate source channels (the Cheat Terminal NEVER counts —
// it is the thing being guarded against):
//   start      the New Game starting bag (state.mjs freshState)
//   mart       an NPC mart stock array (openMart reads ITEMS price;
//              a minBadges row still counts — it is gated, not absent)
//   item-ball  a map items[] pickup      hidden   a map hidden[] pickup
//   npc-give   the data-driven one-time gift on a plain-dialogue NPC
//   story-give an EVENTS / LEGENDARY_ARCS step { give: { items } }
//   giveHM     a story { giveHM } step, resolved through HM_GRANTS
//   tale       a Town Tale reward ({ items } or { keepsake })
//   badge      a TRAINERS def's badge award (the earned state is the
//              badges.<set> array + flag; the ITEMS row is its record)
//   system     a named code grant (apricorn trees / Kurt crafting,
//              the Preserve gate, the pharmacy errand, the finale
//              grant, ...) — each entry below carries a source
//              PATTERN asserted against the game code, the
//              audit-hm-grants idiom: if the grant code is deleted
//              or rewired, this gate turns red even though the data
//              still passes.
//
// Exemptions are ENUMERATED with a printed reason — no class rules —
// and a stale exemption (item now sourced, or item gone) fails, so
// the list cannot rot. Today's exemptions: the four vestigial HM
// items whose moves ship through learnsets + badge gates instead
// (hm03/hm06/hm07 have real grants and are NOT exempt), and the
// three owner-ordered Cheat Shop collectibles that were authored
// with no game system on purpose.
import { readFileSync } from 'node:fs';
import { ITEMS, HM_GRANTS } from '../src/data/items.mjs';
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
import { QUESTS } from '../src/data/quests.mjs';
import { EVENTS, LEGENDARY_ARCS } from '../src/data/story-kanto.mjs';
import { ORANGE_EVENTS, ORANGE_LEGENDARY_ARCS, ORANGE_TRAINERS } from '../src/data/story-orange.mjs';
import { JOHTO_EVENTS, JOHTO_LEGENDARY_ARCS, JOHTO_TRAINERS, JOHTO_TALES } from '../src/data/story-johto.mjs';
import { HOENN_EVENTS, HOENN_LEGENDARY_ARCS, HOENN_TRAINERS, HOENN_TALES } from '../src/data/story-hoenn.mjs';
import { SINNOH_EVENTS, SINNOH_LEGENDARY_ARCS, SINNOH_TRAINERS, SINNOH_TALES } from '../src/data/story-sinnoh.mjs';
import { TRAINERS as TRAINERS_BASE } from '../src/data/maps.mjs';
import { TRAINERS3 } from '../src/data/maps3.mjs';
import { TRAINERS4 } from '../src/data/maps4.mjs';

const ALL_QUESTS = { ...QUESTS, ...JOHTO_TALES, ...HOENN_TALES, ...SINNOH_TALES };
const ALL_EVENTS = { ...EVENTS, ...ORANGE_EVENTS, ...JOHTO_EVENTS, ...HOENN_EVENTS, ...SINNOH_EVENTS };
const ALL_ARCS = { ...LEGENDARY_ARCS, ...ORANGE_LEGENDARY_ARCS, ...JOHTO_LEGENDARY_ARCS, ...HOENN_LEGENDARY_ARCS, ...SINNOH_LEGENDARY_ARCS };
const ALL_TRAINERS = { ...TRAINERS_BASE, ...TRAINERS3, ...TRAINERS4, ...ORANGE_TRAINERS, ...JOHTO_TRAINERS, ...HOENN_TRAINERS, ...SINNOH_TRAINERS };

const failures = [];
const sources = new Map();
const dangling = [];
function add(id, kind, where) {
  if (!ITEMS[id]) { dangling.push(`${id} (via ${kind} at ${where})`); return; }
  if (!sources.has(id)) sources.set(id, []);
  sources.get(id).push({ kind, where });
}

// ---- start bag (state.mjs freshState literal, asserted) ----
const stateSrc = readFileSync(new URL('../src/game/state.mjs', import.meta.url), 'utf8');
if (!/bag:\s*\{\s*pokeball:\s*10,\s*potion:\s*3,\s*townmap:\s*1\s*\}/.test(stateSrc)) {
  failures.push('state.mjs starting-bag literal changed shape — re-derive the start sources in this audit');
}
add('pokeball', 'start', 'state.mjs freshState');
add('potion', 'start', 'state.mjs freshState');
add('townmap', 'start', 'state.mjs freshState');

// ---- deep scan for give / giveHM / tale-reward shapes ----
const HM_ITEM_BY_MOVE = {};
for (const g of Object.values(HM_GRANTS)) HM_ITEM_BY_MOVE[g.move] = g.item;
function scanGive(node, where, seen = new Set()) {
  if (!node || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  if (node.give && typeof node.give === 'object') {
    for (const id of Object.keys(node.give.items || {})) add(id, 'story-give', where);
    if (node.give.keepsake) add(node.give.keepsake, 'story-give', where);
  }
  if (typeof node.giveHM === 'string') {
    add(HM_ITEM_BY_MOVE[node.giveHM] || node.giveHM, 'giveHM', where);
  }
  if (node.reward && typeof node.reward === 'object') {
    for (const id of Object.keys(node.reward.items || {})) add(id, 'tale', where);
    if (node.reward.keepsake) add(node.reward.keepsake, 'tale', where);
  }
  for (const v of Object.values(node)) scanGive(v, where, seen);
}

// ---- maps: balls, hidden, mart stock, npc give ----
let slotsHosts = 0;
for (const [mapId, m] of Object.entries(MAPS)) {
  for (const b of m.items || []) if (b && b.item) add(b.item, 'item-ball', mapId);
  for (const h of m.hidden || []) if (h && h.item) add(h.item, 'hidden', mapId);
  for (const npc of m.npcs || []) {
    if (npc.mart && Array.isArray(npc.mart.stock)) for (const id of npc.mart.stock) add(id, 'mart', mapId);
    if (npc.give && npc.give.items) for (const id of Object.keys(npc.give.items)) add(id, 'npc-give', mapId + '/' + (npc.name || '?'));
    if (npc.slots) slotsHosts++;
  }
  // (No whole-map scanGive: a map's only give shapes are its NPCs'
  // `give` fields, counted above — scanning the map too would
  // double-count them as story-give. Story steps live in the
  // EVENTS/ARCS/tale folds scanned below.)
}
for (const [id, q] of Object.entries(ALL_QUESTS)) scanGive(q, 'tale:' + id);
for (const [id, e] of Object.entries(ALL_EVENTS)) scanGive(e, 'event:' + id);
for (const [id, a] of Object.entries(ALL_ARCS)) scanGive(a, 'arc:' + id);
for (const [tid, t] of Object.entries(ALL_TRAINERS)) {
  if (t && t.badge) add(t.badge, 'badge', 'trainer:' + tid);
}

// ---- code-grant systems: item -> [where, file, pattern] ----
const SYSTEMS = {
  redapricorn: ['apricorn trees', 'src/game/johto-systems.mjs', /APRICORN_TREES/],
  blueapricorn: ['apricorn trees', 'src/game/johto-systems.mjs', /APRICORN_TREES/],
  yellowapricorn: ['apricorn trees', 'src/game/johto-systems.mjs', /APRICORN_TREES/],
  greenapricorn: ['apricorn trees', 'src/game/johto-systems.mjs', /APRICORN_TREES/],
  pinkapricorn: ['apricorn trees', 'src/game/johto-systems.mjs', /APRICORN_TREES/],
  whiteapricorn: ['apricorn trees', 'src/game/johto-systems.mjs', /APRICORN_TREES/],
  blackapricorn: ['apricorn trees', 'src/game/johto-systems.mjs', /APRICORN_TREES/],
  levelball: ['Kurt crafting', 'src/game/johto-systems.mjs', /APRICORN_TO_BALL/],
  lureball: ['Kurt crafting', 'src/game/johto-systems.mjs', /APRICORN_TO_BALL/],
  moonball: ['Kurt crafting', 'src/game/johto-systems.mjs', /APRICORN_TO_BALL/],
  friendball: ['Kurt crafting', 'src/game/johto-systems.mjs', /APRICORN_TO_BALL/],
  loveball: ['Kurt crafting', 'src/game/johto-systems.mjs', /APRICORN_TO_BALL/],
  fastball: ['Kurt crafting', 'src/game/johto-systems.mjs', /APRICORN_TO_BALL/],
  heavyball: ['Kurt crafting', 'src/game/johto-systems.mjs', /APRICORN_TO_BALL/],
  hm03: ['Harbourmaster Doss teaching, Lotus Cove', 'src/data/items.mjs', /surf:\s*\{\s*item:\s*'hm03'/],
  secretpotion: ['Tidewall pharmacy errand', 'src/game/johto-actors.mjs', /bag\.secretpotion = \(st\.bag\.secretpotion \|\| 0\) \+ 1/],
  clearbell: ['Lantern Kimono sisters', 'src/game/johto-actors.mjs', /bag\.clearbell = \(st\.bag\.clearbell \|\| 0\) \+ 1/],
  gsball: ['Ivy shrine event', 'src/game/johto-actors.mjs', /bag\.gsball = \(st\.bag\.gsball \|\| 0\) \+ 1/],
  oaksletter: ['post-Conference Rowan grant', 'src/game/overworld-systems.mjs', /bag\.oaksletter = \(st\.bag\.oaksletter \|\| 0\) \+ 1/],
  oddkeystone: ['Route 209 traveller grant', 'src/game/overworld-systems.mjs', /bag\.oddkeystone = \(st\.bag\.oddkeystone \|\| 0\) \+ 1/],
  azureflute: ['arc finale grant', 'src/data/arcs.mjs', /FINALE_GRANT_ITEM_ID = 'azureflute'/],
  winnerstrophy: ['Amber League award', 'src/game/overworld-systems.mjs', /bag\.winnerstrophy = 1/],
  xpcandy: ['spar + keepsake IOU/dupe conversion', 'src/game/overworld-systems.mjs', /bag\.xpcandy = \(st\.bag\.xpcandy \|\| 0\) \+/],
  safariball: ['Bramble Preserve gate issue', 'src/game/overworld-systems.mjs', /bag\.safariball = \(g\.state\.bag\.safariball \|\| 0\) \+ balls/],
  championsribbon: ['Hall of Fame gift', 'src/game/overworld-systems.mjs', /grantKeepsake\(g\.state, 'championsribbon'\)/],
  risingbadge: ['Cragmoor elder-test award', 'src/game/johto-actors.mjs', /badges\.johto\.push\('risingbadge'\)/],
  coin: ['Game Corner slots economy', 'src/game/overworld-systems.mjs', /bag\.coin = \(g\.state\.bag\.coin \|\| 0\) \+ 50/],
  coincase: ['first slots coin purchase (openSlots)', 'src/game/overworld-systems.mjs', /bag\.coincase = 1/],
  bicycle: ['Bike Voucher exchange, Signal bike shop', 'src/game/overworld-systems.mjs', /runBikeShopNpc/],
};
const fileCache = new Map();
function fileText(rel) {
  if (!fileCache.has(rel)) fileCache.set(rel, readFileSync(new URL('../' + rel, import.meta.url), 'utf8'));
  return fileCache.get(rel);
}
for (const [id, [where, file, pattern]] of Object.entries(SYSTEMS)) {
  if (!pattern.test(fileText(file))) {
    failures.push(`system grant for '${id}' (${where}) — pattern ${pattern} not found in ${file}; the grant code moved or died`);
    continue;
  }
  add(id, 'system', where);
}
// Frontier Symbols: the earned state is the badges.symbols slot array
// (frontier.mjs writes the tier); the ITEMS rows are its case record.
{
  const t = fileText('src/game/frontier.mjs');
  if (!/state\.badges\.symbols\[idx\] = tier/.test(t)) failures.push('frontier symbol award write not found in src/game/frontier.mjs');
  for (const id of ['abilitysymbol', 'knowledgesymbol', 'gutssymbol', 'tacticssymbol', 'lucksymbol', 'spiritsymbol', 'bravesymbol']) {
    add(id, 'system', 'Frontier facility award (badges.symbols slot)');
  }
}
// The coin economy is only real if a slots host exists in the world:
// openSlots opens solely through the sysNpc `npc.slots` branch.
if (slotsHosts < 1) failures.push('no NPC in any map carries `slots` — openSlots is unreachable and the Game Corner coin economy (coin, coincase, prize clerks) is dead');

// ---- exemptions (enumerated; stale = fail) ----
const EXEMPTIONS = {
  hm01: 'vestigial Gen-1 parity row — Cut ships through species learnsets + the Cascade Badge gate (pinned by audit-hm-grants); no Cut teach beat exists in story data. Id retained for save compatibility; teachFromBag consumes it if held.',
  hm02: 'vestigial Gen-1 parity row — Fly ships through species learnsets + the Thunder Badge gate (pinned by audit-hm-grants); no Fly teach beat exists in story data. Id retained for save compatibility.',
  hm04: 'vestigial Gen-1 parity row — Strength ships through species learnsets + the Rainbow Badge gate (pinned by audit-hm-grants); no Strength teach beat exists in story data. Id retained for save compatibility.',
  hm05: 'vestigial Gen-1 parity row — Flash ships through species learnsets + the Boulder Badge gate (pinned by audit-hm-grants); no Flash teach beat exists in story data. Id retained for save compatibility.',
  pinkanberry: 'owner-ordered Cheat Shop collectible (2026-10-28) — authored with no game system by design; the terminal is its intended and only source.',
  minimistylure: 'owner-ordered Cheat Shop collectible (2026-10-28) — authored with no game system by design; the terminal is its intended and only source.',
  rainbowwing: 'owner-ordered Cheat Shop collectible (2026-10-28) — authored with no game system by design; the terminal is its intended and only source.',
};
for (const [id, reason] of Object.entries(EXEMPTIONS)) {
  if (!ITEMS[id]) { failures.push(`stale exemption '${id}' — item no longer exists`); continue; }
  if (sources.has(id)) failures.push(`stale exemption '${id}' — it now has a legitimate source (${sources.get(id)[0].kind}); remove the exemption`);
}

// ---- verdict ----
for (const d of dangling) failures.push('dangling item reference: ' + d);
const unsourced = Object.keys(ITEMS).filter((id) => !sources.has(id) && !EXEMPTIONS[id]);
for (const id of unsourced) failures.push(`item '${id}' (${ITEMS[id].name}, pocket ${ITEMS[id].pocket}) has NO legitimate source and no exemption`);

const byKind = {};
for (const list of sources.values()) for (const s of list) byKind[s.kind] = (byKind[s.kind] || 0) + 1;
console.log(`item census: ${Object.keys(ITEMS).length} items | ${sources.size} with a legitimate source | ${Object.keys(EXEMPTIONS).length} exempt (enumerated) | ${unsourced.length} unsourced`);
console.log('sources by channel: ' + Object.entries(byKind).map(([k, v]) => `${k} ${v}`).join(' · '));
for (const [id, reason] of Object.entries(EXEMPTIONS)) console.log(`  exempt ${id}: ${reason}`);
if (failures.length) {
  console.log(`\naudit-item-sources: FAIL (${failures.length})`);
  for (const f of failures) console.log('  FAIL - ' + f);
  process.exit(1);
}
console.log(`audit-item-sources: PASS — every item has a legitimate source or a printed exemption | slots hosts ${slotsHosts}`);
