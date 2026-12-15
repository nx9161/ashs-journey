// hd-light.mjs — HD-2D light pass (presentation only).
// One engine system every map inherits through its own flags (indoor, dark)
// and the world phase; no map is edited. Drawn after the phase tint and
// before the weather layer, so HUD and text are never graded.
//   * warm grade: outdoors by day a faint sun warmth, indoors a lamp-lit warmth
//   * edge vignette and a sky-lit top / shaded foreground, as stepped pixel
//     bands (the art rules ban gradient APIs)
//   * cave torch: maps flagged `dark` fall into stepped shade rings with a
//     light radius around the player
// Settings (state.settings.graphics, all optional, old saves need no
// migration): quality 'auto' | 'high' | 'low', effects true | false.
// Low quality and effects OFF draw nothing. Nothing here animates, so
// Reduced Motion and photosensitivity are respected by construction.

import { WALKABLE } from '../data/maps.mjs';
export function hdQuality(g) {
  const gs = (g.state && g.state.settings && g.state.settings.graphics) || {};
  const q = gs.quality || 'auto';
  if (q === 'high' || q === 'low') return q;
  try {
    const mem = (typeof navigator !== 'undefined' && navigator.deviceMemory) || 4;
    const cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 4;
    if (mem <= 2 || cores <= 2) return 'low';
  } catch (e) { /* headless */ }
  return 'high';
}

export function hdEffectsOn(g) {
  const gs = (g.state && g.state.settings && g.state.settings.graphics) || {};
  return gs.effects !== false && hdQuality(g) === 'high';
}

// Stepped pixel bands, not smooth gradients: the art rules ban gradient and
// glow API calls (verify-slice slop blacklist), and bands keep the pixel look.
function hdVignetteBands(c, r) {
  const x = r.camX, y = r.camY, w = r.viewW, h = r.viewH;
  const bw = Math.round(Math.min(w, h) * 0.035);
  c.fillStyle = 'rgba(8,6,20,0.07)';
  for (let i = 1; i <= 6; i++) {
    const t = i * bw;
    c.fillRect(x, y, w, t);               // top
    c.fillRect(x, y + h - t, w, t);       // bottom
    c.fillRect(x, y + t, t, h - 2 * t);   // left
    c.fillRect(x + w - t, y + t, t, h - 2 * t); // right
  }
  // Depth feel: sky-lit top, cooler shaded foreground, in two bands each.
  c.fillStyle = 'rgba(255,238,190,0.04)';
  c.fillRect(x, y, w, Math.round(h * 0.12)); c.fillRect(x, y, w, Math.round(h * 0.26));
  c.fillStyle = 'rgba(24,28,70,0.05)';
  c.fillRect(x, y + h - Math.round(h * 0.12), w, Math.round(h * 0.12));
  c.fillRect(x, y + h - Math.round(h * 0.26), w, Math.round(h * 0.26));
}

// Look presets: a global colour treatment over the finished world layer
// (HUD and text draw after it and stay untouched). Each pass is one flat
// full-view fill with a canvas blend mode, no gradient APIs, no per-tile cost.
//   classic    : the original palette, nothing drawn
//   hd         : saturation lift, the default
//   vivid      : stronger saturation, cooler shadows
//   storybook  : gentle saturation, warm soft-light wash
export const LOOKS = {
  classic: [],
  hd: [['saturation', 'rgba(255,0,0,0.16)']],
  vivid: [['saturation', 'rgba(255,0,0,0.30)'], ['soft-light', 'rgba(70,90,200,0.14)']],
  storybook: [['saturation', 'rgba(255,0,0,0.08)'], ['soft-light', 'rgba(255,190,120,0.26)']],
};
export const LOOK_ORDER = ['hd', 'vivid', 'storybook', 'classic'];
export function hdLook(g) {
  const gs = (g.state && g.state.settings && g.state.settings.graphics) || {};
  return LOOKS[gs.look] ? gs.look : 'hd';
}
function drawLook(c, g, x0, y0, w, h) {
  const passes = LOOKS[hdLook(g)];
  if (!passes.length) return;
  const prev = c.globalCompositeOperation;
  for (const [mode, col] of passes) {
    c.globalCompositeOperation = mode;
    c.fillStyle = col;
    c.fillRect(x0, y0, w, h);
  }
  c.globalCompositeOperation = prev || 'source-over';
}

// Night glow: stepped warm discs on lamp-like tiles. Evening and night
// outdoors, and always in dark caves (worldPhase pins caves to 'day').
const GLOW_KINDS = { lamp: 1, lanternpost: 1, cavelantern: 1 };
function drawLampGlow(c, g, ow, phase, dark, indoor, x0, y0, w, h, T) {
  if (!ow || typeof ow.tileAt !== 'function' || !g || typeof g.tileKind !== 'function') return;
  if (!(dark || (!indoor && phase !== 'day'))) return;
  const tx0 = Math.floor(x0 / T), ty0 = Math.floor(y0 / T);
  const tx1 = Math.ceil((x0 + w) / T), ty1 = Math.ceil((y0 + h) / T);
  for (let ty = ty0; ty < ty1; ty++) {
    for (let tx = tx0; tx < tx1; tx++) {
      const ch = ow.tileAt(tx, ty);
      if (!ch || !GLOW_KINDS[g.tileKind(ch)]) continue;
      const cx = tx * T + T / 2, cy = ty * T + T / 2 - 2;
      c.fillStyle = 'rgba(255,196,96,0.09)';
      for (let i = 0; i < 3; i++) {
        c.beginPath(); c.arc(cx, cy, 8 + i * 7, 0, Math.PI * 2); c.fill();
      }
      c.fillStyle = 'rgba(255,230,160,0.3)';
      c.fillRect(cx - 1, cy - 2, 3, 3);
    }
  }
}

// Contact shadows: a two-step dark strip under every solid tile (building,
// tree, fence) that sits above open ground, so objects stand on the map
// instead of floating on it. Pure engine pass: all maps inherit it, no art
// edits. Light comes from the north-west, so the strip lies on the south side.
// Uses the static WALKABLE set, so NPCs and boulders never flicker it.
function drawContactShadows(c, ow, x0, y0, w, h, T) {
  if (!ow || typeof ow.tileAt !== 'function') return;
  const tx0 = Math.floor(x0 / T), ty0 = Math.floor(y0 / T);
  const tx1 = Math.ceil((x0 + w) / T), ty1 = Math.ceil((y0 + h) / T);
  for (let ty = ty0; ty < ty1; ty++) {
    for (let tx = tx0; tx < tx1; tx++) {
      const here = ow.tileAt(tx, ty);
      if (!here || WALKABLE.has(here)) continue;
      const below = ow.tileAt(tx, ty + 1);
      if (!below || !WALKABLE.has(below)) continue;
      const px = tx * T, py = (ty + 1) * T;
      c.fillStyle = 'rgba(20,16,40,0.22)'; c.fillRect(px + 1, py, T, 2);
      c.fillStyle = 'rgba(20,16,40,0.12)'; c.fillRect(px + 2, py + 2, T - 1, 2);
    }
  }
}

export function drawHdLight(r, g, phase, map, player, ow) {
  if (!hdEffectsOn(g)) return;
  const c = r.ctx;
  if (!c || !map || !c.fillRect || !c.arc || !c.beginPath) return; // limited (headless) context
  const T = 16;
  const x0 = r.camX - T, y0 = r.camY - T;
  const w = r.viewW + 2 * T, h = r.viewH + 2 * T;
  const indoor = !!map.indoor, dark = !!map.dark;
  if (dark) {
    // Cave torch: four stepped rings of shade, light on the player.
    if (player) {
      const cx = player.px + T / 2, cy = player.py + T / 2;
      c.fillStyle = 'rgba(6,6,16,0.14)';
      for (let i = 0; i < 4; i++) {
        c.beginPath();
        c.rect(x0, y0, w, h);
        c.arc(cx, cy, 44 + i * 26, 0, Math.PI * 2, true);
        c.fill('evenodd');
      }
    }
  } else if (indoor) {
    c.fillStyle = 'rgba(255,200,130,0.07)'; c.fillRect(x0, y0, w, h);
  } else if (phase === 'day') {
    c.fillStyle = 'rgba(255,226,170,0.075)'; c.fillRect(x0, y0, w, h);
  }
  drawLook(c, g, x0, y0, w, h);
  if (!dark) drawContactShadows(c, ow, x0, y0, w, h, T);
  drawLampGlow(c, g, ow, phase, dark, indoor, x0, y0, w, h, T);
  hdVignetteBands(c, r);
}
