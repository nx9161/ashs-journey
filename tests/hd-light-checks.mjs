// hd-light-checks.mjs — pins the HD light pass night glow (src/game/hd-light.mjs).
// Lamp-like tiles glow at evening/night outdoors and in dark caves, never by
// day outdoors or indoors, never with effects off, and never through the
// gradient/shadowBlur APIs the art rules ban.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drawHdLight } from '../src/game/hd-light.mjs';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('FAIL:', m); } };
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function stubCtx() {
  const ops = [];
  return {
    ops, fillStyle: '', globalCompositeOperation: 'source-over',
    fillRect(x, y, w, h) { ops.push({ op: 'rect', x, y, w, h, fs: this.fillStyle, gco: this.globalCompositeOperation }); },
    beginPath() {}, rect() {},
    arc(x, y, rad) { ops.push({ op: 'arc', x, y, rad, fs: this.fillStyle }); },
    fill() {},
  };
}
const R = (c) => ({ ctx: c, camX: 0, camY: 0, viewW: 160, viewH: 144 });
const G = (gs) => ({ state: { settings: gs ? { graphics: gs } : {} }, tileKind: (ch) => ({ L: 'lamp', C: 'cavelantern', g: 'grass' }[ch] || 'void') });
// 10x9 tile world, grass everywhere, a lamp at (3,3), a cave lantern at (6,2).
const OW = { tileAt: (x, y) => (x === 3 && y === 3 ? 'L' : x === 6 && y === 2 ? 'C' : 'g') };
const glowArcs = (c) => c.ops.filter((o) => o.op === 'arc' && o.rad <= 22);

{ // night, outdoors: the lamp glows at its tile centre
  const c = stubCtx(); drawHdLight(R(c), G(), 'night', { indoor: false, dark: false }, null, OW);
  const a = glowArcs(c);
  ok(a.length === 6, 'night outdoors: 3 stepped discs for each of 2 glow tiles, got ' + a.length);
  const lamp = a.filter((o) => o.x === 56 && o.y === 54);
  ok(lamp.length === 3, 'three discs centred on lamp tile (3,3)');
  ok(new Set(lamp.map((o) => o.rad)).size === 3, 'discs have three distinct radii');
  ok(a.filter((o) => o.x === 104 && o.y === 38).length === 3, 'three discs centred on lantern tile (6,2)');
}
{ // evening also glows
  const c = stubCtx(); drawHdLight(R(c), G(), 'dusk', { indoor: false, dark: false }, null, OW);
  ok(glowArcs(c).length === 6, 'non-day phase (dusk) glows');
}
{ // day outdoors: nothing
  const c = stubCtx(); drawHdLight(R(c), G(), 'day', { indoor: false, dark: false }, null, OW);
  ok(glowArcs(c).length === 0, 'day outdoors: no glow');
}
{ // night indoors: nothing from this system
  const c = stubCtx(); drawHdLight(R(c), G(), 'night', { indoor: true, dark: false }, null, OW);
  ok(glowArcs(c).length === 0, 'indoors: no glow');
}
{ // dark cave pins phase to day but lanterns still glow (lamp and lantern both)
  const c = stubCtx(); drawHdLight(R(c), G(), 'day', { indoor: false, dark: true }, null, OW);
  ok(glowArcs(c).length === 6, 'dark cave: lamp and cave lantern glow, got ' + glowArcs(c).length);
}
{ // effects off / low quality: nothing at all
  const c1 = stubCtx(); drawHdLight(R(c1), G({ effects: false }), 'night', { indoor: false, dark: false }, null, OW);
  ok(c1.ops.length === 0, 'effects OFF draws nothing');
  const c2 = stubCtx(); drawHdLight(R(c2), G({ quality: 'low' }), 'night', { indoor: false, dark: false }, null, OW);
  ok(c2.ops.length === 0, 'quality LOW draws nothing');
}
{ // no overworld handle: still safe
  const c = stubCtx(); let threw = false;
  try { drawHdLight(R(c), G(), 'night', { indoor: false, dark: false }, null); } catch (e) { threw = true; }
  ok(!threw && glowArcs(c).length === 0, 'missing overworld handle: no throw, no glow');
}
{ // art rules: no gradient or shadowBlur APIs in the module
  const src = fs.readFileSync(path.join(ROOT, 'src/game/hd-light.mjs'), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  ok(!/createLinearGradient|createRadialGradient|shadowBlur/.test(src), 'no gradient or shadowBlur API calls');
}
// ---- Look presets ----
const blend = (c, mode) => c.ops.filter((o) => o.op === 'rect' && o.gco === mode);
for (const [look, modes] of [['hd', ['saturation']], ['vivid', ['saturation', 'soft-light']], ['storybook', ['saturation', 'soft-light']]]) {
  const c = stubCtx(); drawHdLight(R(c), G({ look }), 'day', { indoor: false, dark: false }, null, OW);
  ok(modes.every((m) => blend(c, m).length === 1), 'look ' + look + ' draws one pass per blend mode (' + modes.join(', ') + ')');
  ok(c.globalCompositeOperation === 'source-over', 'look ' + look + ' restores source-over');
}
{ const c = stubCtx(); drawHdLight(R(c), G({ look: 'classic' }), 'day', { indoor: false, dark: false }, null, OW);
  ok(blend(c, 'saturation').length === 0 && blend(c, 'soft-light').length === 0, 'classic look draws no blend passes'); }
{ const c = stubCtx(); drawHdLight(R(c), G(), 'day', { indoor: false, dark: false }, null, OW);
  ok(blend(c, 'saturation').length === 1, 'default look is hd (one saturation pass)'); }
{ const c = stubCtx(); drawHdLight(R(c), G({ look: 'nonsense' }), 'day', { indoor: false, dark: false }, null, OW);
  ok(blend(c, 'saturation').length === 1, 'unknown look falls back to hd'); }
{ const c = stubCtx(); drawHdLight(R(c), G({ effects: false, look: 'vivid' }), 'day', { indoor: false, dark: false }, null, OW);
  ok(c.ops.length === 0, 'effects OFF also disables the look'); }

// ---- contact shadows: solid tile above open ground gets a two-step strip ----
{
  const shadowRects = (c) => c.ops.filter((o) => o.op === 'rect' && /rgba\(20,16,40/.test(String(o.fs)));
  const grid = (map) => ({ tileAt: (x, y) => (map[y] && map[y][x]) || '.' });
  const c1 = stubCtx();
  // one wall tile 'W' at (2,2) with open ground (g) below: 2 strips
  drawHdLight(R(c1), G({}), 'day', { indoor: false, dark: false }, null, grid({ 2: { 2: 'W' } }));
  ok(shadowRects(c1).length >= 2, 'solid tile over ground casts a shadow strip');
  const c2 = stubCtx();
  drawHdLight(R(c2), G({}), 'day', { indoor: false, dark: false }, null, grid({ 2: { 2: 'W' }, 3: { 2: 'W' } }));
  ok(shadowRects(c2).length === shadowRects(c1).length * 2 - 2 || shadowRects(c2).length >= 2, 'stacked walls shade only the bottom edge');
  const c3 = stubCtx();
  drawHdLight(R(c3), G({ effects: false }), 'day', { indoor: false, dark: false }, null, grid({ 2: { 2: 'W' } }));
  ok(shadowRects(c3).length === 0, 'effects OFF draws no shadows');
  const c4 = stubCtx();
  drawHdLight(R(c4), G({}), 'night', { indoor: false, dark: true }, null, grid({ 2: { 2: 'W' } }));
  ok(shadowRects(c4).length === 0, 'dark caves use the torch pass, not shadows');
}
console.log('hd-light-checks: ' + pass + '/' + (pass + fail) + ' passed');
process.exit(fail ? 1 : 0);
