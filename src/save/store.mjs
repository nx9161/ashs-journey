// store.mjs — guest localStorage save store (Track A).
// Versioned JSON, quota-exceeded guard, export-before-overwrite (PRD edge 9).
// Save resilience (skills-audit fix wave 3, 2026-11-29): every
// successful save first rotates the CURRENT primary into the .bak
// slot — but only if that primary still parses and validates, so
// a corrupt primary can never poison the backup. On load, a
// corrupt-json primary falls back to the backup and says so in
// the result (recovered: 'backup'); with no usable backup the
// result is the honest corrupt-json it always was. Additive only:
// the schema stays v2 and the primary key/shape are untouched.

import { SAVE_KEY, validateSave, migrate, saveSizeBytes } from './schema.mjs';
import { defaultState } from '../game/state.mjs';

export const SAVE_KEY_BAK = SAVE_KEY + '.bak';

function storage() {
  try {
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch (e) { /* fall through */ }
  return null;
}

// The one parse pipeline (parse -> migrate -> validate) shared by
// load(), the backup fallback, and the save-time rotation check.
function parseSave(raw) {
  let data;
  try { data = JSON.parse(raw); }
  catch (e) { return { ok: false, reason: 'corrupt-json' }; }
  data = migrate(data);
  const v = validateSave(data);
  if (!v.ok) return { ok: false, reason: 'invalid', errors: v.errors };
  return { ok: true, data };
}

export class SaveStore {
  constructor() {
    this.lastError = null;
  }

  exists() {
    const s = storage();
    if (!s) return false;
    return s.getItem(SAVE_KEY) !== null;
  }

  load() {
    const s = storage();
    if (!s) return { ok: false, reason: 'no-storage' };
    const raw = s.getItem(SAVE_KEY);
    if (raw === null) return { ok: false, reason: 'empty' };
    const r = parseSave(raw);
    if (r.ok) return r;
    if (r.reason === 'corrupt-json') {
      // Fall back to the last good save's backup — and SAY so:
      // the caller (and the player, via continueGame's toast)
      // learns the primary was corrupt and this state is the
      // backup, never a silent substitution. A backup that does
      // not itself parse and validate is no fallback at all.
      const bak = s.getItem(SAVE_KEY_BAK);
      if (bak !== null) {
        const rb = parseSave(bak);
        if (rb.ok) return { ok: true, data: rb.data, recovered: 'backup', primaryReason: 'corrupt-json' };
      }
    }
    return r;
  }

  save(state) {
    const s = storage();
    if (!s) { this.lastError = 'no-storage'; return { ok: false, reason: 'no-storage' }; }
    state.meta.updatedAt = Date.now();
    const bytes = saveSizeBytes(state);
    if (bytes > 65536) { this.lastError = 'over-budget'; return { ok: false, reason: 'over-budget', bytes }; }
    try {
      // Rotate BEFORE overwriting: the previous good save becomes
      // the backup. Only a primary that still parses and validates
      // is rotated — a corrupt primary must never evict a good
      // backup. Best-effort: a failed rotation never blocks a save.
      const prev = s.getItem(SAVE_KEY);
      if (prev !== null && parseSave(prev).ok) {
        try { s.setItem(SAVE_KEY_BAK, prev); } catch (e) { /* backup is best-effort */ }
      }
      s.setItem(SAVE_KEY, JSON.stringify(state));
    } catch (e) {
      // Quota guard: never silently overwrite — surface + offer export.
      this.lastError = 'quota';
      return { ok: false, reason: 'quota', exportPayload: JSON.stringify(state) };
    }
    return { ok: true, bytes };
  }

  erase() {
    const s = storage();
    if (s) { s.removeItem(SAVE_KEY); s.removeItem(SAVE_KEY_BAK); }
  }

  exportFile(state) {
    return JSON.stringify(state);
  }
}

export function freshState(inherit) {
  const st = defaultState(inherit);
  st.meta.createdAt = Date.now();
  st.meta.updatedAt = Date.now();
  return st;
}
