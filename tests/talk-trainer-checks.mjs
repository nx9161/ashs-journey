// talk-trainer-checks.mjs — the talk-to-trainer dispatch law
// (skills-audit fix wave, 2026-11-29).
//
// The defect class: tryInteract asks sysNpc BEFORE its trainer
// branch, and sysNpc's generic claims (event / mart / services)
// returned true unconditionally — an NPC carrying both `trainer`
// and one of those fields had its battle silently eaten by the talk
// path, forever. Sight challenges bypass sysNpc, which is why the
// headless sight tests never saw it (the original bug escaped
// exactly that way). The fix is a guard inside sysNpc, placed after
// every designed battle/story branch and before the generic claims:
// a battle-ready trainer (def exists, not yet beaten) declines the
// generic claims, so tryInteract starts the battle.
//
// This suite drives the REAL bundle headlessly and asserts:
//   A. control: an unflagged trainer battles when talked to;
//   B. the defect case: the same kind of trainer carrying an `event`
//      flag, and again carrying a `mart` field, battles when talked
//      to (pre-fix both talks were swallowed by the generic claim);
//   C. a BEATEN flagged trainer does not battle again on talk;
//   D. a designed pre-battle story flow still claims first: Sybil's
//      Town Tale beats (message delivery, the thanks choice) play on
//      talk, and only once the tale declines does her gym battle
//      start — the tale's own "the gym battle itself is the way
//      through" law;
//   E. the Amber Crew flow is untouched: Sela's talk opens her
//      target-range challenge (no instant battle), and completing
//      the challenge starts her leader battle.
// Run: node tests/talk-trainer-checks.mjs

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildGameJs } = await import(join(ROOT, 'scripts/build.mjs'));

globalThis.localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
globalThis.__SEED__ = 424242;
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
  const input = game.input, ui = game.ui, st = game.state;
  const tick = (n) => game.loop.stepTicks(n || 2);
  const pressA = () => { input.inject('a'); tick(2); input.release('a'); };
  function drain(max) {
    let n = 0;
    while ((ui.dialogueOpen || (game.scenes.top && game.scenes.top.msgOpen)) && n < (max || 400)) { pressA(); n++; }
  }
  const mk = (id, moves) => { const m = makeMon(id, 75, SPECIES, MOVES); m.moves = moves.map((x) => ({ id: x, pp: MOVES[x].pp, maxPp: MOVES[x].pp })); return m; };
  st.party = [
    mk('partner', ['thunderbolt', 'quickattack', 'thunderwave', 'slam']),
    mk('venusaur', ['razorleaf', 'bodyslam', 'sleeppowder', 'cut']),
    mk('charizard', ['flamethrower', 'slash', 'fly', 'firespin']),
    mk('blastoise', ['surf', 'icebeam', 'bodyslam', 'bite']),
    mk('gengar', ['psychic', 'hypnosis', 'nightshade', 'thunderbolt']),
    mk('snorlax', ['bodyslam', 'hyperbeam', 'rest', 'earthquake']),
  ];
  st.money = 50000;
  st.bag.pokeball = 20; st.bag.ultraball = 20; st.bag.fullrestore = 9; st.bag.maxrevive = 9;

  function gotoMap(map, x, y) {
    st.story.position = { map, x, y, dir: 'down' };
    const ow = new OverworldScene();
    game.scenes.replace(ow); ow.enter(); tick(4);
    return ow;
  }
  function driveBattle() {
    let guard = 0;
    while ((game.scenes.top instanceof BattleScene) && guard < 900) {
      guard++;
      drain(60);
      if (!(game.scenes.top instanceof BattleScene)) break;
      const b = game.scenes.top;
      if (ui.menuOpen) {
        const m = ui.menu;
        if (m.kind === 'commands') {
          const idx = m.items.findIndex((it) => !it.disabled && it.value === 'fight');
          ui.debugChoose(idx >= 0 ? idx : 0); tick(3);
        } else if (m.title === 'Choose a move') {
          let best = 0, bs = -1;
          const foeTypes = SPECIES[b.foe.speciesId].types, allyTypes = SPECIES[b.ally.speciesId].types;
          m.items.forEach((it, i) => { if (it.disabled) return; const slot = b.ally.moves[i]; if (!slot) return; const md = MOVES[slot.id]; const sc = md.cat === 'status' ? 0.05 : (md.power || 0) * effectiveness(md.type, foeTypes) * (allyTypes.includes(md.type) ? 1.5 : 1); if (sc > bs) { bs = sc; best = i; } });
          ui.debugChoose(best); tick(3);
        } else if (m.title === 'Choose next Kin' || m.title === 'Party') {
          const idx = st.party.findIndex((mm) => mm.hp > 0 && mm !== b.ally);
          ui.debugChoose(idx >= 0 ? idx : m.items.length - 1); tick(3);
        } else { ui.debugChoose(m.items.length - 1); tick(3); }
      } else { pressA(); tick(3); }
    }
    drain(80);
  }
  // Talk to an npc object: stand below it, face up, interact, drain
  // dialogue (menus stay open for the caller to inspect/drive).
  function talkToNpc(ow, npc) {
    ow.player.tx = npc.x; ow.player.ty = npc.y + 1;
    ow.player.px = npc.x * 16; ow.player.py = (npc.y + 1) * 16;
    ow.player.dir = 'up';
    ow.tryInteract();
    drain(160);
  }
  function talkToName(ow, name) {
    const npc = ow.map.npcs.find((n) => n.name === name);
    if (!npc) return null;
    talkToNpc(ow, npc);
    return npc;
  }
  const inBattle = () => game.scenes.top instanceof BattleScene;
  function chooseMenuValue(value) {
    if (!ui.menuOpen) return false;
    const idx = ui.menu.items.findIndex((it) => !it.disabled && it.value === value);
    if (idx < 0) return false;
    ui.debugChoose(idx); tick(3); drain(120);
    return true;
  }
  function drainToMenu(max) {
    let n = 0;
    while (!ui.menuOpen && !inBattle() && n < (max || 200)) { pressA(); tick(2); n++; }
    return ui.menuOpen;
  }
  const CLAIM_FIELDS = ['event', 'mart', 'pc', 'cheat', 'tale', 'orange', 'johto', 'hoenn', 'sinnoh', 'parley', 'sparCoach', 'frontier', 'frontierBrain', 'slots', 'prize', 'trade', 'giveMon', 'revive', 'ferry', 'safariGate', 'safariExit', 'nameRater'];
  function findPlainTrainer(ow) {
    return ow.map.npcs.find((n) => n.trainer && TRAINERS[n.trainer]
      && !st.story.flags['beat_' + n.trainer]
      && !CLAIM_FIELDS.some((f) => n[f]));
  }

  // ---- A. control: unflagged trainer battles on talk ----
  {
    let ow = null, npc = null;
    for (const m of ['route3', 'route4', 'route5', 'route2', 'route6']) {
      ow = gotoMap(m, 5, 5);
      npc = findPlainTrainer(ow);
      if (npc) break;
    }
    ok('A: a plain route trainer exists to talk to', !!npc);
    if (npc) {
      talkToNpc(ow, npc);
      ok('A: talking to an unflagged trainer starts the battle', inBattle());
      driveBattle();
      ok('A: the talked battle completes and records the win', st.story.flags['beat_' + npc.trainer] === true);
    }
  }

  // ---- B. the defect case: generic-claim flags must not eat the battle ----
  for (const [label, flag] of [['event', (n) => { n.event = 'ev_talk_test_never'; }], ['mart', (n) => { n.mart = { stock: [] }; }]]) {
    let ow = null, npc = null;
    for (const m of ['route4', 'route5', 'route3', 'route6', 'route2']) {
      ow = gotoMap(m, 5, 5);
      npc = findPlainTrainer(ow);
      if (npc) break;
    }
    ok('B(' + label + '): a plain route trainer exists', !!npc);
    if (npc) {
      flag(npc);
      talkToNpc(ow, npc);
      ok('B(' + label + '): flagged trainer battles on talk, not swallowed', inBattle());
      driveBattle();
      ok('B(' + label + '): the flagged battle completes and records the win', st.story.flags['beat_' + npc.trainer] === true);

      // ---- C. beaten flagged trainer: no second battle on talk ----
      const ow2 = gotoMap(ow.mapId, 5, 5);
      const again = ow2.map.npcs.find((n) => n.trainer === npc.trainer);
      if (again) {
        flag(again);
        talkToNpc(ow2, again);
        drain(80);
        ok('C(' + label + '): beaten flagged trainer does not battle again', !inBattle());
      }
    }
  }

  // ---- D. Sybil: tale beats claim first, then the gym battle ----
  {
    let ow = gotoMap('dojo', 5, 5);
    const ko = talkToName(ow, 'MASTER KO');
    ok('D: MASTER KO offers the saffron tale', !!ko);
    ow = gotoMap('gym-saffron', 7, 7);
    const sybil = talkToName(ow, 'SYBIL');
    ok('D: SYBIL is in her gym', !!sybil);
    ok('D: tale beat 1 (the message) plays on talk — no battle yet', !inBattle());
    talkToName(ow, 'SYBIL');
    ok('D: tale beat 2 opens the thanks choice — still no battle', !inBattle() && drainToMenu(60) && ui.menu.title === 'Your thanks?');
    ok('D: the IOU choice is accepted', chooseMenuValue('iou'));
    talkToName(ow, 'SYBIL');
    ok('D: once the tale declines, talking starts her gym battle', inBattle());
    driveBattle();
    ok('D: the marsh badge is won through the talk path', st.badges.kanto.includes('marshbadge'));
  }

  // ---- E. Sela: the Amber challenge flow is not bypassed ----
  {
    const ow = gotoMap('mikan-gym', 5, 5);
    const sela = talkToName(ow, 'SELA');
    ok('E: SELA is in her gym', !!sela);
    ok('E: her talk opens the target challenge, not an instant battle', !inBattle() && ui.menuOpen && /target challenge/.test(ui.menu.title || ''));
    ok('E: accepting the range starts the shots', chooseMenuValue('yes'));
    let guard = 0;
    while (!inBattle() && guard < 30) {
      guard++;
      if (ui.menuOpen) { const idx = ui.menu.items.findIndex((it) => !it.disabled); ui.debugChoose(idx >= 0 ? idx : 0); tick(3); }
      drain(60);
    }
    ok('E: completing the range starts her leader battle', inBattle());
    driveBattle();
    ok('E: the coral-eye badge is won through her flow', (st.badges.orange || []).includes('coraleyebadge'));
  }

  console.log('TALK-TRAINER-TOTAL ' + pass + '/' + (pass + fail));
})();
`;
const logs = [];
const orig = console.log;
console.log = (...a) => { logs.push(a.join(' ')); orig(...a); };
try { eval(gameJs + driver); } finally { console.log = orig; }
const total = logs.find((l) => l.startsWith('TALK-TRAINER-TOTAL'));
const fails = logs.filter((l) => l.startsWith('FAIL'));
console.log('\ntalk-trainer-checks: ' + (total || 'CRASHED') + (fails.length ? ' — failures: ' + fails.join('; ') : ''));
process.exit(fails.length || !total ? 1 : 0);
