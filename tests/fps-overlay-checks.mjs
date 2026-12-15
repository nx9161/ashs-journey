// fps-overlay-checks.mjs: the #fps readout is inert by default, summarises
// frame deltas correctly, and makes no network or storage writes.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fpsSummary, fpsWanted, attachFpsOverlay } from '../src/game/fps-overlay.mjs';

let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('FAIL:', m); } };
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

function fakeEnv(hash, stored) {
  let cb = null; const appended = [];
  const el = { style: {}, setAttribute() {}, textContent: '' };
  const doc = { createElement: () => el, body: { appendChild: (e) => appended.push(e) } };
  const win = {
    location: { hash }, localStorage: { getItem: (k) => (k === 'kian.fps' ? stored : null), setItem() { throw new Error('write'); } },
    requestAnimationFrame: (f) => { cb = f; },
  };
  return { win, doc, el, appended, step: (t) => { const f = cb; cb = null; if (f) f(t); }, pending: () => cb !== null };
}

ok(fpsSummary([]).fps === 0, 'empty deltas give 0 fps');
const s = fpsSummary([16, 16, 20, 16]);
ok(Math.abs(s.avg - 17) < 1e-9 && s.worst === 20 && Math.abs(s.fps - 1000 / 17) < 1e-9, 'summary avg 17, worst 20, fps 58.8');
ok(fpsWanted({ location: { hash: '#fps' } }) === true, '#fps hash enables it');
ok(fpsWanted({ location: { hash: '#FPS' } }) === true, 'hash match is case-insensitive');
ok(fpsWanted({ location: { hash: '' }, localStorage: { getItem: () => '1' } }) === true, 'kian.fps=1 enables it');
ok(fpsWanted({ location: { hash: '#other' }, localStorage: { getItem: () => null } }) === false, 'inert by default');
ok(fpsWanted({ location: { hash: '' }, localStorage: { getItem: () => { throw new Error('blocked'); } } }) === false, 'blocked storage does not throw');

{ const e = fakeEnv('', null);
  ok(attachFpsOverlay(e.win, e.doc) === null && e.appended.length === 0 && !e.pending(), 'no hash: no element, no frame loop'); }
ok(attachFpsOverlay(null, null) === null, 'headless (no window) returns null');
{ const e = fakeEnv('#fps', null);
  const el = attachFpsOverlay(e.win, e.doc);
  ok(el === e.el && e.appended.length === 1, 'with #fps: one element appended');
  for (let i = 0; i < 20; i++) e.step(1000 + i * 16.7 * 1);
  ok(/fps/.test(el.textContent) && /ms avg/.test(el.textContent) && /ms worst/.test(el.textContent), 'readout text has fps, avg and worst');
  const fps = parseFloat(el.textContent);
  ok(fps > 55 && fps < 65, 'about 60 fps from 16.7 ms frames, got ' + fps);
  ok(e.pending(), 'loop keeps scheduling frames');
  ok(parseInt(/font:[^;]*?(\d+)px/.exec(el.style.cssText)[1], 10) >= 14, 'text size at or above the 14 px floor'); }
{ const src = fs.readFileSync(path.join(ROOT, 'src/game/fps-overlay.mjs'), 'utf8').split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  ok(!/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|setItem\(/.test(src), 'no network calls and no storage writes in the module'); }
console.log('fps-overlay-checks: ' + pass + '/' + (pass + fail) + ' passed');
process.exit(fail ? 1 : 0);
