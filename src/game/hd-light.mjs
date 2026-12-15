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

// Footstep dust: a few small particles kicked up behind the player each time
// a tile step completes, with real velocity and gravity so they arc and fall.
// State lives in a WeakMap keyed by the overworld (no globals, nothing leaks
// across scenes); a hard cap of DUST_MAX particles; skipped on Low quality,
// with effects OFF, and under Reduced Motion.
const DUST_MAX = 14;
const dustState = new WeakMap();
export function stepDustTick(st, tx, ty, px, py, dir, now, rnd) {
  // Advance and (maybe) spawn. Pure over its inputs so it is unit-testable.
  if (st.tx !== undefined && (tx !== st.tx || ty !== st.ty) && st.parts.length + 3 <= DUST_MAX) {
    const bx = dir === 'left' ? 1 : dir === 'right' ? -1 : 0;
    const by = dir === 'up' ? 1 : dir === 'down' ? -1 : 0;
    for (let i = 0; i < 3; i++) {
      st.parts.push({
        x: px + 8 + (rnd() - 0.5) * 6, y: py + 14,
        vx: bx * (14 + rnd() * 14) + (rnd() - 0.5) * 14,
        vy: -(18 + rnd() * 16) + by * 6,
        t: 0, life: 0.34 + rnd() * 0.14,
      });
    }
  }
  st.tx = tx; st.ty = ty;
  const dt = st.last ? Math.min(0.05, Math.max(0, (now - st.last) / 1000)) : 0;
  st.last = now;
  for (const q of st.parts) { q.t += dt; q.vy += 120 * dt; q.x += q.vx * dt; q.y += q.vy * dt; }
  st.parts = st.parts.filter((q) => q.t < q.life);
}
function drawStepDust(c, g, ow, player, now) {
  if (!ow || !player || !g || !g.state || !g.state.settings) return;
  if (g.state.settings.reducedMotion || hdQuality(g) === 'low') return;
  let st = dustState.get(ow);
  if (!st) { st = { parts: [] }; dustState.set(ow, st); }
  const tx = Math.round(player.px / 16), ty = Math.round(player.py / 16);
  // Only a settled tile (player aligned to the grid) counts as a step.
  const aligned = Math.abs(player.px - tx * 16) < 0.5 && Math.abs(player.py - ty * 16) < 0.5;
  stepDustTick(st, aligned ? tx : st.tx, aligned ? ty : st.ty, player.px, player.py, player.dir || 'down', now, Math.random);
  for (const q of st.parts) {
    const k = 1 - q.t / q.life;
    c.fillStyle = 'rgba(214,190,150,' + (0.55 * k).toFixed(2) + ')';
    c.fillRect(Math.round(q.x), Math.round(q.y), k > 0.5 ? 2 : 1, k > 0.5 ? 2 : 1);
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
  drawLampGlow(c, g, ow, phase, dark, indoor, x0, y0, w, h, T);
  hdVignetteBands(c, r);
}
