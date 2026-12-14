// audit-release-census: the shipped (release) bundles carry no debug cheat path.
// Release = buildGameJs({ edition }) without a dev flag. The census fails if any
// Cheat Terminal marker is present in a release build, and (non-vacuity) fails
// if the dev build no longer carries them, so the strip is proven in both
// directions. Also checks the committed dist/standalone.html itself.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildGameJs } from './build.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const MARKERS = ['CHEAT TERMINAL', 'openCheatShop', 'cheatClaimItem', 'cheatClaimBadge', 'Cheat Terminal'];
const count = (js) => MARKERS.reduce((n, m) => n + js.split(m).length - 1, 0);
const errs = [];
const guest = buildGameJs({ edition: 'guest' });
const personal = buildGameJs({ edition: 'personal' });
const dev = buildGameJs({ edition: 'guest', dev: true });
if (count(guest) !== 0) errs.push('guest release build carries ' + count(guest) + ' cheat markers');
if (count(personal) !== 0) errs.push('personal release build carries ' + count(personal) + ' cheat markers');
if (count(dev) === 0) errs.push('dev build lost the cheat terminal (strip proof would be vacuous)');
const dist = fs.readFileSync(path.join(ROOT, 'dist/standalone.html'), 'utf8');
if (count(dist) !== 0) errs.push('committed dist/standalone.html carries ' + count(dist) + ' cheat markers (rebuild without --dev)');
if (errs.length) { console.error('audit-release-census: FAIL, ' + errs.join('; ')); process.exit(1); }
console.log('audit-release-census: PASS, release guest 0 / personal 0 / dist 0 markers; dev build ' + count(dev) + ' markers');
