// audit-internal-names: Category B ratchet. Franchise names that still exist
// as INTERNAL identifiers (map ids, flag names, species ids, test strings)
// are recorded per file in scripts/internal-names-baseline.json. The gate
// fails if any file gains a hit or a new file carries one, so the count can
// only go down. Reductions are reported; refresh the baseline with
//   node scripts/audit-internal-names.mjs --write
// after an intentional rename (with a save migration where ids are stored).
// This gate does NOT rename anything and makes no legal judgment.
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASE = join(ROOT, 'scripts', 'internal-names-baseline.json');
const TERMS = /pikachu|pok[eé]mon|pallet|brock|\bgary\b|team rocket|charizard|bulbasaur|ivysaur|mewtwo/gi;
// Legal text may name the franchise to disclaim it; listed by exact path.
const ALLOW = new Set(['THIRD-PARTY-NOTICES.md']);
const SKIP_DIR = new Set(['node_modules', '.git', 'dist', 'personal']);

function walk(dir) {
  const out = [];
  for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const rel = dir + '/' + e.name;
    if (e.isDirectory()) { if (!SKIP_DIR.has(e.name)) out.push(...walk(rel)); }
    else if (/\.(mjs|js|json|html|css)$/.test(e.name) && rel !== 'scripts/internal-names-baseline.json' && !ALLOW.has(rel)) out.push(rel);
  }
  return out;
}
const counts = {};
for (const d of ['src', 'scripts', 'tests', 'tools']) {
  for (const rel of walk(d)) {
    const n = (readFileSync(join(ROOT, rel), 'utf8').match(TERMS) || []).length;
    if (n) counts[rel] = n;
  }
}
const total = Object.values(counts).reduce((a, b) => a + b, 0);
if (process.argv.includes('--write')) {
  writeFileSync(BASE, JSON.stringify(Object.fromEntries(Object.entries(counts).sort()), null, 1) + '\n');
  console.log('audit-internal-names: baseline written, ' + Object.keys(counts).length + ' files, ' + total + ' hits');
  process.exit(0);
}
if (!existsSync(BASE)) { console.error('audit-internal-names: FAIL, baseline missing'); process.exit(1); }
const base = JSON.parse(readFileSync(BASE, 'utf8'));
const worse = [], better = [];
for (const [f, n] of Object.entries(counts)) if (n > (base[f] || 0)) worse.push(f + ': ' + (base[f] || 0) + ' -> ' + n);
for (const [f, n] of Object.entries(base)) if ((counts[f] || 0) < n) better.push(f);
if (worse.length) { console.error('audit-internal-names: FAIL, new franchise-name hits:\n  ' + worse.join('\n  ')); process.exit(1); }
console.log('audit-internal-names: PASS, ' + total + ' hits in ' + Object.keys(counts).length + ' files, none added' + (better.length ? '; ' + better.length + ' files improved, refresh baseline with --write' : ''));
