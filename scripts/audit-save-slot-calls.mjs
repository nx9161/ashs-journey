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
// Whole-file scan with balanced parentheses, so multiline and nested calls
// are parsed correctly; directories are walked recursively.
function walk(dir) {
  const out = [];
  for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const rel = dir + '/' + e.name;
    if (e.isDirectory()) { if (e.name !== 'node_modules') out.push(...walk(rel)); }
    else if (e.name.endsWith('.mjs') && rel !== 'scripts/audit-save-slot-calls.mjs') out.push(rel);
  }
  return out;
}
function splitArgs(src) {
  const args = []; let depth = 0, cur = '', q = null;
  for (const ch of src) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === "'" || ch === '"' || ch === '`') { q = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { args.push(cur.trim()); cur = ''; } else cur += ch;
  }
  args.push(cur.trim());
  return args;
}
const bad = [];
let calls = 0, exempt = 0;
for (const rel of [...walk('scripts'), ...walk('tests')]) {
  const text = readFileSync(join(ROOT, rel), 'utf8');
  const lines = text.split('\n');
  for (const m of text.matchAll(/\.saveGame\(/g)) {
    calls++;
    let i = m.index + m[0].length, depth = 1, q = null;
    for (; i < text.length && depth > 0; i++) {
      const ch = text[i];
      if (q) { if (ch === q) q = null; continue; }
      if (ch === "'" || ch === '"' || ch === '`') q = ch;
      else if (ch === '(') depth++;
      else if (ch === ')') depth--;
    }
    const args = splitArgs(text.slice(m.index + m[0].length, i - 1));
    const lineNo = text.slice(0, m.index).split('\n').length;
    if (/^['"](manual|auto)['"]$/.test(args[1] || '')) continue;
    if (EXEMPT.has(rel + '::' + lines[lineNo - 1].trim())) { exempt++; continue; }
    bad.push(rel + ':' + lineNo + '  ' + lines[lineNo - 1].trim());
  }
}
if (bad.length) {
  console.error('audit-save-slot-calls: FAIL, saveGame() without an explicit slot:\n  ' + bad.join('\n  '));
  process.exit(1);
}
console.log('audit-save-slot-calls: PASS, ' + calls + ' calls, ' + (calls - exempt) + ' explicit, ' + exempt + ' enumerated exemptions');
