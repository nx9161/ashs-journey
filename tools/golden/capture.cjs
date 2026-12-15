// capture.cjs: deterministic golden screenshots for renderer parity checks.
// Usage: node tools/golden/capture.cjs <standalone.html> <outDir>
// Needs Playwright with Chromium (pre-installed in the dev sandbox; a dev tool
// only, never part of the game bundle). Every view uses a fake clock, so the
// same build always produces byte-identical PNGs.
// Method: seed a valid schema-v2 save at a chosen map and position, start the
// game with Continue: Manual Save, advance the fake clock a fixed amount, and
// screenshot the game canvas.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const html = path.resolve(process.argv[2]);
const out = path.resolve(process.argv[3]);
fs.mkdirSync(out, { recursive: true });
const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'seed-save.json'), 'utf8'));

const VIEWS = [
  { name: 'dawnwick-day', map: 'pallet', x: 10, y: 6, at: '2026-12-15T12:00:00' },
  { name: 'dawnwick-night', map: 'pallet', x: 10, y: 6, at: '2026-12-15T22:00:00' },
  { name: 'route1-day', map: 'route1', x: 7, y: 8, at: '2026-12-15T12:00:00' },
  { name: 'pewter-night', map: 'pewter', x: 9, y: 7, at: '2026-12-15T22:00:00' },
  { name: 'gym-interior', map: 'gym', x: 6, y: 4, at: '2026-12-15T12:00:00' },
  { name: 'cave-dark', map: 'moon1', x: 8, y: 6, at: '2026-12-15T12:00:00' },
];

(async () => {
  const b = await chromium.launch();
  const manifest = {};
  for (const v of VIEWS) {
    const save = JSON.parse(JSON.stringify(seed));
    save.story.position = { map: v.map, x: v.x, y: v.y, dir: 'down' };
    save.settings.reducedMotion = true; // freezes idle sprite animation so captures are reproducible
    const ctx = await b.newContext({ viewport: { width: 1000, height: 700 }, deviceScaleFactor: 1 });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    // Pin Math.random to a fixed-seed generator so idle animations are reproducible.
    await p.addInitScript(() => {
      let a = 0x9e3779b9;
      Math.random = () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    });
    await p.addInitScript((s) => { localStorage.setItem('pdr.save.guest', s); }, JSON.stringify(save));
    await p.clock.install({ time: new Date(v.at) });
    await p.goto('file://' + html);
    await p.waitForSelector('#ps-gate');
    const adv = (ms) => p.clock.runFor(ms);
    await adv(6000);
    await p.click('#ps-gate .ps-play'); await adv(3000);
    await p.keyboard.press('z'); await adv(2500);
    await p.keyboard.press('z'); await adv(2500);
    await p.keyboard.press('ArrowDown'); await adv(400);
    await p.keyboard.press('z'); await adv(1500);
    await p.click('.logintab:has-text("GUEST")'); await adv(500);
    await p.click('.login button:has-text("PLAY AS GUEST")'); await adv(4000);
    const buf = await p.locator('#game').screenshot();
    fs.writeFileSync(path.join(out, v.name + '.png'), buf);
    manifest[v.name] = crypto.createHash('sha256').update(buf).digest('hex');
    console.log(v.name, manifest[v.name].slice(0, 16), 'errors', errs.length);
    await ctx.close();
  }
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  await b.close();
})();
