// audit-save-slot-calls: every saveGame() call in scripts/ and tests/ must
// name its save slot ('manual' or 'auto'), so a fixture can never again
// assume a slot the game does not write. Background: saveGame(quiet, slot)
// defaults to the AUTOSAVE slot (save-slot separation, wave 4), and
// verify-slice line 628 read the manual slot after a default call.
// Exemptions are enumerated below by exact source line, never by pattern.
// Calls under src/ are out of scope: the autosave default is by design there.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXEMPT = new Set([
  // verify-slice transcript and size checks only read the returned result,
  // or load() with no slot argument; they pass today (48/48) and are not
  // approved for edit.
  'scripts/verify-slice.mjs::var s = game.saveGame(true);',
  'scripts/verify-slice.mjs::var s7 = g7.saveGame(true);',
]);
const CALL = /\.saveGame\(([^)]*)\)/g;
const bad = [];
let calls = 0, exempt = 0;
for (const dir of ['scripts', 'tests']) {
  for (const f of readdirSync(join(ROOT, dir))) {
    if (!f.endsWith('.mjs') || f === 'audit-save-slot-calls.mjs') continue;
    const rel = dir + '/' + f;
    readFileSync(join(ROOT, rel), 'utf8').split('\n').forEach((line, i) => {
      for (const m of line.matchAll(CALL)) {
        calls++;
        const args = m[1].split(',').map((s) => s.trim());
        if (/^['"](manual|auto)['"]$/.test(args[1] || '')) continue;
        if (EXEMPT.has(rel + '::' + line.trim())) { exempt++; continue; }
        bad.push(rel + ':' + (i + 1) + '  ' + line.trim());
      }
    });
  }
}
if (bad.length) {
  console.error('audit-save-slot-calls: FAIL, saveGame() without an explicit slot:\n  ' + bad.join('\n  '));
  process.exit(1);
}
console.log('audit-save-slot-calls: PASS, ' + calls + ' calls, ' + (calls - exempt) + ' explicit, ' + exempt + ' enumerated exemptions');
