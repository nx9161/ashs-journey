// fps-overlay.mjs: frame-time readout for measuring real devices.
// Inert unless the page URL hash contains "fps" (add #fps to the address) or
// localStorage kian.fps is "1". No network, no storage writes, no tracking.
// Measures requestAnimationFrame deltas independently of the game loop, so it
// shows what the display actually delivered: average ms, worst ms, fps.

export function fpsSummary(deltas) {
  if (!deltas.length) return { avg: 0, worst: 0, fps: 0 };
  let sum = 0, worst = 0;
  for (const d of deltas) { sum += d; if (d > worst) worst = d; }
  const avg = sum / deltas.length;
  return { avg, worst, fps: avg > 0 ? 1000 / avg : 0 };
}

export function fpsWanted(win) {
  try {
    if (win.location && /fps/i.test(win.location.hash || '')) return true;
    if (win.localStorage && win.localStorage.getItem('kian.fps') === '1') return true;
  } catch (e) { /* storage blocked */ }
  return false;
}

export function attachFpsOverlay(win, doc) {
  if (!win || !doc || typeof win.requestAnimationFrame !== 'function' || !fpsWanted(win)) return null;
  const el = doc.createElement('div');
  el.id = 'fps-overlay';
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = 'position:fixed;right:6px;bottom:6px;z-index:150;font:bold 14px monospace;color:#bfffcf;background:rgba(8,12,20,0.82);border:1px solid #3a4a5a;border-radius:3px;padding:4px 7px;pointer-events:none;white-space:pre';
  el.textContent = 'fps ...';
  doc.body.appendChild(el);
  const deltas = [];
  let last = 0, shownAt = 0;
  function frame(t) {
    if (last) { deltas.push(t - last); if (deltas.length > 120) deltas.shift(); }
    last = t;
    if (t - shownAt >= 500 && deltas.length >= 10) {
      shownAt = t;
      const s = fpsSummary(deltas);
      el.textContent = s.fps.toFixed(0) + ' fps\n' + s.avg.toFixed(1) + ' ms avg\n' + s.worst.toFixed(1) + ' ms worst';
    }
    win.requestAnimationFrame(frame);
  }
  win.requestAnimationFrame(frame);
  return el;
}
