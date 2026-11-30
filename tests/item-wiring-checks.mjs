// item-wiring-checks.mjs — skills-audit fix wave 6 (U3) proofs.
// Part A: pure data (the placements themselves, pinned so a future
// data edit cannot silently unwire a source — the census gate in
// scripts/audit-item-sources.mjs proves SOME source exists; these
// pin the INTENDED ones). Part B: the built guest bundle in a
// headless Game — the wired flows fired through the real paths:
// mart purchases at real prices, npc.give gifts through sysNpc,
// the Bike Voucher exchange, the slots Coin Case mint, and the
// two story give steps through runEvent.
// Run: node tests/item-wiring-checks.mjs   (exit 1 on any failure)

import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('pass  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (extra ? ' — ' + extra : '')); }
}

// ================= Part A: pure data =================
const { ITEMS } = await import(join(ROOT, 'src/data/items.mjs'));
const MAPS = {};
for (const f of ['maps', 'maps2', 'maps3', 'maps4', 'maps5', 'maps6', 'maps7', 'maps8', 'maps9']) {
  const m = await import(join(ROOT, 'src/data/' + f + '.mjs'));
  Object.assign(MAPS, m[Object.keys(m).find((k) => k.startsWith('MAPS'))]);
}
const { QUESTS } = await import(join(ROOT, 'src/data/quests.mjs'));
const { EVENTS } = await import(join(ROOT, 'src/data/story-kanto.mjs'));
const { SINNOH_EVENTS } = await import(join(ROOT, 'src/data/story-sinnoh.mjs'));

const martOf = (mapId) => (MAPS[mapId].npcs || []).find((n) => n.mart);
const npcOf = (mapId, name) => (MAPS[mapId].npcs || []).find((n) => n.name === name);

// -- A1: the 44 TMs sit in their intended marts --
{
  const TM_SETS = {
    cinnabar: ['tm01', 'tm02', 'tm03', 'tm05'],
    indigo: ['tm06', 'tm08', 'tm09', 'tm10'],
    pummelo: ['tm12', 'tm13', 'tm14', 'tm15'],
    shamouti: ['tm16', 'tm17', 'tm18', 'tm19'],
    blackthorn: ['tm20', 'tm21', 'tm22', 'tm23'],
    silvertown: ['tm24', 'tm25', 'tm26', 'tm27'],
    evergrande: ['tm28', 'tm31', 'tm32', 'tm33'],
    lilycove: ['tm34', 'tm35', 'tm36', 'tm37'],
    sunnyshore: ['tm39', 'tm40', 'tm41', 'tm42'],
    snowpoint: ['tm43', 'tm44', 'tm45', 'tm46'],
    'fight-area': ['tm47', 'tm48', 'tm49', 'tm50'],
  };
  let allOk = true; const bad = [];
  for (const [mapId, tms] of Object.entries(TM_SETS)) {
    const stock = (martOf(mapId) || { mart: { stock: [] } }).mart.stock;
    for (const tm of tms) if (!stock.includes(tm)) { allOk = false; bad.push(mapId + ':' + tm); }
  }
  ok('A01 all 44 wired TMs sit in their intended mart stocks', allOk, bad.join(' '));
  ok('A02 every TM row carries a real price in the authored band (1000-5500, none free)',
    Object.keys(ITEMS).filter((id) => /^tm\d+$/.test(id)).every((id) => ITEMS[id].price >= 1000 && ITEMS[id].price <= 5500));
}

// -- A2: Sun Stone on the stone shelf, priced at sibling parity --
{
  const stock = martOf('cinnabar').mart.stock;
  ok('A03 Caldera stocks the four priced sibling stones + sunstone (moonstone is a pickup, census-pinned)',
    ['firestone', 'waterstone', 'thunderstone', 'leafstone', 'sunstone'].every((s) => stock.includes(s)),
    stock.join(','));
  ok('A04 sunstone price is sibling parity (2100, was 0)',
    ITEMS.sunstone.price === 2100 && ITEMS.sunstone.price === ITEMS.firestone.price);
}

// -- A3/A4: status heals + PP line --
{
  let antidoteMarts = 0, covered = 0;
  for (const m of Object.values(MAPS)) for (const n of m.npcs || []) {
    if (n.mart && n.mart.stock.includes('antidote')) { antidoteMarts++; if (n.mart.stock.includes('burnheal') && n.mart.stock.includes('iceheal')) covered++; }
  }
  ok('A05 every antidote-tier mart (29) also stocks burnheal + iceheal', antidoteMarts === 29 && covered === 29, covered + '/' + antidoteMarts);
  ok('A06 ether line stocks the 5 top-tier marts',
    ['cinnabar', 'indigo', 'pummelo', 'shamouti', 'evergrande'].every((id) => ['ether', 'maxether', 'elixir'].every((it) => martOf(id).mart.stock.includes(it))));
}

// -- A5: the four npc.give hosts --
{
  ok('A07 rod + itemfinder gifts sit on their hosts',
    npcOf('cherrygrove', 'OLD MARIN').give.items.oldrod === 1
    && npcOf('lake-of-rage', 'OLD FISHERMAN GARR').give.items.goodrod === 1
    && npcOf('sootopolis', 'FISHER ONEN').give.items.superrod === 1
    && npcOf('elm-lab', 'AIDE LIN').give.items.itemfinder === 1);
}

// -- A6: treasures beside the nuggets --
{
  const hid = (mapId, item) => (MAPS[mapId].hidden || []).find((h) => h.item === item);
  ok('A08 stardust/starpiece hidden beside their nuggets',
    hid('cerulean', 'stardust') && hid('cerulean', 'stardust').x === 9 && hid('cerulean', 'stardust').y === 2
    && hid('celadon', 'stardust') && hid('celadon', 'stardust').x === 8 && hid('celadon', 'stardust').y === 2
    && hid('seafoam', 'starpiece') && hid('seafoam', 'starpiece').x === 2 && hid('seafoam', 'starpiece').y === 10);
}

// -- A7: the slots host --
{
  ok('A09 HOSTESS (Canopy) carries the slots host flag', npcOf('celadon', 'HOSTESS').slots === true);
}

// -- A8: story give steps, ordered after their fiction beats --
{
  const bill = EVENTS.ev_bill;
  const sayIdx = bill.findIndex((s) => (s.say || []).some((l) => l.includes('spare ticket for the St. Anne')));
  const giveIdx = bill.findIndex((s) => s.give && s.give.items && s.give.items.ssticket === 1);
  ok('A10 ev_bill hands over the S.S. Ticket right after Odo promises it', sayIdx >= 0 && giveIdx === sayIdx + 1);
  const gr = SINNOH_EVENTS.ev_sinnoh_gracidea;
  const panelIdx = gr.findIndex((s) => s.panel === 'gracidea-grathog');
  const gGiveIdx = gr.findIndex((s) => s.give && s.give.items && s.give.items.gracidea === 1);
  ok('A11 ev_sinnoh_gracidea grants the Gracidea at the bloom', panelIdx >= 0 && gGiveIdx === panelIdx + 1);
}

// -- A9: the voucher rides the Tidehaven tale --
{
  const t = QUESTS.tale_cerulean;
  ok('A12 tale_cerulean pays the Bike Voucher and says so in its rewardText',
    t.reward.items.bikevoucher === 1 && t.reward.items.tm11 === 1 && t.rewardText.includes('Bike Voucher'));
}

// ================= Part B: headless bundle =================
const { buildGameJs } = await import(join(ROOT, 'scripts/build.mjs'));
const gameJs = buildGameJs();
const memStore = {};
globalThis.localStorage = {
  getItem: (k) => (k in memStore ? memStore[k] : null),
  setItem: (k, v) => { memStore[k] = String(v); },
  removeItem: (k) => { delete memStore[k]; },
};
globalThis.__SEED__ = 20261129;
globalThis.__QFRESET__ = () => { for (const k of Object.keys(memStore)) delete memStore[k]; };

const driver = `
;(function () {
  var Q = { results: [], failures: 0 };
  function ok(name, cond, extra) {
    Q.results.push({ name: name, pass: !!cond });
    if (!cond) { Q.failures++; console.error('IW-FAIL ' + name + (extra ? ' — ' + extra : '')); }
    else console.log('iw-pass ' + name);
  }
  function mkGame(seed) {
    globalThis.__QFRESET__();
    globalThis.__SEED__ = seed;
    var g = new Game(null);
    g.ui.init(); g.input.bindKeyboard(); g.buildSprites(); g.applyLayout();
    return g;
  }
  function tk(g, n) { g.loop.stepTicks(n || 2); }
  function pA(g) { g.input.inject('a'); tk(g, 2); g.input.release('a'); }
  function drain(g) { var n = 0; while (g.ui.dialogueOpen && n < 400) { pA(g); n++; } }
  function boot(g) {
    g.scenes.push(new BootScene());
    g.loop.stepMs(3100); tk(g, 2);
    pA(g); pA(g); pA(g);
    drain(g); g.ui.debugChoose(0); tk(g, 3); drain(g);
    return g.scenes.top;
  }
  function pick(g, value) {
    var i = g.ui.menu.items.findIndex(function (it) { return it.value === value; });
    if (i < 0) return false;
    g.ui.debugChoose(i); tk(g, 3);
    return true;
  }
  function menuItem(g, value) { return g.ui.menu.items.find(function (it) { return it.value === value; }); }
  function talkTo(g, ow, mapId, name) {
    ow.loadMap(mapId);
    var npc = MAPS[mapId].npcs.find(function (n) { return n.name === name; });
    ow.sysNpc(npc); drain(g);
  }
  // npc.give fires in tryInteract's post-dialogue callback, NOT in
  // sysNpc — so gifts are driven through the real interact path,
  // standing below the SCENE copy of the NPC (tale patches applied),
  // the talk-trainer-checks idiom.
  function interactTo(g, ow, mapId, name) {
    ow.loadMap(mapId);
    var npc = ow.map.npcs.find(function (n) { return n.name === name; });
    ow.player.tx = npc.x; ow.player.ty = npc.y + 1;
    ow.player.px = npc.x * 16; ow.player.py = (npc.y + 1) * 16;
    ow.player.dir = 'up';
    ow.tryInteract(); drain(g);
  }

  // ---- B1: Caldera mart sells the wired shelf at real prices ----
  var g1 = mkGame(201); var ow1 = boot(g1);
  g1.state.player.money = 100000;
  talkTo(g1, ow1, 'cinnabar', 'MART CLERK');
  ok('B01 Caldera mart top menu opens', g1.ui.menuOpen && g1.ui.menu.title.indexOf('Mart') === 0, g1.ui.menu && g1.ui.menu.title);
  pick(g1, 'buy');
  ok('B02 buy list carries tm01, sunstone and ether rows',
    !!menuItem(g1, 'tm01') && !!menuItem(g1, 'sunstone') && !!menuItem(g1, 'ether'),
    g1.ui.menu.items.map(function (i) { return i.value; }).join(','));
  var m0 = g1.state.player.money;
  pick(g1, 'tm01'); pick(g1, 'go');
  ok('B03 TM01 bought for $3000 through the real stepper', g1.state.bag.tm01 === 1 && g1.state.player.money === m0 - 3000,
    'bag=' + g1.state.bag.tm01 + ' money=' + g1.state.player.money);
  pick(g1, 'buy'); pick(g1, 'sunstone'); pick(g1, 'go');
  ok('B04 Sun Stone bought for $2100 (not free, not gated)', g1.state.bag.sunstone === 1 && g1.state.player.money === m0 - 5100,
    'bag=' + g1.state.bag.sunstone + ' money=' + g1.state.player.money);
  pick(g1, 'buy'); pick(g1, 'ether'); pick(g1, 'go');
  ok('B05 Ether bought for $1200', g1.state.bag.ether === 1 && g1.state.player.money === m0 - 6300);

  // ---- B2: a status-heal mart shows the new heals ----
  talkTo(g1, ow1, 'pewter', 'MART CLERK');
  pick(g1, 'buy');
  ok('B06 Flintridge buy list carries burnheal + iceheal', !!menuItem(g1, 'burnheal') && !!menuItem(g1, 'iceheal'));

  // ---- B3: the four npc.give gifts fire once through tryInteract ----
  var g2 = mkGame(202); var ow2 = boot(g2);
  interactTo(g2, ow2, 'cherrygrove', 'OLD MARIN');
  ok('B07 OLD MARIN hands over the Old Rod', g2.state.bag.oldrod === 1 && g2.state.story.flags.gift_oldrod === true);
  interactTo(g2, ow2, 'cherrygrove', 'OLD MARIN');
  ok('B08 the rod gift does not refire', g2.state.bag.oldrod === 1);
  interactTo(g2, ow2, 'lake-of-rage', 'OLD FISHERMAN GARR');
  ok('B09 GARR hands over the Good Rod', g2.state.bag.goodrod === 1);
  interactTo(g2, ow2, 'sootopolis', 'FISHER ONEN');
  ok('B10 ONEN hands over the Super Rod', g2.state.bag.superrod === 1);
  interactTo(g2, ow2, 'elm-lab', 'AIDE LIN');
  ok('B11 AIDE LIN hands over the Itemfinder', g2.state.bag.itemfinder === 1);

  // ---- B4: the Bike Voucher exchange ----
  var g3 = mkGame(203); var ow3 = boot(g3);
  talkTo(g3, ow3, 'goldenrod', 'BIKE HAND RYO');
  ok('B12 no voucher, no bicycle (Ryo just talks)', !g3.state.bag.bicycle);
  g3.state.bag.bikevoucher = 1;
  talkTo(g3, ow3, 'goldenrod', 'BIKE HAND RYO');
  ok('B13 voucher redeemed: bicycle granted, voucher consumed',
    g3.state.bag.bicycle === 1 && g3.state.bag.bikevoucher === 0,
    'bike=' + g3.state.bag.bicycle + ' voucher=' + g3.state.bag.bikevoucher);
  g3.state.bag.bikevoucher = 1;
  talkTo(g3, ow3, 'goldenrod', 'BIKE HAND RYO');
  ok('B14 a second voucher is NOT consumed once the bicycle is owned',
    g3.state.bag.bicycle === 1 && g3.state.bag.bikevoucher === 1);

  // ---- B5: slots host + Coin Case mint ----
  var g4 = mkGame(204); var ow4 = boot(g4);
  g4.state.player.money = 5000;
  talkTo(g4, ow4, 'celadon', 'HOSTESS');
  ok('B15 HOSTESS opens the slots menu', g4.ui.menuOpen && g4.ui.menu.title.indexOf('Slots') === 0, g4.ui.menu && g4.ui.menu.title);
  pick(g4, 'buy');
  ok('B16 first coin purchase mints 50 coins AND the Coin Case',
    g4.state.bag.coin === 50 && g4.state.bag.coincase === 1 && g4.state.player.money === 4000,
    'coin=' + g4.state.bag.coin + ' case=' + g4.state.bag.coincase + ' money=' + g4.state.player.money);
  pick(g4, 'buy');
  ok('B17 second purchase adds coins only (case stays singular)',
    g4.state.bag.coin === 100 && g4.state.bag.coincase === 1 && g4.state.player.money === 3000);

  // ---- B6/B7: the story give steps land the items ----
  var g5 = mkGame(205); var ow5 = boot(g5);
  ow5.runEvent('ev_bill'); drain(g5);
  ok('B18 ev_bill grants the S.S. Ticket', g5.state.bag.ssticket === 1 && g5.state.story.flags.bill_helped === true,
    'ticket=' + g5.state.bag.ssticket);
  ow5.runEvent('ev_sinnoh_gracidea'); drain(g5);
  ok('B19 ev_sinnoh_gracidea grants the Gracidea', g5.state.bag.gracidea === 1,
    'gracidea=' + g5.state.bag.gracidea);

  globalThis.__IWQ__ = Q;
})();
`;
(0, eval)('{ ' + gameJs + driver + '\n}');
const Q = globalThis.__IWQ__;
for (const r of Q.results) ok('B ' + r.name, r.pass);
ok('B00 driver completed with no internal failures', Q.failures === 0, Q.failures + ' failures');

console.log('\nITEM WIRING TOTAL: ' + pass + '/' + (pass + fail) + ' passed');
if (fail) process.exit(1);
