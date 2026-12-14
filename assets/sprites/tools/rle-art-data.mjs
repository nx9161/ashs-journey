// rle-art-data: lossless run-length packing of assets/sprites/art-data.mjs rows.
// Runs of 4+ identical chars become c~N~; a decoder appended after the ART
// object expands them at module load, so every importer sees byte-identical
// ART rows. Entries referenced by src/data/panels.mjs stay verbatim because
// tests/cutscene-panel-checks.mjs pins their serialized byte size.
// Idempotent: refuses to run twice. Usage: node assets/sprites/tools/rle-art-data.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const FILE = path.join(ROOT, 'assets/sprites/art-data.mjs');
const src = fs.readFileSync(FILE, 'utf8');
if (src.includes('__artUnrle')) { console.log('rle-art-data: already packed, nothing to do'); process.exit(0); }
if (src.includes('~')) { console.error('rle-art-data: FAIL, "~" already present in art-data'); process.exit(1); }
const { PANELS } = await import(path.join(ROOT, 'src/data/panels.mjs'));
const keep = new Set(Object.values(PANELS).map((p) => p.art));
const enc = (row) => row.replace(/(.)\1{3,}/g, (s, c) => c + '~' + s.length + '~');

const lines = src.split('\n');
let inRows = false, skip = false, packed = 0, kept = 0;
const out = [];
for (const line of lines) {
  const head = line.match(/^  ("[^"]+"): \{ w: \d+, h: \d+, pal: .*rows: \[$/);
  if (head) { inRows = true; skip = keep.has(JSON.parse(head[1])); skip ? kept++ : packed++; out.push(line); continue; }
  if (inRows && line === '  ] },') { inRows = false; out.push(line); continue; }
  const row = inRows && !skip && line.match(/^    ("[^"]*"),$/);
  out.push(row ? '    ' + JSON.stringify(enc(JSON.parse(row[1]))) + ',' : line);
}
let text = out.join('\n');
const marker = '\n};\nexport const ART_META';
if (!text.includes(marker)) { console.error('rle-art-data: FAIL, ART end marker not found'); process.exit(1); }
text = text.replace(marker, '\n};\n' +
  '// Packed rows (rle-art-data.mjs): c~N~ expands to N copies of c. Decoded once at load.\n' +
  'const __artUnrle = (r) => r.replace(/(.)~(\\d+)~/g, (_, c, n) => c.repeat(+n));\n' +
  'for (const __k in ART) if (ART[__k].rows) ART[__k].rows = ART[__k].rows.map(__artUnrle);\n' +
  'export const ART_META');
fs.writeFileSync(FILE, text);
console.log('rle-art-data: packed ' + packed + ' entries, kept ' + kept + ' panel entries verbatim, ' + Buffer.byteLength(src) + ' -> ' + Buffer.byteLength(text) + ' bytes');
