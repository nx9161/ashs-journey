// audit-species-count: README's "N original Kin" must equal the dex-unit
// count derived from src/data. Definitions (Stage 3 reconciliation):
//   records   = every species key across species*.mjs (509 at time of writing)
//   dex units = records minus the 'partner' alias minus form records (493)
// A mismatch fails the build, so the README number cannot drift again.
// Note: "451 kinds over 1092-1543" in tiles.mjs counts TILE kinds, not species.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = async (f, k) => (await import(join(ROOT, 'src/data', f)))[k];
const ALL = {
  ...(await load('species.mjs', 'SPECIES')), ...(await load('species2.mjs', 'SPECIES2')),
  ...(await load('species3.mjs', 'SPECIES_JOHTO')), ...(await load('species4.mjs', 'SPECIES_HOENN')),
  ...(await load('species5.mjs', 'SPECIES_SINNOH')),
};
const records = Object.values(ALL);
const units = records.filter((r) => r.id !== 'partner' && !r.form);
const dex = units.map((u) => u.dexNo);
const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
const m = readme.match(/\*\*(\d+) original Kin\*\*/);
const errs = [];
if (!m) errs.push('README has no "**N original Kin**" claim');
else if (Number(m[1]) !== units.length) errs.push('README says ' + m[1] + ' but data has ' + units.length + ' dex units');
if (new Set(dex).size !== dex.length) errs.push('duplicate dexNo among dex units');
if (errs.length) { console.error('audit-species-count: FAIL, ' + errs.join('; ')); process.exit(1); }
console.log('audit-species-count: PASS, README ' + m[1] + ' = ' + units.length + ' dex units (' + records.length + ' records incl. ' + (records.length - units.length) + ' partner/form)');
