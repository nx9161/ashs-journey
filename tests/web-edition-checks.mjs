// web-edition-checks.mjs — guards the Lighthouse pass (2026-12-15).
// The GitHub Pages site serves the web edition (scripts/build.mjs
// --target=web): a light Play-gate page plus the guest game JS as its own
// file. These checks pin what made it fast and accessible, so a later
// change can't quietly put the 9.7 MB game back in front of the first
// paint, or turn pinch-zoom off again.
//
// Run: node tests/web-edition-checks.mjs   (exit 1 on any failure)

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGameJs } from '../scripts/build.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
function ok(name, cond, extra) {
  if (cond) { pass++; console.log('pass  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (extra ? ' — ' + extra : '')); }
}

execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build.mjs'), '--target=web'], { cwd: ROOT, stdio: 'pipe' });
const dir = path.join(ROOT, 'dist', 'web');
const files = fs.readdirSync(dir);
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
const jsName = files.find((f) => /^game-[0-9a-f]{12}\.js$/.test(f));
const cssName = files.find((f) => /^game-[0-9a-f]{12}\.css$/.test(f));

ok('web: index.html stays light (< 64 KB)', Buffer.byteLength(html) < 64 * 1024, Buffer.byteLength(html) + ' bytes');
ok('web: exactly index.html + one game .js + one game .css', files.length === 3 && !!jsName && !!cssName, files.join(', '));
ok('web: game file is byte-identical to the guest game JS', jsName && fs.readFileSync(path.join(dir, jsName), 'utf8') === buildGameJs({ edition: 'guest' }));
ok('web: page names the hashed game files it loads', jsName && cssName && html.includes(JSON.stringify(jsName)) && html.includes(JSON.stringify(cssName)));
ok('web: no game code inline (no <script src>, no ART data in the page)', !/<script[^>]*\ssrc=/.test(html) && !html.includes('const ART'));
ok('web: Play gate paints from the page itself', html.includes('id="kj-gate"') && html.includes('id="kj-play"') && html.includes('<h1 class="ps-title">'));
ok('web: game runs on activity or PLAY, never on load', /"pointerdown","pointermove","keydown","touchstart","wheel"/.test(html) && html.includes('W.__KIAN_PLAY=true') && html.includes('W.__KIAN_DEFERRED=true'));
ok('web: download starts only after the first paint', html.includes('requestAnimationFrame(function(){requestAnimationFrame(idle);})'));
ok('web: no stylesheet @font-face rules in the page (fonts via FontFace API)', !html.includes('@font-face') && html.includes('new FontFace("PtGalmuri"'));
const css = fs.readFileSync(path.join(dir, cssName), 'utf8');
ok('web: game stylesheet carries all four faces and the shell CSS', (css.match(/@font-face/g) || []).length === 4 && css.includes('#hudband') && css.includes('#ctlband'));

// Every shipped shell: pinch-zoom allowed (WCAG 1.4.4) and a data-URI icon.
for (const rel of ['dist/web/index.html', 'dist/standalone.html', 'personal/index.html']) {
  const p = path.join(ROOT, rel);
  if (!fs.existsSync(p)) { ok(rel + ': built', false, 'run scripts/build.mjs first'); continue; }
  const head = fs.readFileSync(p, 'utf8').slice(0, 200000);
  const vp = (head.match(/<meta name="viewport" content="([^"]*)"/) || [])[1] || '';
  ok(rel + ': viewport allows zoom (no user-scalable=no / maximum-scale)', vp && !/user-scalable\s*=\s*no/.test(vp) && !/maximum-scale/.test(vp), vp);
  ok(rel + ': favicon is an inline data URI (no /favicon.ico request)', /<link rel="icon" type="image\/png" href="data:image\/png;base64,/.test(head));
}

// Source pins: battle art is rasterized on first use, not at boot.
const mainSrc = fs.readFileSync(path.join(ROOT, 'src/game/main.mjs'), 'utf8');
ok('src/game/main.mjs: buildSprites installs lazy battle-art getters',
  /Object\.defineProperty\(cache, id, \{[\s\S]*?get\(\) \{ const art = speciesBattleArt\(/.test(mainSrc) &&
  !/this\.spriteCache\[id\] = speciesBattleArt\(/.test(mainSrc));
ok('src/game/main.mjs: deferred bootstrap for the web edition', mainSrc.includes('if (window.__KIAN_DEFERRED) bootstrap();'));

console.log('web-edition-checks: ' + pass + ' pass, ' + fail + ' fail');
process.exit(fail ? 1 : 0);
