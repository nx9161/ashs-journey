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

export function drawHdLight(r, g, phase, map, player) {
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
  hdVignetteBands(c, r);
}
