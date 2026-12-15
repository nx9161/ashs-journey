// overworld.mjs — tile-map exploration: interpolated grid movement, tall-grass
// encounters (rustle -> ! -> transition, 900ms per ADR-004), follower partner,
// NPCs, signs, warps, pause menu (Bag/Party/Dex/Save/Options).

import { MAPS, WALKABLE, TRAINERS } from '../data/maps.mjs';
import { npcArtKind, NPC_ROAMING_KINDS, hashTile, phaseOfHour, PHASE_TINTS } from '../engine/art.mjs';
import { SPECIES, DEX_TOTAL } from '../data/species.mjs';
import { dexHorizonFor } from '../data/arcs.mjs';
import { TILE } from '../engine/render.mjs';
import { TILE_CHARS, isTallGrassKind } from '../engine/tiles.mjs';
import { roll, intIn, pickWeighted } from '../engine/rng.mjs';
import { makeMon, dexRegister, displayName, dexCaughtCount } from './state.mjs';
import { resolveStartPos, startTileAt, isWaterTile, isFootStandable, isFootTrapped, footNeighbours, resolveFootPos } from './start-pos.mjs';
import { nearestCenterAnchor } from './nearest-center.mjs';
import { DIFFICULTY_LABELS, difficultyOf, houseRule } from './rules.mjs';
import { PARTNER_MOODS } from '../data/dialogue.mjs';
import { TALE_NPCS, TALE_NPC_PATCHES } from '../data/quests.mjs';
import { JOHTO_NPCS, JOHTO_NPC_PATCHES } from '../data/story-johto.mjs';
import { HOENN_NPCS, HOENN_NPC_PATCHES } from '../data/story-hoenn.mjs';
import { SINNOH_NPCS, SINNOH_NPC_PATCHES } from '../data/story-sinnoh.mjs';
import { weatherForMap, drawWeatherOverlay } from './weather.mjs';
import { drawHdLight } from './hd-light.mjs';
import { PARLEY_NPCS, parleyVisible, bondTrainerVariant, recordBattleBond } from './bonds.mjs';
import { actorCharId, actorDirective, actorLifecycleMixin } from './actors.mjs';
import { MOVES } from '../data/moves.mjs';
import { SFX } from '../engine/audio.mjs';
import { BattleScene } from './battle.mjs';
import { frontierBrainNpcs } from './frontier.mjs';
import { BootScene } from './title.mjs';

const WALK_MS = 200; // ~200ms per walked tile (GD feel note)

// ---- Premium+ W4 (AN-4): wander scoping (engine behaviour, NOT map data) ----
// The W0 design authored wander as a per-instance data field; this wave's
// hard gate forbids map-data edits, so the scope lives here as an engine
// table instead (the one deliberate deviation from the design, recorded
// in the W4 register entry). An NPC wanders iff ALL of these hold:
//   * its map is one of the ten settlements (routes/interiors/gyms are
//     out — the spec's acceptance is a TOWN crowd);
//   * its art kind is one of the 24 roaming generics (art.mjs table);
//   * it carries NO functional prop: sight trainers, healers, mart
//     clerks, PC/cheat terminals, spar coaches, tale actors (the
//     loadMap tale patches stamp tale/role/witness BEFORE this runs),
//     parley actors, event/ferry/slot/prize NPCs all stay at their
//     posts. Talk-based services (gifts, giveMon, trades, fossil
//     revival) are NOT pinned: every interaction resolves at the NPC's
//     current tile through npcTileOf, so they work from any tile in
//     the radius — wander can never strand them.
//   * it is not BILL of Tidehaven: his instance is dialogue-only, but
//     his post beside the ev_bill event tile is a story placement.
// Radius is 2 (Chebyshev) around the authored home tile; step legality
// (updateWander) additionally bars warp tiles AND warp-adjacent tiles
// (a wanderer can never seal a door), signs, event/item/hidden tiles,
// other NPCs' current tiles, and the player's/follower's tiles.
const WANDER_TOWN_MAPS = new Set([
  'pallet', 'viridian', 'pewter', 'cerulean', 'vermilion',
  'celadon', 'saffron', 'lavender', 'fuchsia', 'cinnabar',
]);
const WANDER_PIN_PROPS = [
  'trainer', 'sight', 'heal', 'mart', 'pc', 'cheat', 'slots', 'prize',
  'parley', 'event', 'ferry', 'sparCoach', 'tale', 'role', 'witness',
  'duoPartner',
];
const WANDER_NAME_PINS = new Set(['ODO']);
const WANDER_DIRS = [[0, -1, 'up'], [0, 1, 'down'], [-1, 0, 'left'], [1, 0, 'right']];
// RUN2 FIX 2: post-dialogue re-talk grace. After a dialogue an interact
// opened closes, the same faced target cannot be re-triggered until the
// confirm key has been released AND this much scene time has elapsed.
const RETALK_GRACE_MS = 300;

export class OverworldScene {
  enter() {
    const g = this.game;
    this.mapId = g.state.story.position.map;
    this.loadMap(this.mapId);
    // SOFTLOCK RESCUE (2026-11-17): a save whose position lies outside
    // its map's bounds — the pre-fix Preserve gate wrote exactly that
    // ({x:10,y:17} on the 20x14 safari map) and Continue restored the
    // trap — is relocated to the map's resolved start on load, so
    // updating the game frees the trapped save in place.
    {
      const sp = g.state.story.position;
      if (sp && this.map && (sp.x < 0 || sp.y < 0 || sp.x >= this.w || sp.y >= this.h)) {
        const st = resolveStartPos(this.map, null);
        sp.x = st.x; sp.y = st.y;
      }
    }
    // BUG-009 LOAD RESCUE (2026-11-18): the block above covers
    // out-of-bounds saves; this one covers a save standing IN-bounds
    // on a tile the player cannot stand on or step off — open water
    // reached on foot (the Marisol sea-lane trap), a wall, a one-tile
    // enclosure. A surf-qualified party standing on water is legal:
    // surfing is restored and the position kept. Water beside shore
    // is left alone (one step reaches land). Anything else relocates
    // to foot-safe ground — same map first, then through the map's
    // own warps, so a trapped sea save washes up in the town its lane
    // serves. If nothing resolves, the position is left exactly as
    // saved: the rescue never makes a save worse.
    {
      const sp = g.state.story.position;
      if (sp && this.map) {
        const t = startTileAt(this.map, sp.x, sp.y);
        const onWater = isWaterTile(t);
        const surfQualified = this.partyKnows('surf') && (g.state.badges.kanto || []).includes('soulbadge');
        if (onWater && surfQualified) {
          this.surfing = true;
        } else if (!(onWater && footNeighbours(this.map, sp.x, sp.y).length > 0)
          && (!isFootStandable(this.map, sp.x, sp.y) || isFootTrapped(this.map, sp.x, sp.y))) {
          const spot = resolveFootPos(this.mapId, MAPS, sp);
          if (spot) {
            if (spot.mapId !== this.mapId) { this.loadMap(spot.mapId); sp.map = spot.mapId; }
            sp.x = spot.x; sp.y = spot.y;
          }
        }
      }
    }
    // RUN2 FIX 2: re-talk re-arm state (see tryInteract / _trackTalkRearm).
    this._clockMs = 0;
    this._talkPending = null; // faced target whose dialogue is in flight
    this._retalk = null;      // armed guard {key, at, released}
    this._dlgOpenPrev = false;
    const p = g.state.story.position;
    this.player = { tx: p.x, ty: p.y, px: p.x * TILE, py: p.y * TILE, dir: p.dir || 'down', moving: false, moveT: 0, fx: p.x, fy: p.y };
    this.trail = []; // partner path history
    this.partner = { px: this.player.px, py: this.player.py, hop: 0 };
    // Premium+ W3 state: follower facing/stillness (AN-2), footstep
    // puffs (AN-3), fishing presentation window, run hold.
    this.partnerDir = this.player.dir || 'down';
    this.stillMs = 0;
    this.puffs = [];
    this.fishing = null;
    this.running = false;
    this.enc = null; // encounter sequence state
    this.warpFx = null; // Premium+ W7 (TX-6): warp-fade transition state
    this.challenge = null; // Yellow-style trainer spot challenge (sight -> ! -> walk-up)
    // Premium+ W5 (LD-3): the y-sorted draw list — allocated ONCE here
    // and reused/truncated every frame (PL-3: no per-frame allocation).
    this._drawList = [];
    this.banner = { text: this.map.name.toUpperCase(), t: 0 };
    this.stepsSinceEncounter = 0;
    this.chainCount = 0;
    this.pausedMenu = false;
    // P1/C6: movement tutorial shows once until the player takes a first step (or 30s).
    this.moveTut = g.state.story.flags.moveTutDone ? null : { t: 0 };
    // HUD chip change-detection state (the DOM chips live in the UI seat;
    // syncHud pushes values only when they change). undefined = never sent.
    this._hudLoc = undefined; this._hudObj = undefined; this._hudDex = undefined;
    this._hudBannerObj = null;
    // P1/D7: partner mood pip — tap = pet (same as facing + A on VOLTIK).
    g.ui.onMoodTap = () => this.petPartner();
    g.ui.showMoodPip(true);
    g.ui.setBattleMode(false);
    // W-UI: BootScene hid the HUD chrome for the title flow; the overworld
    // is where gameplay chrome belongs, so restore it on entry.
    if (g.ui.setHudVisible) g.ui.setHudVisible(true);
    g.audio.playMusic(this.map.music || 'route1-theme'); // per-map original score (maps.mjs `music`)
  }

  loadMap(id) {
    // J6.5 (P1 repair): a DIRECT load supersedes a queued warp fade.
    // Premium+ W7 (ecd050d, TX-6) deferred every step-warp behind
    // warpFx, executed at the fade midpoint — a warp left pending
    // across a direct load (the blackout paths load 'center'
    // directly; scripted loads do the same) would otherwise fire
    // LATE, into whatever map the direct load had just installed.
    // The fade's own load is exempt (firing): it IS the queued warp
    // landing, and its fade-in phase still owns the transition.
    if (this.warpFx && !this.warpFx.firing) {
      this.warpFx = null;
      if (this.game && this.game.renderer) this.game.renderer.fadeA = 0;
    }
    // RUN2 FIX 2: a re-talk guard never follows the player across a warp.
    this._talkPending = null;
    this._retalk = null;
    this.mapId = id;
    this.map = MAPS[id];
    // ADR-025 §4 (Candy Coach): the Sparring Coach stands in every Pokemon
    // Center only while the House Rule is on. The shared MAPS definition is
    // never mutated — the scene works on a shallow copy when a coach is
    // placed in the map's data.
    // ADR-025 §5 (Town Tales): the same copy gains the tale actors for
    // this map — new NPCs appended, existing townsfolk patched by name
    // with their tale role (data/quests.mjs TALE_NPCS / TALE_NPC_PATCHES).
    if (this.map && Array.isArray(this.map.npcs)) {
      let npcs = this.map.npcs;
      let changed = false;
      if (npcs.some((n) => n.sparCoach)) {
        const on = houseRule(this.game.state, 'candyCoach');
        npcs = npcs.filter((n) => on || !n.sparCoach);
        changed = true;
      }
      // World Art Wave 5b (Mart interior): mart clerks no longer stand
      // outdoors — a town scene filters its clerk out (the definition
      // stays in the town data as the stock/dialogue source of truth),
      // and the shared 'mart' scene fields the ORIGIN town's clerk
      // behind the goods counter at (5,2) instead, verbatim. The
      // origin is the via{} return ticket set by the door warp; with
      // no ticket (scripted entry) it falls back to Fernmere, the
      // first Mart town — the Center's Dawnwick fallback pattern.
      if (id === 'mart') {
        // REGION-1 FIX WAVE (Bug 1): the clerk's origin town resolves
        // through martExit() so a reloaded Mart fields the ORIGIN
        // town's clerk, not the Fernmere fallback.
        const origin = this.martExit().map;
        this._martOrigin = origin;
        const src = MAPS[origin];
        const clerk = src && Array.isArray(src.npcs) ? src.npcs.find((n) => n.mart) : null;
        npcs = clerk ? [{ ...clerk, x: 5, y: 2 }] : [];
        changed = true;
      } else if (npcs.some((n) => n.mart)) {
        npcs = npcs.filter((n) => !n.mart);
        changed = true;
      }
      const patches = TALE_NPC_PATCHES.filter((p) => p.map === id);
      if (patches.length) {
        npcs = npcs.map((n) => {
          const p = patches.find((pp) => pp.name === n.name);
          return p ? { ...n, tale: p.tale, role: p.role, witness: p.witness } : n;
        });
        changed = true;
      }
      // Wave 5b: the SHOPKEEPER tale actor belongs to the 'mart' map
      // (quests.mjs) but is fielded only for a Fernmere entry — in any
      // other town's Mart he would collide with that town's clerk.
      const taleNpcs = TALE_NPCS.filter((n) => n.map === id && (id !== 'mart' || n.name !== 'SHOPKEEPER' || this._martOrigin === 'viridian'));
      if (taleNpcs.length) {
        npcs = [...npcs, ...taleNpcs.map((n) => { const c = { ...n }; delete c.map; return c; })];
        changed = true;
      }
      // Stage J4a (Yamato story): the same append idiom fields the
      // Yamato story actors (Elm, the west leaders, Kurt, the Sprout
      // monks, the well Rockets — data/story-johto.mjs JOHTO_NPCS) and
      // stamps Yamato tale roles onto existing maps6 townsfolk by name
      // (JOHTO_NPC_PATCHES). The generated maps6 definitions are never
      // mutated; the scene works on this copy, exactly as for tales.
      const jPatches = JOHTO_NPC_PATCHES.filter((p) => p.map === id);
      if (jPatches.length) {
        npcs = npcs.map((n) => {
          const p = jPatches.find((pp) => pp.name === n.name);
          if (!p) return n;
          // Stage J4b: a patch may also stamp a functional `johto`
          // kind (the Tidewall pharmacist, the Den Elder, the pass
          // veteran, the Conference Official) — copied only when the
          // patch carries one, so tale-only patches stay byte-true.
          const out = { ...n, tale: p.tale, role: p.role };
          if (p.johto) out.johto = p.johto;
          return out;
        });
        changed = true;
      }
      const johtoNpcs = JOHTO_NPCS.filter((n) => n.map === id);
      if (johtoNpcs.length) {
        npcs = [...npcs, ...johtoNpcs.map((n) => { const c = { ...n }; delete c.map; return c; })];
        changed = true;
      }
      // Stage H4a (Maris story): the same append idiom fields the
      // Maris story actors (Birch, May, Wally, Norman, the west
      // leaders + gym rosters, Cozmo, the admins) and stamps Maris
      // tale roles onto existing maps7 townsfolk by name
      // (HOENN_NPC_PATCHES). The generated maps7 definitions are
      // never mutated; the scene works on this copy.
      const hPatches = HOENN_NPC_PATCHES.filter((p) => p.map === id);
      if (hPatches.length) {
        npcs = npcs.map((n) => {
          const pp = hPatches.find((q) => q.name === n.name);
          return pp ? { ...n, tale: pp.tale, role: pp.role } : n;
        });
        changed = true;
      }
      const hoennNpcs = HOENN_NPCS.filter((n) => n.map === id);
      if (hoennNpcs.length) {
        npcs = [...npcs, ...hoennNpcs.map((n) => { const c = { ...n }; delete c.map; return c; })];
        changed = true;
      }
      // Arc 4 Stage S5a (Borea story): the same append idiom fields
      // the Borea story actors (Rowan, Dawn, Barry, Paul, the
      // commanders, Reggie, the four leaders + gym rosters) and stamps
      // Borea tale roles onto existing maps9 townsfolk by name
      // (SINNOH_NPC_PATCHES, keyed map -> name). The generated maps9
      // definitions are never mutated; the scene works on this copy.
      const sPatches = SINNOH_NPC_PATCHES[id];
      if (sPatches) {
        npcs = npcs.map((n) => {
          const pp = sPatches[n.name];
          return pp ? { ...n, tale: pp.tale, role: pp.role } : n;
        });
        changed = true;
      }
      const sinnohNpcs = SINNOH_NPCS.filter((n) => n.map === id);
      if (sinnohNpcs.length) {
        npcs = [...npcs, ...sinnohNpcs.map((n) => { const c = { ...n }; delete c.map; return c; })];
        changed = true;
      }
      // ADR-025 §2 (Bonds): the Canopy parley pair stand in Canopy
      // only while their scene is unresolved (post-St. Anne window).
      if (id === 'celadon' && parleyVisible(this.game.state)) {
        npcs = [...npcs, ...PARLEY_NPCS.map((n) => { const c = { ...n }; delete c.map; return c; })];
        changed = true;
      }
      // Arc 3.5 Stage F2: the Frontier Brain audiences — Lucy on the
      // Pike dais, Brandon on Pyramid floor 7 — appended under
      // exactly their milestone conditions (game/frontier.mjs
      // frontierBrainNpcs; state-only, so the append is safe here).
      const brainNpcs = frontierBrainNpcs(this.game.state, id);
      if (brainNpcs.length) { npcs = [...npcs, ...brainNpcs]; changed = true; }
      if (changed) this.map = { ...this.map, npcs };
    }
    // Premium+ W4 (AN-4): EVERY load now works on per-NPC copies so the
    // runtime presentation state below never touches the shared MAPS
    // definitions (the loadMap copy discipline, extended from "when it
    // mutates" to always). Stamped per instance:
    //   _pk       stable identity (map id + roster index);
    //   _phaseMs  idle phase offset — roster slots spaced across the
    //             600ms idle period with a hash jitter under one slot,
    //             so offsets are pairwise distinct mod 600 across the
    //             whole roster: no two NPCs on a screen share an idle
    //             phase or flip at the same instant;
    //   _face     current facing — sight direction for trainers, the
    //             last wander-step / interaction direction otherwise;
    //   _wander   scoped wanderers only (see the scoping table above):
    //             current tile, hash-timed step period + counter. All
    //             state resets on every load (deterministic re-entry).
    if (this.map && Array.isArray(this.map.npcs)) {
      const roster = this.map.npcs.length;
      // Wave F: _cloneIx — occurrence index of this NPC's kind+palette
      // on this map; the kit cast resolver rotates hair/skin nudges by
      // it so same-map crowds never pixel-clone (see kitCastVariant).
      const cloneSeen = new Map();
      const cidSeen = new Map();
      const stamped = this.map.npcs.map((n, i) => {
        const c = { ...n };
        c._pk = id + ':' + i;
        // Wave ACT: _cid — the stable character identity, derived
        // from the authored post (slug(name)@map, '#n' for same-name
        // duplicates in assembly order). The lifecycle resolver and
        // the event primitives key on it; _pk stays the roster slot.
        const cidBase = actorCharId(c.name, id);
        const cidOcc = cidSeen.get(cidBase) || 0;
        cidSeen.set(cidBase, cidOcc + 1);
        c._cid = cidOcc ? cidBase + '#' + (cidOcc + 1) : cidBase;
        const cloneKey = (c.art || '') + '|' + [c.skin, c.shirt, c.pants, c.hair].join('/');
        c._cloneIx = cloneSeen.get(cloneKey) || 0;
        cloneSeen.set(cloneKey, c._cloneIx + 1);
        const slot = 600 / Math.max(1, roster);
        c._phaseMs = Math.floor(i * slot + hashTile(i, roster, 77) * slot * 0.6);
        c._face = (n.sight && n.sight.dir) || 'down';
        if (this.wanderRadiusFor(c, id) > 0) {
          const h1 = hashTile(n.x * 3 + i, n.y * 5 + i, 91);
          const h2 = hashTile(n.x * 7 + i, n.y * 11 + i, 97);
          c._wander = {
            hx: n.x, hy: n.y, x: n.x, y: n.y, fx: n.x, fy: n.y,
            radius: 2, period: 2600 + Math.floor(h1 * 3200),
            wt: Math.floor(h2 * 2600), step: 0, glide: 0,
          };
        }
        return c;
      });
      // Wave ACT (Actor Lifecycle): the lifecycle resolver — a
      // character's saved/default directive (game/actors.mjs)
      // replaces their authored post. A directive naming ANOTHER map
      // removes them here (that map's resolver fields them from the
      // stored template); `hidden` keeps the roster slot but out of
      // play (the event layer can still find and re-show them); a
      // directive naming THIS map re-posts them via _stage, which
      // npcX/npcY resolve ahead of wander. Staged and hidden actors
      // never wander — they hold the post the story gave them.
      const actState = this.game && this.game.state;
      const savedActors = (actState && actState.story && actState.story.actors) || {};
      const finalRoster = [];
      const fielded = new Set();
      for (const c of stamped) {
        const dir = actorDirective(actState, c._cid);
        if (dir && dir.map && dir.map !== id) continue; // relocated away
        if (dir && dir.hidden) c._actorHidden = true;
        if (dir && dir.map === id && Number.isInteger(dir.x) && Number.isInteger(dir.y)) {
          c._stage = { x: dir.x, y: dir.y, fx: dir.x, fy: dir.y, glide: 0 };
          if (dir.face) c._face = dir.face;
        }
        // Canopy parley staging: while their entry event has not yet
        // played, the pair are NOT pre-placed — they ARRIVE via
        // ev_parley_enter (sysLoadMap). A saved override (a reload
        // mid-entry) outranks the staging and fields them as saved.
        if (c.parley && parleyVisible(actState) && !savedActors[c._cid]
          && !(actState && actState.story && actState.story.flags && actState.story.flags.ev_parley_enter_done)) {
          c._actorHidden = true;
        }
        if (c._stage || c._actorHidden) delete c._wander;
        fielded.add(c._cid);
        finalRoster.push(c);
      }
      // Cross-map arrivals: a saved directive placing a character
      // HERE whose home post is on another map fields them from the
      // template the move committed.
      for (const cid of Object.keys(savedActors)) {
        const ov = savedActors[cid];
        if (!ov || ov.map !== id || ov.hidden || !ov.template || fielded.has(cid)) continue;
        if (!Number.isInteger(ov.x) || !Number.isInteger(ov.y)) continue;
        const c = { ...ov.template };
        delete c.map;
        c.x = ov.x; c.y = ov.y;
        c._pk = id + ':actor:' + cid;
        c._cid = cid;
        c._cloneIx = 0;
        c._phaseMs = 0;
        c._face = ov.face || c.dir || 'down';
        c._stage = { x: ov.x, y: ov.y, fx: ov.x, fy: ov.y, glide: 0 };
        fielded.add(cid);
        finalRoster.push(c);
      }
      this.map = { ...this.map, npcs: finalRoster };
    }
    this.w = this.map.rows[0].length;
    this.h = this.map.rows.length;
    if (this.sysLoadMap) this.sysLoadMap(id);
    // Premium+ W4: door-critical tiles for the wander legality check
    // (see computeDoorCritical) — recomputed per load, towns only.
    this._doorCritical = WANDER_TOWN_MAPS.has(id) ? this.computeDoorCritical() : null;
    // P1 fix (owner report 2026-10-28): loadMap used to OVERWRITE
    // centerReturn with _lastCity here — a snapshot of the player's
    // tile taken when the PREVIOUS map loaded. That one line defeated
    // the warp's door-front anchor (onStep sets centerReturn from the
    // door's via BEFORE loadMap runs, below) and, on the blackout
    // paths (which load 'center' directly — no warp ever runs),
    // anchored the exit to the last load-time snapshot: the route
    // where the player fainted. Hence "I got out of the Center right
    // where I was defeated." centerReturn is now written ONLY by the
    // warp-in via and the blackout anchor (centerExit()); loadMap
    // never touches it. (The Mart never had this bug — Wave 5b gave
    // it its own ticket and no clobber.)
    // Shared interiors (center/mart) and house interiors are not
    // cities — loading one must not clobber the Fly/center origin.
    if (id !== 'center' && id !== 'mart' && !id.startsWith('house-')) this._lastCity = { map: id, x: this.player ? this.player.tx : 7, y: this.player ? this.player.ty : 9 };
  }

  // P1: the ONE resolver for "where does leaving the Center put me" —
  // the runtime ticket first, then the persisted last-Center anchor
  // (story.lastCenter survives a save/reload inside a Center, where
  // the runtime ticket is gone), then the genre fallback: Dawnwick,
  // home — (6,9) is Dawnwick's own Center door-front.
  centerExit() {
    if (this.centerReturn && this.centerReturn.map) return this.centerReturn;
    const lc = this.game && this.game.state && this.game.state.story && this.game.state.story.lastCenter;
    if (lc && typeof lc.map === 'string' && Number.isFinite(lc.x) && Number.isFinite(lc.y)) return { map: lc.map, x: lc.x, y: lc.y };
    return { map: 'pallet', x: 6, y: 9 };
  }

  // NEAREST-CENTER BLACKOUT (owner rule, 2026-11-17): a blackout
  // respawns in the Center of the NEAREST town from where the player
  // fainted (nearest-center.mjs — directed warp-graph BFS), never the
  // last Center he happened to enter. The resolved door-front becomes
  // BOTH the runtime exit ticket and the persisted story.lastCenter,
  // so leaving the Center — and reloading inside it — lands on that
  // town. When no Center town is reachable by warps (a handful of
  // event/ferry-linked maps), the old lineage stands: centerExit()
  // (last visited, then home). Non-blackout flows keep using
  // centerExit() exactly as before.
  blackoutCenterAnchor() {
    const st = this.game && this.game.state;
    const lc = st && st.story ? st.story.lastCenter : null;
    const a = this.mapId ? nearestCenterAnchor(this.mapId, this.player ? this.player.tx : undefined, this.player ? this.player.ty : undefined, lc) : null;
    if (a) {
      const anchor = { map: a.map, x: a.x, y: a.y };
      if (st && st.story) st.story.lastCenter = { map: anchor.map, x: anchor.x, y: anchor.y };
      return anchor;
    }
    return this.centerExit();
  }

  // REGION-1 FIX WAVE (Bug 1): the Mart's resolver, mirroring
  // centerExit() — the runtime ticket first, then the PERSISTED
  // story.lastMart anchor, then the genre fallback (Fernmere, the
  // first Mart town). The Mart ticket used to be runtime-only: the
  // Center's anchor was persisted in the P1 fix, the Mart's never
  // was, so any save/reload (or closed tab — entering a Mart
  // autosaves) inside a Mart forgot the origin town and the exit
  // deposited the player in Fernmere, with Fernmere's clerk behind
  // the counter. The shared 'mart' interior serves all 64 Center
  // towns in every region, so the defect — and this fix — are
  // game-wide.
  martExit() {
    if (this.martReturn && this.martReturn.map) return this.martReturn;
    const lm = this.game && this.game.state && this.game.state.story && this.game.state.story.lastMart;
    if (lm && typeof lm.map === 'string' && Number.isFinite(lm.x) && Number.isFinite(lm.y)) return { map: lm.map, x: lm.x, y: lm.y };
    return { map: 'viridian', x: 13, y: 8 };
  }

  tileAt(x, y) {
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return ' ';
    return this.map.rows[y][x];
  }

  // Premium+ W4: an NPC's CURRENT tile — its wander tile while it
  // roams, its authored home tile otherwise. Every occupancy, sight,
  // interaction and render consumer resolves through these two helpers
  // so the picture, the collision and the talk target never disagree.
  npcX(n) { return n._stage ? n._stage.x : n._wander ? n._wander.x : n.x; }
  npcY(n) { return n._stage ? n._stage.y : n._wander ? n._wander.y : n.y; }

  // Premium+ W4: the door-critical set — static-terrain articulation
  // tiles whose removal would disconnect a warp from the map's largest
  // walkable component. A wanderer may never STEP onto one (its own
  // home tile exempt — homes are data): this is what "wander never
  // seals a door" means mechanically, and it subsumes sole-approach
  // corridors that a fixed warp-adjacency radius cannot see (e.g.
  // Caldera's (3,5), the only corridor tile to the (3,3) house door,
  // two tiles from the warp). Terrain only: NPC occupancy and boulders
  // are not part of the graph. Cost is trivial at town map sizes.
  computeDoorCritical() {
    const key = (x, y) => x + ',' + y;
    const stat = (x, y) => {
      if (x < 0 || y < 0 || x >= this.w || y >= this.h) return false;
      const t = this.tileAt(x, y);
      return WALKABLE.has(t) || (this.sysWalkableExtra && this.sysWalkableExtra(x, y));
    };
    const component = (banned) => {
      const seen = new Set(); let best = new Set();
      for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
        const k = key(x, y);
        if (!stat(x, y) || k === banned || seen.has(k)) continue;
        const comp = new Set([k]); const q = [[x, y]]; seen.add(k);
        while (q.length) {
          const [cx, cy] = q.pop();
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = cx + dx, ny = cy + dy, nk = key(nx, ny);
            if (nk === banned || seen.has(nk) || !stat(nx, ny)) continue;
            seen.add(nk); comp.add(nk); q.push([nx, ny]);
          }
        }
        if (comp.size > best.size) best = comp;
      }
      return best;
    };
    const warpKeys = (this.map.warps || []).map((w) => key(w.x, w.y));
    if (!warpKeys.length) return new Set();
    const base = component(null);
    const protectedWarps = warpKeys.filter((k) => base.has(k));
    const crit = new Set();
    if (!protectedWarps.length) return crit;
    for (const k of base) {
      if (warpKeys.includes(k)) continue;
      const [x, y] = k.split(',').map(Number);
      const without = component(k);
      if (protectedWarps.some((wk) => !without.has(wk))) crit.add(key(x, y));
    }
    return crit;
  }

  // Premium+ W4: wander scope for one loaded instance (see the table
  // at WANDER_TOWN_MAPS). Returns the radius, or 0 for pinned.
  wanderRadiusFor(n, mapId) {
    if (!WANDER_TOWN_MAPS.has(mapId)) return 0;
    if (WANDER_NAME_PINS.has(n.name)) return 0;
    for (const p of WANDER_PIN_PROPS) if (n[p]) return 0;
    if (!NPC_ROAMING_KINDS.has(npcArtKind(n))) return 0;
    return 2;
  }

  walkable(x, y) {
    const t = this.tileAt(x, y);
    if (this.boulderAt && this.boulderAt(x, y)) return false;
    const base = WALKABLE.has(t) || (this.sysWalkableExtra && this.sysWalkableExtra(x, y));
    if (!base) return false;
    // NPCs block (at their CURRENT tiles — wander positions included;
    // lifecycle-hidden actors occupy nothing)
    for (const n of this.map.npcs) if (!n._actorHidden && this.npcX(n) === x && this.npcY(n) === y) return false;
    return true;
  }

  warpAt(x, y) {
    for (const wp of this.map.warps) if (wp.x === x && wp.y === y) return wp;
    return null;
  }

  npcAt(x, y) {
    for (const n of this.map.npcs) if (!n._actorHidden && this.npcX(n) === x && this.npcY(n) === y) return n;
    return null;
  }

  // Premium+ W4 (AN-4): the wander step (W0 design, engine-scoped).
  // Called from update() BELOW the modal early-return, so open dialogue
  // or menus freeze every wanderer structurally. Fully hash-driven:
  // the candidate direction is a hash of (home tile, roster identity,
  // step counter) — no RNG stream is consumed, no Math.random — and an
  // illegal candidate means "stay" (the counter still advances, so an
  // NPC never freeze-locks onto one bad direction). A legal step sets
  // the logical tile at once and glides the render over 280ms in the
  // walk pair, facing the step direction. Reduced Motion: no stepping
  // at all (teleport-freeze per the design — wanderers hold home).
  updateWander(dt) {
    const g = this.game;
    if (!this.map || !Array.isArray(this.map.npcs)) return;
    const still = g.state && g.state.settings && g.state.settings.reducedMotion;
    const ptx = Math.round(this.partner.px / TILE), pty = Math.round(this.partner.py / TILE);
    for (const n of this.map.npcs) {
      const w = n._wander;
      if (!w) continue;
      if (w.glide > 0) w.glide = Math.max(0, w.glide - dt * 1000);
      if (still) continue;
      w.wt += dt * 1000;
      if (w.wt < w.period) continue;
      w.wt = 0;
      w.step++;
      const di = Math.floor(hashTile(w.hx + w.step * 7, w.hy + w.step * 13, 131) * 4) % 4;
      const [dx, dy, dname] = WANDER_DIRS[di];
      const tx = w.x + dx, ty = w.y + dy;
      if (Math.max(Math.abs(tx - w.hx), Math.abs(ty - w.hy)) > w.radius) continue;
      if (tx === this.player.tx && ty === this.player.ty) continue;
      if (tx === ptx && ty === pty) continue;
      if (!this.walkable(tx, ty)) continue;
      // never stand on — or directly in front of — a warp (door sealing),
      // and never on a sign / event / item / hidden-item cell
      let barred = false;
      for (const wp of this.map.warps || []) {
        if (Math.max(Math.abs(tx - wp.x), Math.abs(ty - wp.y)) <= 1) { barred = true; break; }
      }
      if (barred) continue;
      // never seal a door: door-critical articulation tiles are barred
      // as step targets (the wanderer's own home tile is exempt)
      if (this._doorCritical && this._doorCritical.has(tx + ',' + ty) && !(tx === w.hx && ty === w.hy)) continue;
      if (this.signAt(tx, ty)) continue;
      if (this.map.events && this.map.events.some((e) => e.x === tx && e.y === ty)) continue;
      if (this.map.items && this.map.items.some((e) => e.x === tx && e.y === ty)) continue;
      if (this.map.hidden && this.map.hidden.some((e) => e.x === tx && e.y === ty)) continue;
      w.fx = w.x; w.fy = w.y;
      w.x = tx; w.y = ty;
      w.glide = 280;
      n._face = dname;
    }
  }

  signAt(x, y) {
    for (const s of this.map.signs) if (s.x === x && s.y === y) return s;
    return null;
  }

  update(dt) {
    const g = this.game;
    // Game-feel D1: fade-in after a battle exit (armed by BattleScene's
    // _finishExit under the exit wipe's full cover). Wall-clock via dt,
    // warp-fade idiom; a warp starting mid-fade takes the fade over.
    if (this.returnFade) {
      if (this.warpFx) { this.returnFade = null; }
      else {
        this.returnFade.t += dt * 1000;
        const k = Math.min(1, this.returnFade.t / 250);
        g.renderer.fadeColor = '#000';
        g.renderer.fadeA = (1 - k) * (1 - k);
        if (k >= 1) { g.renderer.fadeA = 0; this.returnFade = null; }
      }
    }
    // RUN2 FIX 2: scene clock + re-talk bookkeeping run even on modal
    // ticks — a dialogue closing into a menu/callback must still arm.
    if (this._clockMs === undefined) { this._clockMs = 0; this._talkPending = null; this._retalk = null; this._dlgOpenPrev = false; }
    this._clockMs += dt * 1000;
    const modal = g.ui.update(dt);
    this._trackTalkRearm(g);
    if (modal) return; // modal UI consumes input
    if (this.warpFx) { this.updateWarpFx(dt); return; } // W7: warp transition owns the tick
    if (this.enc) { this.updateEncounter(dt); return; }
    if (this.challenge) { this.updateChallenge(dt); return; } // input locked: a trainer is walking up
    if (this.checkTaleCompletions) this.checkTaleCompletions(); // Wave ACT: fire tale-completion lifecycle directives
    if (this.actorWalk) { this.updateActorWalk(dt); return; } // input locked: a scripted actor is walking
    if (this.checkSightLines()) return; // spotted this tick — challenge takes over
    this.updateWander(dt); // Premium+ W4: ambient town wander (frozen while any modal above consumed the tick)

    const input = g.input;
    // Pause menu
    if (input.wasPressed('start') || input.wasPressed('escape')) {
      this.openPauseMenu();
      return;
    }
    // P1/D4: SELECT = registered item first (bicycle), then HUD quick-strip.
    if (input.wasPressed('select')) {
      if (!(this.sysSelect && this.sysSelect())) g.ui.setHudVisible(!g.ui.hudVisible);
      return;
    }
    // Interact (RUN2 FIX 2: a confirm press that lands while the faced
    // target's re-talk guard is armed is swallowed — it cannot re-open
    // the talk it just closed. The press edge is already consumed.)
    if (input.wasPressed('a')) {
      if (!this._retalkSwallow() && this.tryInteract()) return;
    }

    // Premium+ W3: per-tick presentation state. Run = B held on foot
    // (not surfing / riding); stillness accumulates while the player
    // stands (drives the follower's look-around at 6s, sleep at 20s);
    // the fishing window ticks down; puffs age out at 300ms.
    this.running = !!(input.isHeld && input.isHeld('b') && !this.surfing && !this.riding);
    if (this.fishing) { this.fishing.t += dt * 1000; if (this.fishing.t > 2600) this.fishing = null; }
    if (this.puffs.length) {
      for (const pf of this.puffs) pf.t += dt * 1000;
      this.puffs = this.puffs.filter((pf) => pf.t < 300);
    }
    const p0 = this.player;
    p0.mode = this.surfing ? 'surf' : this.riding ? 'bike'
      : this.fishing ? 'fish' : (p0.moving && this.running) ? 'run' : 'walk';
    p0.fishPhase = this.fishing && this.fishing.t >= 450 ? 'hold' : 'cast';
    if (p0.moving) this.stillMs = 0; else this.stillMs += dt * 1000;

    // B: the bounce guard lives only while the SAME direction stays
    // held; any release or direction change is the fresh press that
    // re-arms warps.
    if (this._warpGuardDir && (!input.dir || input.dir() !== this._warpGuardDir)) this._warpGuardDir = null;

    // Movement
    const p = this.player;
    if (!p.moving) {
      const d = input.dir();
      if (d) {
        p.dir = d;
        const dx = d === 'left' ? -1 : d === 'right' ? 1 : 0;
        const dy = d === 'up' ? -1 : d === 'down' ? 1 : 0;
        if (this.walkable(p.tx + dx, p.ty + dy)) {
          p.moving = true; p.moveT = 0;
          p.fx = p.tx; p.fy = p.ty;
          p.tx += dx; p.ty += dy;
        } else if (this.fxState && this.fxState.strengthOn && this.boulderAt && this.boulderAt(p.tx + dx, p.ty + dy)) {
          // Strength push: shove the boulder one tile if the far side is free.
          const bx = p.tx + dx * 2, by = p.ty + dy * 2;
          const bt = this.tileAt(bx, by);
          if ((WALKABLE.has(bt) || bt === 'R') && !this.boulderAt(bx, by) && !this.npcAt(bx, by)) {
            const b = this.boulderAt(p.tx + dx, p.ty + dy);
            b.x = bx; b.y = by;
            p.moving = true; p.moveT = 0;
            p.fx = p.tx; p.fy = p.ty;
            p.tx += dx; p.ty += dy;
            g.audio.playSfx('menu-move');
          }
        }
      }
    } else {
      p.moveT += dt * 1000;
      const k = Math.min(1, p.moveT / (this.moveMs ? this.moveMs() : WALK_MS));
      p.cycleK = k; // W3: locomotion cycle position for playerSprite
      p.px = (p.fx + (p.tx - p.fx) * k) * TILE;
      p.py = (p.fy + (p.ty - p.fy) * k) * TILE;
      if (k >= 1) {
        p.moving = false;
        p.px = p.tx * TILE; p.py = p.ty * TILE;
        this.trail.push({ x: p.tx, y: p.ty });
        if (this.trail.length > 24) this.trail.shift();
        this.spawnPuff(p.tx, p.ty);
        this.onStep(p.tx, p.ty);
      }
    }
    // Partner follows 1 tile behind with hop. W3 (AN-2): the follower's
    // facing is its TRAVEL direction — derived from the vector toward
    // its trail target whenever it is actually moving.
    const tp = this.trail.length >= 2 ? this.trail[this.trail.length - 2] : { x: p.tx, y: p.ty };
    const tpx = tp.x * TILE, tpy = tp.y * TILE;
    const pdx = tpx - this.partner.px, pdy = tpy - this.partner.py;
    const oldPx = this.partner.px, oldPy = this.partner.py;
    this.partner.px += pdx * Math.min(1, dt * 10);
    this.partner.py += pdy * Math.min(1, dt * 10);
    // Facing follows the follower's ACTUAL velocity this tick (the
    // dominant axis of its own displacement), so a turn registers the
    // moment the follower itself turns — no target-vector lag.
    const mvx = this.partner.px - oldPx, mvy = this.partner.py - oldPy;
    if (Math.abs(mvx) + Math.abs(mvy) > 0.3) {
      this.partnerDir = Math.abs(mvx) >= Math.abs(mvy)
        ? (mvx > 0 ? 'right' : 'left') : (mvy > 0 ? 'down' : 'up');
      this.partnerMoving = true;
    } else this.partnerMoving = false;
    this.partner.hop += dt * 6;

    // Playtime + banner
    g.state.story.playtimeSec = (g.state.story.playtimeSec || 0);
    this.playAcc = (this.playAcc || 0) + dt;
    if (this.playAcc >= 1) { this.playAcc -= 1; g.state.player.playtimeSec++; }
    if (this.banner.t > 0) this.banner.t -= dt;
    // P1/C6: movement tutorial dismisses on first step or after 30s.
    if (this.moveTut) {
      this.moveTut.t += dt;
      if (this.moveTut.t > 30 || this.trail.length > 0) {
        this.moveTut = null;
        g.state.story.flags.moveTutDone = true;
      }
    }
  }

  // Premium+ W3 (AN-3): terrain footstep puffs — engine-emitted on each
  // completed step, 4 terrain classes (grass / dust / splash / cave),
  // 3 procedural frames over 300ms (rects only, no shadowBlur/gradient,
  // allocated on step events only — never per frame). Reduced Motion
  // suppresses them entirely.
  spawnPuff(x, y) {
    const g = this.game;
    if (g.state.settings.reducedMotion) return;
    if (this.surfing) return; // the wake tile carries surf steps instead
    const kind = g.tileKind(this.tileAt(x, y));
    const cls = (kind === 'grass' || kind === 'grassground') ? 'grass'
      : (kind === 'water') ? 'splash'
      : (kind === 'cavefloor' || kind === 'towerfloor') ? 'cave' : 'dust';
    this.puffs.push({ x: x * TILE, y: y * TILE, cls, t: 0 });
  }

  // ---- Premium+ W7 (TX-6 / PL-1 / PL-2): the warp transition ----
  // EVERY step-warp (doors, stairs, edge exits — 100% of the warps[]
  // system) now plays an authored transition instead of an instant
  // cut: when the stepped cell is a door kind with a W6 door-open
  // frame, the door opens first (50ms, with a warm light spill), then
  // the screen fades out (60ms) and back in (60ms) — 170ms total.
  // Non-door warps fade out+in at 90ms each — 180ms. Both sit inside
  // the spec's 150–250ms band and share the battle entry's timing
  // language (PL-2): short ease-out phases, never linear.
  // Reduced Motion zeroes the whole transition (the warp fires
  // instantly, exactly as before W7) — the standing accessibility
  // pattern: presentation honors settings.reducedMotion everywhere.
  startWarpFade(to, wp) {
    const g = this.game;
    // J6.5 (P1 repair): the via ticket is captured NOW, at step time —
    // the P1 invariant is that the door-front anchor exists from the
    // moment the door is stepped on. W7 originally captured it inside
    // doWarp (the fade midpoint, ~110ms later), so during the fade
    // window the runtime ticket was unset and story.lastCenter was
    // not yet persisted: a save, blackout, or direct load interleaved
    // in that window lost the anchor and the Center exit fell back
    // (the E02–E07 regression). doWarp keeps an idempotent re-assert.
    if (to.map === 'center' && wp.via) {
      this.centerReturn = wp.via;
      g.state.story.lastCenter = { map: wp.via.map, x: wp.via.x, y: wp.via.y };
    }
    if (to.map === 'mart' && wp.via) {
      this.martReturn = wp.via;
      // REGION-1 FIX WAVE (Bug 1): persist the Mart anchor exactly as
      // the Center's is persisted (P1) — a save/reload inside the Mart
      // must still exit to THIS town's door-front.
      g.state.story.lastMart = { map: wp.via.map, x: wp.via.x, y: wp.via.y };
    }
    if (g.state.settings.reducedMotion) { this.doWarp(to, wp); return; }
    const kind = g.tileKind(this.tileAt(this.player.tx, this.player.ty));
    const door = g.doorOpenSprite ? (g.doorOpenSprite(kind, this.mapId) ? kind : null) : null;
    this.warpFx = {
      to, wp, phase: door ? 'door' : 'out', t: 0,
      doorKind: door, doorX: this.player.tx, doorY: this.player.ty,
      doorMs: door ? 50 : 0, outMs: door ? 60 : 90, inMs: door ? 60 : 90,
    };
    if (door) g.audio.playSfx('click'); // the door latch (visual twin: the open frame below)
  }

  updateWarpFx(dt) {
    const g = this.game;
    const fx = this.warpFx;
    fx.t += dt * 1000;
    const easeOut = (k) => 1 - (1 - k) * (1 - k);
    if (fx.phase === 'door') {
      g.renderer.fadeA = 0;
      if (fx.t >= fx.doorMs) { fx.phase = 'out'; fx.t = 0; }
      return;
    }
    if (fx.phase === 'out') {
      const k = Math.min(1, fx.t / fx.outMs);
      g.renderer.fadeColor = '#000';
      g.renderer.fadeA = easeOut(k);
      if (k >= 1) {
        fx.firing = true; // J6.5: doWarp's own loadMap must not cancel this transition (see loadMap)
        this.doWarp(fx.to, fx.wp);
        fx.firing = false;
        fx.phase = 'in'; fx.t = 0;
        g.renderer.fadeA = 1;
      }
      return;
    }
    // phase 'in'
    const k = Math.min(1, fx.t / fx.inMs);
    g.renderer.fadeA = 1 - easeOut(k);
    if (k >= 1) { g.renderer.fadeA = 0; this.warpFx = null; }
  }

  // The warp itself — byte-for-byte the pre-W7 instant warp (via
  // tickets, position, banner, music, autosave), now executed at the
  // fade's midpoint by updateWarpFx (or immediately under Reduced
  // Motion). `to` arrives viaExit-resolved from onStep.
  doWarp(to, wp) {
    const g = this.game;
    const fromMap = this.mapId; // F2: captured for the warp-landing hook below
    if (to.map === 'center' && wp.via) {
      // Idempotent re-assert: the authoritative capture happens at
      // step time in startWarpFade (J6.5); this keeps a direct
      // doWarp call (Reduced Motion) byte-identical in effect.
      this.centerReturn = wp.via;
      // P1: persist the anchor — a save/reload inside the Center
      // must still exit to THIS town's door-front.
      g.state.story.lastCenter = { map: wp.via.map, x: wp.via.x, y: wp.via.y };
    }
    if (to.map === 'mart' && wp.via) {
      this.martReturn = wp.via;
      g.state.story.lastMart = { map: wp.via.map, x: wp.via.x, y: wp.via.y };
    }
    this.loadMap(to.map);
    // BUG-009 landing safety net: a warp must never place the player
    // inside a wall or off the map — such a landing degrades to the
    // destination's resolved start. Water landings stay exactly as
    // authored: the foot-entry gate in onStep governs step-warps,
    // and dive surfacing lands on water by design. (Shipped data has
    // no such landing today; audit-warp-landings keeps it that way.)
    let lx = to.x, ly = to.y;
    const lt = startTileAt(this.map, lx, ly);
    if (!WALKABLE.has(lt) && !isWaterTile(lt)) {
      const safe = resolveStartPos(this.map, null);
      lx = safe.x; ly = safe.y;
    }
    this.player.tx = lx; this.player.ty = ly;
    this.player.px = lx * TILE; this.player.py = ly * TILE;
    this.player.fx = lx; this.player.fy = ly;
    this.trail = [];
    this.partner.px = this.player.px; this.partner.py = this.player.py;
    g.state.story.position = { map: to.map, x: lx, y: ly, dir: this.player.dir };
    this.banner = { text: this.map.name.toUpperCase(), t: 1.6 };
    g.state.meta.location = this.map.name;
    g.audio.playMusic(this.map.music || 'route1-theme'); // no-op when the track is already playing
    g.audio.playSfx('map-enter'); // visual twin: the location banner slide-in
    g.autosave('area');
    // Arc 3.5 Stage F2: the warp-landing hook — doWarp is the ONE
    // funnel every warp passes (direct, fade-midpoint, reduced
    // motion), and neither loadMap (player coords not yet set) nor
    // onStep (never fires for a landing) can see a landing tile.
    // overworld-systems' sysWarpLanding routes it to the Frontier
    // (Pike chamber entries key on the landing tile; the Pyramid
    // floor law keys on (from, to)).
    if (this.sysWarpLanding) this.sysWarpLanding(to.map, fromMap);
    // Game-feel B (bounce guard): arm the re-entry guard on EVERY
    // landing. While the player keeps holding the direction they
    // travelled in, no warp may fire — connection landings sit one
    // step from the return warp, so one continuous hold used to
    // round-trip Dawnwick -> Route 1 -> Dawnwick in ~1.3 sim-s,
    // fast enough to read as "the exit never triggered". The guard
    // clears the moment the held direction changes or releases
    // (see update), i.e. re-entry always takes a fresh press.
    this._warpGuardDir = this.player.dir;
    this._warpGuardFrom = fromMap;
  }

  onStep(x, y) {
    const g = this.game;
    const wp = this.warpAt(x, y);
    if (wp && this._warpGuardDir && wp.to && wp.to.map === this._warpGuardFrom
      && g.input && typeof g.input.dir === 'function' && g.input.dir() === this._warpGuardDir) {
      // B: the warp back to the map the player just came from, stepped
      // on under the SAME continuous hold that carried them here —
      // inert until a fresh press. Any other warp (a cave mouth, a
      // door) fires normally even mid-hold, and with no direction
      // held (headless drivers, scripted steps) nothing is ever
      // suppressed. The step itself is otherwise normal (below).
    } else if (wp) {
      let to = wp.to;
      // Wave 5b: viaExit resolves per shared interior — the Mart's
      // exit ticket is its own (martReturn), the Center's is unchanged.
      if (wp.viaExit) to = this.mapId === 'mart'
        ? this.martExit()
        : this.centerExit();
      // BUG-009 foot-entry gate: a warp whose landing is open water
      // the player could never step off on foot (the sea lanes —
      // Marisol's east edge onto the Amber Sea is the type case)
      // must not fire for a player on foot: crossing requires
      // already surfing, the way the game gates every other
      // field-move terrain (the ferryGate:'surf' refusal is the
      // idiom). Foot-escapable shore landings and every surfing
      // crossing pass exactly as authored; viaExit tickets (the
      // dynamic Center/Mart exits) are never gated.
      if (!wp.viaExit && to) {
        const dest = MAPS[to.map];
        const lt = dest ? startTileAt(dest, to.x, to.y) : null;
        if (dest && isWaterTile(lt) && !this.surfing && isFootTrapped(dest, to.x, to.y)) {
          if (g.audio) g.audio.playSfx('error-buzz');
          g.ui.say(['The sea lane is open water — you need to be surfing to cross.']);
          return;
        }
      }
      this.startWarpFade(to, wp);
      return;
    }
    // Systems layer: events, safari steps, poison, water/cave encounters.
    if (this.sysOnStep && this.sysOnStep(x, y)) return;
    // Tall grass encounter check (anti-frustration: force after 20 silent steps)
    // UI v2.2 defect 4 guard: no living ally -> no encounter, ever (a battle
    // with no active mon soft-locks; the intro grant makes this unreachable
    // in a converged state, this keeps legacy/edge states safe).
    // Tall grass is matched by tile KIND via isTallGrassKind
    // (tiles.mjs): the global TALL_GRASS_KINDS base set (the ','
    // patch kind) plus THIS map's own encounters.grassKinds
    // opt-in. The raw-glyph test is what left Lake of Rage's
    // authored table dead (its meadow was authored in grassground
    // from its first commit); wave 2's global grassground
    // membership lit it but also ignited 11 maps that dress their
    // paths in the same kind, so wave 3 keeps Lake of Rage live
    // through its per-map opt-in and grassground stays inert
    // ground everywhere else. The map's table (checked here, and
    // again in startEncounter) is the second gate: a map with no
    // land table stays quiet on this ground.
    const t = this.tileAt(x, y);
    if (isTallGrassKind(TILE_CHARS[t], this.map.encounters) && this.map.encounters && !g.state.story.flags.noEncounters
      && g.state.party.some((m) => m && m.hp > 0)) {
      // GD balance: the FIRST grass step on Route 1 is a scripted tutorial
      // encounter (Lv 3 SCURRAT), not a random roll — the <3min first-catch
      // gate is a certainty that teaches, never a gamble.
      if (this.mapId === 'route1' && !g.state.story.flags.tutorialDone) {
        this.startTutorialEncounter();
        return;
      }
      this.stepsSinceEncounter++;
      let p = this.map.encounters.rate;
      if (this.stepsSinceEncounter > 20) p = 1;
      if (this.chainCount >= 2) p = 0; // no triple chains
      if (roll(p, g.rng.encounter)) {
        this.startEncounter();
      } else {
        // GD balance (QA-003): the anti-chain counter measures CONSECUTIVE
        // random encounters — a quiet grass step breaks the chain, otherwise
        // encounters stay dead for the rest of the map visit.
        this.chainCount = 0;
      }
    } else {
      this.stepsSinceEncounter = 0;
    }
  }

  // ---- Yellow-style trainer vision (sight -> "!" -> walk-up -> battle) ----
  // An unbeaten trainer NPC with a `sight` cone spots the player standing in
  // its line, plays the alert, and walks over. Checked between steps only.
  // Duo NPCs (duoPartner) walk up together for a shared ambush.
  checkSightLines() {
    const p = this.player;
    if (p.moving) return false;
    const g = this.game;
    for (const n of this.map.npcs) {
      if (!n.trainer || !n.sight) continue;
      if (n._actorHidden) continue; // Wave ACT: a hidden actor spots no one
      if (g.state.story.flags['beat_' + n.trainer]) continue;
      const dir = n.sight.dir || 'down';
      const range = n.sight.range || 3;
      const dx = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
      const dy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
      for (let i = 1; i <= range; i++) {
        const tx = this.npcX(n) + dx * i, ty = this.npcY(n) + dy * i;
        if (tx === p.tx && ty === p.ty) { this.startChallenge(n); return true; }
        if (!this.walkable(tx, ty)) break; // sight blocked (wall, rock, another NPC)
      }
    }
    return false;
  }

  startChallenge(spotter) {
    const g = this.game;
    const parts = [{ npc: spotter, cx: this.npcX(spotter), cy: this.npcY(spotter) }];
    if (spotter.duoPartner) {
      const mate = this.map.npcs.find((n) => n.name === spotter.duoPartner);
      if (mate && !g.state.story.flags['beat_' + mate.trainer]) {
        parts.push({ npc: mate, cx: this.npcX(mate), cy: this.npcY(mate) });
      }
    }
    this.challenge = { parts, phase: 'spot', t: 0, stepT: 0 };
    g.audio.playSfx('trainer-spot'); // original two-note alert (visual twin: the ! mark)
    g.ui.log.push({ ui: 'trainer-spot', npcs: parts.map((q) => q.npc.name) });
  }

  updateChallenge(dt) {
    const g = this.game;
    const ch = this.challenge;
    ch.t += dt * 1000;
    const pl = this.player;
    if (ch.phase === 'spot') {
      if (ch.t >= 500) { ch.phase = 'walk'; ch.t = 0; ch.stepT = 0; }
      return;
    }
    // Walk phase: each challenger steps toward a tile adjacent to the player
    // (150ms/tile). The battle transition covers the snap-back to home tiles.
    const arrived = (q) => Math.abs(q.cx - pl.tx) + Math.abs(q.cy - pl.ty) <= 1;
    if (ch.parts.every(arrived) || ch.t > 3500) {
      const npc = ch.parts[0].npc;
      this.challenge = null;
      this.startTrainerBattle(npc);
      return;
    }
    ch.stepT += dt * 1000;
    if (ch.stepT >= 150) {
      ch.stepT = 0;
      for (const q of ch.parts) this.stepChallengerToward(q);
    }
  }

  stepChallengerToward(q) {
    const pl = this.player;
    if (Math.abs(q.cx - pl.tx) + Math.abs(q.cy - pl.ty) <= 1) return;
    const dx = pl.tx - q.cx, dy = pl.ty - q.cy;
    const opts = Math.abs(dx) >= Math.abs(dy)
      ? [[q.cx + Math.sign(dx), q.cy], [q.cx, q.cy + Math.sign(dy)]]
      : [[q.cx, q.cy + Math.sign(dy)], [q.cx + Math.sign(dx), q.cy]];
    for (const [nx, ny] of opts) {
      if (nx === pl.tx && ny === pl.ty) continue; // never step onto the player
      if (this.walkable(nx, ny)) {
        // Premium+ W4: the challenger FACEs its walk-up step (and draws
        // the walk pair in render) instead of gliding front-facing.
        if (q.npc) q.npc._face = nx !== q.cx ? (nx > q.cx ? 'right' : 'left') : (ny > q.cy ? 'down' : 'up');
        q.cx = nx; q.cy = ny; return;
      }
    }
  }

  // ---- Wave ACT: the scripted actor walker ----
  // An actor with somewhere to be walks tile by tile at the
  // challenge pace (150ms/tile), input locked exactly as for a
  // trainer walk-up. Routing is a fresh BFS to the next waypoint on
  // every step, over the live occupancy grid — a temporary block
  // (the player, a wanderer) detours or waits instead of failing.
  // If the PLAYER alone seals the route for ~1.5s the actor brushes
  // past (a single overlapping step): a scripted departure can never
  // soft-lock the scene. Reduced Motion completes walks instantly —
  // the wander-freeze discipline applied to scripted motion.
  queueActorWalk(npc, waypoints, onArrive) {
    if (!npc) { if (onArrive) onArrive(); return; }
    if (!npc._stage) {
      const cx = this.npcX(npc), cy = this.npcY(npc);
      npc._stage = { x: cx, y: cy, fx: cx, fy: cy, glide: 0 };
    }
    delete npc._wander;
    const pts = (waypoints || []).filter((p) => Array.isArray(p) && p.length === 2);
    if (!pts.length) { if (onArrive) onArrive(); return; }
    const st = this.game && this.game.state;
    if (st && st.settings && st.settings.reducedMotion) {
      const last = pts[pts.length - 1];
      npc._stage = { x: last[0], y: last[1], fx: last[0], fy: last[1], glide: 0 };
      if (onArrive) onArrive();
      return;
    }
    if (!this.actorWalk) this.actorWalk = { jobs: [] };
    this.actorWalk.jobs.push({ npc, pts, ix: 0, stepT: 0, sealed: 0, onArrive });
  }

  actorStepLegal(n, x, y, allowPlayer) {
    const t = this.tileAt(x, y);
    if (!(WALKABLE.has(t) || (this.sysWalkableExtra && this.sysWalkableExtra(x, y)))) return false;
    if (this.boulderAt && this.boulderAt(x, y)) return false;
    for (const m of this.map.npcs) {
      if (m === n || m._actorHidden) continue;
      if (this.npcX(m) === x && this.npcY(m) === y) return false;
    }
    if (!allowPlayer) {
      if (x === this.player.tx && y === this.player.ty) return false;
      const ptx = Math.round(this.partner.px / TILE), pty = Math.round(this.partner.py / TILE);
      if (x === ptx && y === pty) return false;
    }
    return true;
  }

  actorBfsStep(n, tx, ty, allowPlayer) {
    const sx = this.npcX(n), sy = this.npcY(n);
    if (sx === tx && sy === ty) return null;
    const prev = new Map([[sx + ',' + sy, null]]);
    const q = [[sx, sy]];
    const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]];
    while (q.length) {
      const [x, y] = q.shift();
      for (const [dx, dy] of dirs) {
        const nx = x + dx, ny = y + dy, k = nx + ',' + ny;
        if (prev.has(k)) continue;
        if (!this.actorStepLegal(n, nx, ny, allowPlayer)) continue;
        prev.set(k, [x, y]);
        if (nx === tx && ny === ty) {
          let cur = [nx, ny];
          while (true) {
            const p = prev.get(cur[0] + ',' + cur[1]);
            if (!p || (p[0] === sx && p[1] === sy)) return cur;
            cur = p;
          }
        }
        q.push([nx, ny]);
      }
    }
    return null;
  }

  updateActorWalk(dt) {
    const w = this.actorWalk;
    if (!w || !w.jobs.length) { this.actorWalk = null; return; }
    const job = w.jobs[0];
    const n = job.npc;
    if (n._stage && n._stage.glide > 0) n._stage.glide = Math.max(0, n._stage.glide - dt * 1000);
    job.stepT += dt * 1000;
    if (job.stepT < 150) return;
    job.stepT = 0;
    let guard = 0;
    while (job.ix < job.pts.length && guard++ < 64
      && this.npcX(n) === job.pts[job.ix][0] && this.npcY(n) === job.pts[job.ix][1]) job.ix++;
    if (job.ix >= job.pts.length) {
      if (n._stage) { n._stage.fx = n._stage.x; n._stage.fy = n._stage.y; n._stage.glide = 0; }
      w.jobs.shift();
      if (!w.jobs.length) this.actorWalk = null;
      if (job.onArrive) job.onArrive();
      return;
    }
    const target = job.pts[job.ix];
    let step = this.actorBfsStep(n, target[0], target[1], false);
    if (!step) {
      job.sealed++;
      if (job.sealed >= 10) step = this.actorBfsStep(n, target[0], target[1], true); // brush past the player only
      if (!step) return; // wait a beat and retry
    }
    job.sealed = 0;
    const cx = this.npcX(n), cy = this.npcY(n);
    n._face = step[0] !== cx ? (step[0] > cx ? 'right' : 'left') : (step[1] > cy ? 'down' : 'up');
    n._stage.fx = cx; n._stage.fy = cy;
    n._stage.x = step[0]; n._stage.y = step[1];
    n._stage.glide = 150;
  }

  startTutorialEncounter() {
    const g = this.game;
    g.state.story.flags.tutorialDone = true;
    this.stepsSinceEncounter = 0;
    this.chainCount = 0; // scripted tutorial isn't part of the random chain (QA-003)
    // Lv 3 SCURRAT: one Thunder Shock drops it to yellow (teaches weakening),
    // its Tackle does ~4 to a Lv 5 VOLTIK (cannot threaten), and the battle
    // engine guarantees the catch once weakened + never lets it faint.
    this.enc = {
      phase: 'rustle', t: 0, tutorial: true,
      foe: makeMon('rattata', 3, SPECIES, MOVES),
    };
    g.audio.stopMusic();
    g.audio.encounter();
  }

  startEncounter() {
    const g = this.game;
    const table = this.map.encounters && this.map.encounters.table;
    // Skills-audit wave 2 guard: a map with no land table (the Amber
    // sea lanes, whose islet tile is tall grass over a water-only
    // encounters block) or an empty one can never start an encounter.
    // Without this, a won roll reached pickWeighted([]) and threw
    // mid-step (fault hunt M1). The census gate asserts tables are
    // non-empty; this guard is the engine-side half of that law.
    if (!table || !table.length) return;
    const spId = pickWeighted(table.map((e) => [e.weight, e.species]), g.rng.encounter);
    const entry = table.find((e) => e.species === spId);
    const level = intIn(entry.min, entry.max, g.rng.encounter);
    this.enc = {
      phase: 'rustle', t: 0,
      foe: makeMon(spId, level, SPECIES, MOVES),
    };
    this.stepsSinceEncounter = 0;
    this.chainCount++;
    g.audio.stopMusic();       // area music yields to the battle
    g.audio.encounter();       // rustle + "!" melody (visual twin: rustle anim, then the ! mark)
  }

  updateEncounter(dt) {
    const g = this.game;
    const e = this.enc;
    e.t += dt * 1000;
    // 3-beat: rustle 200ms -> ! 300ms -> transition 400ms (ADR-004, gameux §6)
    if (e.phase === 'rustle' && e.t >= 200) { e.phase = 'exclaim'; e.t = 0; }
    else if (e.phase === 'exclaim' && e.t >= 300) {
      e.phase = 'transition'; e.t = 0;
      // P0/E11: encounter flash gated like battle flashes; reduced motion -> fade.
      if (!g.state.settings.reducedMotion && g.state.settings.shake) g.renderer.flashA = 0.7;
      else if (g.state.settings.reducedMotion) { g.renderer.fadeA = 0.35; g.renderer.fadeColor = '#ffffff'; }
      g.audio.transition(); // whoosh on the wipe; soft blip under reduced motion
    }
    else if (e.phase === 'transition' && e.t >= 400) {
      g.renderer.flashA = 0;
      g.renderer.fadeA = 0;
      const foe = e.foe;
      this.enc = null;
      dexRegister(g.state.dex, 'seen', SPECIES[foe.speciesId].dexNo);
      g.scenes.push(new BattleScene({ kind: 'wild', foe, returnTo: this, tutorial: !!e.tutorial, rt: g.state.settings.battleStyle !== 'classic' }));
    }
    if (g.renderer.flashA > 0 && e.phase !== 'transition') {
      g.renderer.flashA = Math.max(0, g.renderer.flashA - dt * 3);
    }
  }

  petPartner() {
    // P1/D7: mood-pip tap and the faced-tile interaction share one path.
    // Partner interaction: VOLTIK emotes when talked to; petting cheers it up.
    const g = this.game;
    g.state.pikachu.mood = 'happy'; // a petting cheers it up (D7: mood reacts to beats)
    g.ui.toast('VOLTIK ' + (PARTNER_MOODS[g.state.pikachu.mood] || PARTNER_MOODS.happy));
    g.audio.playSfx('partner-happy'); // visual twin: VOLTIK hop + mood pip
    g.ui.updateMoodPip();
    return true;
  }

  // RUN2 FIX 2: the faced target's guard key (map + faced tile).
  _facedKey() {
    const p = this.player;
    const dx = p.dir === 'left' ? -1 : p.dir === 'right' ? 1 : 0;
    const dy = p.dir === 'up' ? -1 : p.dir === 'down' ? 1 : 0;
    return this.mapId + '|' + (p.tx + dx) + ',' + (p.ty + dy);
  }

  // RUN2 FIX 2: should this confirm-key press be swallowed? True while
  // the guard for the faced target is armed and either the key has not
  // been released since the dialogue closed or the grace has not
  // elapsed. Once both hold, the guard clears and the press talks —
  // deliberate re-talk on a fresh press after release is instant.
  _retalkSwallow() {
    const g2 = this._retalk;
    if (!g2 || g2.key !== this._facedKey()) return false;
    if (g2.released && this._clockMs - g2.at >= RETALK_GRACE_MS) {
      this._retalk = null; // re-armed
      return false;
    }
    return true;
  }

  // RUN2 FIX 2: watch the dialogue an interact opened; when it closes,
  // arm the re-talk guard for that faced target. Runs every tick (modal
  // or not) from update(). Chained dialogues (a close whose callback
  // immediately opens the next) never show a closed tick, so the guard
  // arms only at the true end of the chain.
  _trackTalkRearm(g) {
    const open = !!(g.ui && g.ui.dialogueOpen);
    if (this._talkPending && open) this._talkPending.live = true;
    if (this._dlgOpenPrev && !open && this._talkPending && this._talkPending.live) {
      this._retalk = {
        key: this._talkPending.key, at: this._clockMs,
        released: !(g.input && g.input.isHeld && g.input.isHeld('a')),
      };
      this._talkPending = null;
    }
    if (this._retalk && g.input && g.input.isHeld && !g.input.isHeld('a')) this._retalk.released = true;
    this._dlgOpenPrev = open;
  }

  tryInteract() {
    const g = this.game;
    const p = this.player;
    const dx = p.dir === 'left' ? -1 : p.dir === 'right' ? 1 : 0;
    const dy = p.dir === 'up' ? -1 : p.dir === 'down' ? 1 : 0;
    const fx = p.tx + dx, fy = p.ty + dy;
    // Partner interaction (facing VOLTIK's tile)
    const ptx = Math.round(this.partner.px / TILE), pty = Math.round(this.partner.py / TILE);
    if (fx === ptx && fy === pty) return this.petPartner();
    // RUN2 FIX 2: record the faced target — every dialogue an interact
    // can open (NPC/sysNpc talk, trainer talk, signs, sysInteract
    // objects) dispatches from below this point, so this one record
    // covers them all. The re-arm guard itself is enforced on the
    // INPUT path (see _retalkSwallow, called from update): the defect
    // is a confirm-key mash, and only a key press can re-trigger a
    // talk in play. The interact logic here stays instant for any
    // caller — designed back-to-back talk chains (quiz re-asks, tale
    // stages, object re-fires) are game logic, not key mashing.
    this._talkPending = { key: this._facedKey(), live: false };
    // Systems interactions (item balls, hidden items, field moves, fishing)
    if (this.sysInteract && this.sysInteract(fx, fy)) return true;
    // Wave 5a: the Center counter (tile char '\u03b1') is furniture the
    // nurse stands BEHIND — talking over it is the canonical Center
    // interaction. If the faced tile is a counter and an NPC stands
    // directly beyond it, interact with that NPC. Counters with no one
    // beyond them stay inert scenery.
    const facedNpc = this.npcAt(fx, fy);
    const npc = facedNpc || ((this.tileAt(fx, fy) === '\u03b1') ? this.npcAt(fx + dx, fy + dy) : null);
    if (npc) {
      // Premium+ W4 (AN-4): the talked-to NPC turns to face the player —
      // sprite facing = interaction facing, from every approach side.
      const fdx = p.tx - this.npcX(npc), fdy = p.ty - this.npcY(npc);
      npc._face = Math.abs(fdx) >= Math.abs(fdy)
        ? (fdx > 0 ? 'right' : 'left') : (fdy > 0 ? 'down' : 'up');
      if (this.sysNpc && this.sysNpc(npc)) return true;
      if (npc.trainer) { this.startTrainerBattle(npc); return true; }
      const lines = this.npcDialogueLines ? this.npcDialogueLines(npc) : npc.dialogue.map((l) => l.replace('{player}', g.state.player.name));
      // GD balance: data-driven one-time item gifts (ball economy top-ups).
      const after = () => {
        if (npc.give && !g.state.story.flags[npc.give.flag]) {
          g.state.story.flags[npc.give.flag] = true;
          for (const item of Object.keys(npc.give.items)) {
            g.state.bag[item] = (g.state.bag[item] || 0) + npc.give.items[item];
          }
          g.ui.toast('Received ' + npc.give.text + '!');
        }
      };
      if (npc.heal) {
        g.ui.say(lines, () => {
          this.healParty(false);
          g.ui.say(npc.afterHeal || ['All better!'], after, npc.name);
        }, npc.name);
      } else {
        g.ui.say(lines, after, npc.name);
      }
      return true;
    }
    const sign = this.signAt(fx, fy);
    if (sign) { g.ui.say([sign.text]); return true; }
    // Also check the tile the player stands on for signs (adjacent readability)
    return false;
  }

  startTrainerBattle(npc) {
    const g = this.game;
    if (g.state.story.flags['beat_' + npc.trainer]) {
      g.ui.say(npc.dialogue.slice(1), null, npc.name);
      return;
    }
    // ADR-025 §2: Gary's intro/lose TEXT varies by bond tier (a cloned
    // def — team/AI/stats are the authored def's own, R3); the battle's
    // first outcome feeds the rival/duo ledger as a bond SOURCE. The
    // recording lives here, in the layer that constructs the battle —
    // the battle code itself never reads a bond value.
    const t = bondTrainerVariant(g.state, TRAINERS[npc.trainer]);
    g.ui.say(t.intro, () => {
      g.scenes.push(new BattleScene({
        kind: 'trainer', trainer: t, returnTo: this, rt: g.state.settings.battleStyle !== 'classic',
        onEnd: (won, fled) => { recordBattleBond(g.state, t.id, won, fled); },
      }));
    }, npc.name);
  }

  healParty(announce) {
    const g = this.game;
    for (const m of g.state.party) {
      m.hp = m.maxHp; m.status = null;
      m.stages = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
      for (const mv of m.moves) mv.pp = mv.maxPp;
    }
    g.audio.playSfx('heal');
    if (announce) g.ui.toast('Your Kin were healed to full health!');
  }

  openPauseMenu() {
    const g = this.game;
    // P1/J2: player card header + Quit to title (confirm; autosaves first).
    const badges = g.state.badges.kanto.length;
    const mins = Math.floor((g.state.player.playtimeSec || 0) / 60);
    // Track B: account row — logged in shows the account menu; guest target
    // keeps the honest disabled row (Track A). Guests get NO row here: the
    // old 'Log in to sync ★' upsell was removed (login lives on the title
    // Terminal); a null row is filtered out of the menu list below.
    const authEnabled = (typeof AUTH_ENABLED !== 'undefined' && AUTH_ENABLED);
    const accountRow = !authEnabled
      ? { label: 'Account — coming in a later update', value: 'account', disabled: true }
      : g.authUser
        ? { label: 'Account', value: 'account' }
        : null;
    g.ui.showMenu('MENU', [
      { label: g.state.player.name + ' · ' + DIFFICULTY_LABELS[difficultyOf(g.state)] + ' · ' + badges + ' badges · ' + mins + 'm · $' + g.state.player.money, value: null, disabled: true }, // Game-feel C: balance on the card (was Mart-menu only)
      { label: this.map.name, value: null, disabled: true },
      { label: 'Bag', value: 'bag' },
      { label: 'Party', value: 'party' },
      { label: 'Dex', value: 'dex' },
      { label: 'Journey', value: 'journey' },
      { label: 'Save', value: 'save' },
      { label: 'Options', value: 'options' },
      ...(accountRow ? [accountRow] : []),
      { label: 'Quit to title', value: 'quit' },
      { label: 'Close', value: 'close' },
    ], (value) => {
      if (value === 'bag') g.openBag();
      else if (value === 'party') g.openParty();
      else if (value === 'dex') g.openDex();
      else if (value === 'journey') g.openJourney();
      else if (value === 'save') g.openSave();
      else if (value === 'options') g.openOptions();
      else if (value === 'account' && authEnabled && g.authUser) AUTH.openAccountMenu(g);
      else if (value === 'quit') {
        g.ui.showMenu('Quit to title? (autosaves first)', [
          { label: 'Quit', value: 'yes' },
          { label: 'Keep playing', value: 'no' },
        ], (v) => {
          if (v === 'yes') {
            g.saveGame(true);
            g.scenes.replace(new BootScene());
          }
        });
      }
    });
  }

  areaCompletion() {
    const g = this.game;
    if (!this.map.encounters) return null;
    const species = [...new Set((this.map.encounters.table || []).map((e) => e.species))];
    const caught = species.filter((s) => g.state.dex.caught[SPECIES[s].dexNo]).length;
    return { caught, total: species.length };
  }

  // Premium+ W5 (LD-2): the scene's time-of-day phase. One source of
  // truth with the clock glyph: the wall hour. A rig/QA override may be
  // set on the game object (_tintPhase) to capture a chosen phase.
  // Caves own their darkness (no tint, no swaps) and interiors keep
  // their authored palettes — both resolve as day.
  currentPhase() {
    const g = this.game;
    let ph = g._tintPhase || null;
    if (!ph) {
      let hour = 12;
      try { hour = new Date().getHours(); } catch (e) { /* headless */ }
      ph = phaseOfHour(hour);
    }
    return ph;
  }
  worldPhase() {
    if (!this.map || this.map.dark || this.map.indoor) return 'day';
    return this.currentPhase();
  }

  render(r) {
    const g = this.game;
    const T = TILE;
    const wPhase = this.worldPhase();
    // Camera centers on player
    r.centerOn(this.player.px + T / 2, this.player.py + T / 2, this.w * T, this.h * T);
    r.begin();
    // Tiles: hand-authored ART; Wave 1 composes each cell from variant +
    // transition layers resolved against its neighbours (art.mjs
    // resolveTileLayers) — presentation only, map data untouched.
    // void stays a solid fill.
    const vr = r.viewRect();
    const x0 = Math.max(0, Math.floor(vr.x0 / T)), x1 = Math.min(this.w - 1, Math.ceil(vr.x1 / T));
    const y0 = Math.max(0, Math.floor(vr.y0 / T)), y1 = Math.min(this.h - 1, Math.ceil(vr.y1 / T));
    const kindAt = (tx, ty) => (ty < 0 || ty >= this.map.rows.length || tx < 0 || tx >= this.map.rows[ty].length)
      ? null : g.tileKind(this.map.rows[ty][tx]);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const ch = this.map.rows[y][x];
        const layers = g.tileLayers(g.tileKind(ch), x, y, kindAt, wPhase, this.mapId);
        // Premium+ W6 (TX-3): tall art (16x32 / 16x48 pieces) is
        // BOTTOM-ANCHORED on its existing cell — the piece overhangs
        // upward, footprints never change. 16px layers draw as before.
        if (layers.length) { for (const spr of layers) r.blit(spr, x * T, y * T - Math.max(0, spr.height - T)); }
        else g.ctx2dfill('#101018', x * T, y * T, T, T); // void
      }
    }
    // Premium+ W7 (TX-6/PL-1): during the warp transition's door beat,
    // the stepped door draws its W6 open frame with a warm interior
    // light spill on the threshold cell south of it.
    if (this.warpFx && this.warpFx.phase === 'door' && this.warpFx.doorKind) {
      const fx = this.warpFx;
      const spr = g.doorOpenSprite ? g.doorOpenSprite(fx.doorKind, this.mapId) : null;
      const c = r.ctx;
      c.fillStyle = 'rgba(255,214,130,0.35)';
      c.fillRect(fx.doorX * T, (fx.doorY + 1) * T, T, T);
      if (spr) r.blit(spr, fx.doorX * T, fx.doorY * T);
    }
    // Encounter rustle effect
    if (this.enc && this.enc.phase === 'rustle') {
      const jx = (this.game.rng.misc() - 0.5) * 3;
      const gspr = g.tileSprite('grass');
      if (gspr) r.blit(gspr, this.player.tx * T + jx, this.player.ty * T);
    }
    // Premium+ W3: footstep puffs (3 expanding rect frames per class).
    if (this.puffs.length) {
      const c = r.ctx;
      const PUFF_COL = { grass: '111,180,92', dust: '203,178,122', splash: '191,232,240', cave: '154,143,168' };
      for (const pf of this.puffs) {
        const f = Math.min(2, Math.floor(pf.t / 100));
        const s = 4 + f * 4, a = (0.5 - f * 0.18).toFixed(2);
        c.fillStyle = 'rgba(' + PUFF_COL[pf.cls] + ',' + a + ')';
        c.fillRect(pf.x + 8 - s / 2, pf.y + 13, s, 2);
        c.fillRect(pf.x + 2, pf.y + 14 - f, 3, 2);
        c.fillRect(pf.x + 11, pf.y + 14 - f, 3, 2);
      }
    }
    // Premium+ W3: surf wake under the player while surfing (2f tile).
    if (this.surfing && g.tileCache && g.tileCache.wakeFrames && g.tileCache.wakeFrames.length) {
      const still = g.state.settings.reducedMotion;
      const wf = g.tileCache.wakeFrames[still ? 0 : Math.floor(g._animT / 400) % g.tileCache.wakeFrames.length];
      if (wf) r.blit(wf, Math.round(this.player.px), Math.round(this.player.py));
    }
    // Systems world dressing: item balls, cut stumps, cave darkness
    // (ground decals + lighting overlay — boulders moved to the sorted
    // pass below in W5, they are world OBJECTS with a feet line).
    if (this.sysRenderWorld) this.sysRenderWorld(r);
    // Premium+ W5 (LD-3): Y-SORTED character/object draw. NPCs,
    // challengers, boulders, the follower and the player draw in ONE
    // pass sorted by feet line (ascending) — whoever stands further
    // south draws later and occludes correctly. The list is the
    // enter()-allocated array, truncated and refilled (no per-frame
    // allocation); the sort is stable and the player is pushed last,
    // so the player wins exact feet-line ties (readability rule).
    // Wave 0 draw standard: bottom-anchored via blitCharacter; the
    // legacy NPC feet line (tileY - 4 + 16) is preserved exactly.
    const list = this._drawList || (this._drawList = []);
    list.length = 0;
    for (const n of this.map.npcs) {
      if (n._actorHidden) continue; // Wave ACT: hidden actors are not drawn
      let nx = n.x * T, footY = n.y * T - 4 + T;
      const cq = this.challenge && this.challenge.parts.find((q) => q.npc === n);
      if (cq) { nx = cq.cx * T; footY = cq.cy * T - 4 + T; }
      else if (n._stage) {
        // Wave ACT: lifecycle-staged actors draw at their staged
        // tile, gliding over a scripted walk's 150ms step.
        const s = n._stage;
        let rx = s.x, ry = s.y;
        if (s.glide > 0) {
          const k = 1 - s.glide / 150;
          rx = s.fx + (s.x - s.fx) * k;
          ry = s.fy + (s.y - s.fy) * k;
        }
        nx = rx * T; footY = ry * T - 4 + T;
      }
      else if (n._wander) {
        // Premium+ W4: wanderers draw at their current tile, gliding
        // between tiles over the step's 280ms in their walk pair.
        const w = n._wander;
        let rx = w.x, ry = w.y;
        if (w.glide > 0) {
          const k = 1 - w.glide / 280;
          rx = w.fx + (w.x - w.fx) * k;
          ry = w.fy + (w.y - w.fy) * k;
        }
        nx = rx * T; footY = ry * T - 4 + T;
      }
      const moving = !!cq || !!(n._stage && n._stage.glide > 0) || !!(n._wander && n._wander.glide > 0);
      const spr = g.npcFrame(n, { dir: n._face || 'down', moving });
      list.push({ y: footY, spr, x: nx, footY });
    }
    if (this.sysCollectDrawItems) this.sysCollectDrawItems(list);
    // Partner (hop) + player positions (drawn via the list below).
    // Wave 3a follower visibility (PRESENTATION ONLY — the partner's
    // logical position, the trail and every interaction check keep
    // using this.partner.px/py untouched): the follower steps aside a
    // full tile west when stacked on the player's tile, ~10px east
    // when sharing the player's column — always BESIDE Ash.
    const hop = Math.abs(Math.sin(this.partner.hop)) * 3;
    let fpx = Math.round(this.partner.px);
    const fpy = Math.round(this.partner.py);
    if (fpx === Math.round(this.player.px) && fpy === Math.round(this.player.py)) fpx -= T;
    else if (fpx === Math.round(this.player.px)) fpx += 10;
    const partnerSpr = g.partnerFrame(!this.player.moving && !this.partnerMoving, {
      dir: this.partnerDir || this.player.dir,
      stillMs: this.player.moving ? 0 : (this.stillMs || 0),
    });
    list.push({ y: fpy + T, spr: partnerSpr, x: fpx, footY: fpy + T - Math.round(hop), groundY: fpy + T });
    list.push({ y: Math.round(this.player.py) + T, spr: g.playerSprite(this.player), x: Math.round(this.player.px), footY: Math.round(this.player.py) + T });
    list.sort((a, b) => a.y - b.y);
    for (const e of list) {
      if (e.draw) { e.draw(r); continue; }
      if (e.groundY != null) r.blitCharacter(e.spr, e.x, e.footY, e.groundY);
      else r.blitCharacter(e.spr, e.x, e.footY);
    }
    // W7 hook (TX-7): the foreground layer (canopy overhangs, roof
    // eaves) composes ON TOP of this sorted pass — the scene calls
    // sysRenderForeground here when W7 ships it. Nothing draws today.
    if (this.sysRenderForeground) this.sysRenderForeground(r);
    // Premium+ W5 (LD-2): time-of-day tint — ONE flat overlay over the
    // WORLD layer only, drawn after the sorted world pass and before
    // every HUD/canvas-text draw below (banner, clock glyph, prompts),
    // so text is never tinted. Day = alpha 0 (no draw). Off in caves
    // and interiors (worldPhase pins those to day). Reduced Motion
    // changes nothing here: the tint is illumination, it snaps with
    // the phase and never animates/pulses.
    if (wPhase !== 'day') {
      const tint = PHASE_TINTS[wPhase];
      if (tint && tint.alpha > 0) {
        const c = r.ctx;
        c.fillStyle = 'rgba(' + tint.rgb[0] + ',' + tint.rgb[1] + ',' + tint.rgb[2] + ',' + tint.alpha + ')';
        c.fillRect(r.camX - T, r.camY - T, r.viewW + 2 * T, r.viewH + 2 * T);
      }
    }
    // HD-2D light pass (src/game/hd-light.mjs): grade, vignette, cave torch.
    drawHdLight(r, g, wPhase, this.map, this.player, this);
    // Stage H4a (ruling 4): the visual weather layer — the Premium+
    // atmosphere pass, drawn over the tinted world and under every
    // HUD/text draw below. Presentation only (src/game/weather.mjs):
    // the current map's weather field, or the climax-state override
    // while its flags stand. Maps with no field resolve clear.
    drawWeatherOverlay(r, g, weatherForMap(g.state, this.map));
    // Yellow-style spot "!" over each challenger during the alert beat.
    if (this.challenge && this.challenge.phase === 'spot') {
      for (const q of this.challenge.parts) {
        r.text('!', q.cx * T + 4, q.cy * T - 16, { size: 14, bold: true, color: '#e84040' });
      }
    }
    // "!" exclamation
    if (this.enc && this.enc.phase === 'exclaim') {
      r.text('!', this.player.px + 4, this.player.py - 14, { size: 14, bold: true, color: '#e84040' });
    }
    // P1/C6: movement tutorial — the coach line moved to a one-shot DOM toast
    // (syncHud). On the map only a subtle spawn ring remains: it fades out
    // over the first 1.2s after spawn and never pulses again (the old endless
    // pulse read as a target reticle). The partner '▼' fades with it.
    if (this.moveTut) {
      const fade = Math.max(0, 1 - this.moveTut.t / 1.2);
      if (fade > 0) {
        const gold = 'rgba(255,233,168,' + fade.toFixed(3) + ')';
        const c = r.ctx;
        c.strokeStyle = gold; c.lineWidth = 2;
        c.beginPath(); c.arc(this.player.px + 8, this.player.py + 8, 12, 0, Math.PI * 2); c.stroke();
        r.text('▼', Math.round(this.partner.px) + 4, Math.round(this.partner.py) - 28, { size: 14, bold: true, color: gold, shadow: false });
      }
    }
    // P1/D5: contextual interaction prompt bubble.
    const prompt = this.interactPrompt();
    if (prompt) {
      const bx = Math.round(this.player.px) - 24, by = Math.round(this.player.py) - 30;
      r.panel(bx, by, 76, 20, '#f8f8f0', '#202028');
      // Centered in the bubble: with align:'center', x is the center point.
      // UI v2.4.1: the prompt is prose the player reads — bold body face
      // at 16 (was 400/14, same thin-stem defect class as the dialogue).
      r.text(prompt, bx + 38, by + 2, { size: 16, bold: true, color: '#202028', shadow: false, align: 'center' });
    }
    // P1/D8: clock glyph — day/night pixel icon (no text, ambient).
    this.renderClockGlyph(r);
    r.end();
    // HUD lives in DOM chips now (UI seat): the area banner, the permanent
    // objective line, the area-completion line and the Dex counter are no
    // longer draped over the map as canvas text. Values are pushed on change.
    this.syncHud();
  }

  // Push location / objective / dex values to the UI seat's DOM chips, only
  // when a value actually changed. Every call is guarded so builds (and
  // headless suites) without the new UI methods never crash. The strings are
  // byte-identical to the old canvas draws — only the presentation moved.
  // The area banner and the movement tutorial become one-shot toasts.
  syncHud() {
    const g = this.game;
    const ui = g && g.ui;
    if (!ui) return;
    if (ui.setLocationChip) {
      const loc = this.map.name;
      if (loc !== this._hudLoc) { this._hudLoc = loc; ui.setLocationChip(loc); }
    }
    if (ui.setObjectiveChip) {
      const obj = this.objectiveText();
      if (obj !== this._hudObj) { this._hudObj = obj; ui.setObjectiveChip(obj); }
    }
    if (ui.setDexChip) {
      // ADR-027 D5: the pill answers "what am I completing NOW" — the
      // current arc's cumulative horizon from the registry (151 in
      // Arcs 1/1.5), never the 1025 data frame (DEX_TOTAL stays the
      // data-layer constant; presentation reads the registry).
      const dex = 'Dex ' + dexCaughtCount(g.state.dex) + '/' + dexHorizonFor(g.state);
      if (dex !== this._hudDex) { this._hudDex = dex; ui.setDexChip(dex); }
    }
    if (ui.hudToast) {
      // Banner trigger: the banner object is REPLACED on every trigger —
      // in onStep's warp path and in overworld-systems (surf/fly/safari) —
      // so a fresh object with t > 0 is exactly one toast, never per frame.
      if (this.banner && this.banner.t > 0 && this.banner !== this._hudBannerObj) {
        this._hudBannerObj = this.banner;
        ui.hudToast(this.banner.text, 2600);
      }
      // Movement tutorial toast: once — Game-feel F3: it fires when the
      // player takes their first step (the moment it teaches), never at
      // spawn under the chapter card, and never while a chapter card is
      // open (one overlay at a time). moveTut dismisses on that same
      // first step, so the pending flag lives on the scene, not the tut.
      if (this.moveTut) this._tutToastArmed = true;
      if (this._tutToastArmed && !this._tutToastSent && this.trail && this.trail.length > 0 && !ui.chapterCard) {
        this._tutToastSent = true;
        this._tutToastArmed = false;
        ui.hudToast('Walk with the D-pad — VOLTIK follows you!', 3600);
      }
    }
  }

  // P1/D5: what would A do on the faced tile? (bubble text, or null)
  interactPrompt() {
    const p = this.player;
    const dx = p.dir === 'left' ? -1 : p.dir === 'right' ? 1 : 0;
    const dy = p.dir === 'up' ? -1 : p.dir === 'down' ? 1 : 0;
    const fx = p.tx + dx, fy = p.ty + dy;
    const ptx = Math.round(this.partner.px / TILE), pty = Math.round(this.partner.py / TILE);
    if (fx === ptx && fy === pty) return 'A: Pet';
    const facedNpc = this.npcAt(fx, fy)
      || ((this.tileAt(fx, fy) === '\u03b1') ? this.npcAt(fx + dx, fy + dy) : null);
    if (facedNpc) return facedNpc.pc ? 'A: PC' : 'A: Talk'; // UI v2.3: the storage terminal names itself
    if (this.signAt(fx, fy)) return 'A: Read';
    return null;
  }

  // P1/D6: current story objective — quest-driven (WS6), slice spine as fallback.
  objectiveText() {
    if (this.sysObjective) { const t = this.sysObjective(); if (t) return t; }
    const f = this.game.state.story.flags;
    if (!f.beat_brock) return '▶ Earn the Boulder Badge';
    return '▶ Explore Arden';
  }

  // P1/D8: day/night pixel icon, top-right of canvas.
  renderClockGlyph(r) {
    const g = this.game;
    let hour = 12;
    try { hour = new Date().getHours(); } catch (e) { /* headless */ }
    const day = hour >= 6 && hour < 18;
    const x = r.viewW - 20, y = 22;
    const c = r.ctx;
    if (day) {
      c.fillStyle = '#f8d030';
      c.fillRect(x + 3, y, 6, 12); c.fillRect(x, y + 3, 12, 6);
      c.fillStyle = '#fff2b0';
      c.fillRect(x + 4, y + 4, 4, 4);
    } else {
      c.fillStyle = '#bfe8f0';
      c.fillRect(x + 3, y + 1, 6, 10); c.fillRect(x + 5, y, 8, 12);
      c.fillStyle = '#101018';
      c.fillRect(x + 6, y + 2, 5, 8);
    }
  }
}

// Wave ACT: apply the actor-lifecycle mixin (enter/move/exit/show/hide + tale watcher + parley entry).
Object.assign(OverworldScene.prototype, actorLifecycleMixin);
