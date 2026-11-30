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
//
// Save-slot separation (skills-audit fix wave 4, 2026-11-29; the
// U4 residual round 3 left open): wave 3 closed corruption, but
// manual saves and autosaves still shared the one primary, so an
// autosave could clobber a manual save with only the corruption
// path as recourse. Now there are two slots, each with wave 3's
// .bak discipline of its own:
//   manual — SAVE_KEY (the original key, unchanged meaning: every
//            existing player save is a manual save);
//   auto   — SAVE_KEY_AUTO (autosaves only; Game.saveGame routes
//            every system save here and only the player's own
//            Save-now actions write 'manual').
// load() with no slot is the Continue contract: the NEWEST valid
// save across slots (meta.updatedAt; ties go to the deliberate
// manual save), tagged with its slot. load(slot) reads one slot.
// erase() clears both slots and both backups. Additive only:
// schema v2, no flag renames, legacy single-slot saves load
// identically (they ARE manual-slot saves).

import { SAVE_KEY, SAVE_KEY_AUTO, validateSave, migrate, saveSizeBytes } from './schema.mjs';
import { defaultState } from '../game/state.mjs';

export const SAVE_KEY_BAK = SAVE_KEY + '.bak';
export const SAVE_KEY_AUTO_BAK = SAVE_KEY_AUTO + '.bak';

const SLOTS = {
  manual: { key: SAVE_KEY, bak: SAVE_KEY_BAK },
  auto: { key: SAVE_KEY_AUTO, bak: SAVE_KEY_AUTO_BAK },
};

function slotDef(slot) {
  return SLOTS[slot] || SLOTS.manual;
}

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

  // Any primary at all — the title's Continue row and the boot
  // checks ask "is there a run to resume?", and a player who has
  // only ever autosaved has one.
  exists() {
    const s = storage();
    if (!s) return false;
    return s.getItem(SAVE_KEY) !== null || s.getItem(SAVE_KEY_AUTO) !== null;
  }

  existsSlot(slot) {
    const s = storage();
    if (!s) return false;
    return s.getItem(slotDef(slot).key) !== null;
  }

  // UI summary for one slot (the title's save pick): null when the
  // slot holds nothing loadable, else its identity + freshness.
  // Parsing goes through the same pipeline as load(), backup
  // fallback included, so a slot whose primary is corrupt but
  // whose backup is good still counts as a save the player can pick.
  peek(slot) {
    const r = this._loadSlot(slot);
    if (!r.ok) return null;
    return {
      slot,
      updatedAt: (r.data.meta && r.data.meta.updatedAt) || 0,
      name: r.data.player.name,
      recovered: r.recovered || null,
    };
  }

  // One slot's load, wave 3 semantics: healthy primary, else the
  // slot's OWN backup on corrupt-json (flagged), else the honest
  // failure. A slot's fallback never reaches into the other slot.
  _loadSlot(slot) {
    const def = slotDef(slot);
    const s = storage();
    if (!s) return { ok: false, reason: 'no-storage', slot };
    const raw = s.getItem(def.key);
    if (raw === null) return { ok: false, reason: 'empty', slot };
    const r = parseSave(raw);
    if (r.ok) return { ...r, slot };
    if (r.reason === 'corrupt-json') {
      // Fall back to the last good save's backup — and SAY so:
      // the caller (and the player, via continueGame's toast)
      // learns the primary was corrupt and this state is the
      // backup, never a silent substitution. A backup that does
      // not itself parse and validate is no fallback at all.
      const bak = s.getItem(def.bak);
      if (bak !== null) {
        const rb = parseSave(bak);
        if (rb.ok) return { ok: true, data: rb.data, recovered: 'backup', primaryReason: 'corrupt-json', slot };
      }
    }
    return { ...r, slot };
  }

  // load() — the Continue contract (see header). load(slot) reads
  // exactly one slot. When neither slot loads, the verdict is the
  // manual slot's, unless the manual slot is simply empty and the
  // autosave slot holds the real failure (corrupt/invalid) — then
  // that failure is the honest one to surface.
  load(slot) {
    if (slot) return this._loadSlot(slot);
    const man = this._loadSlot('manual');
    const auto = this._loadSlot('auto');
    if (man.ok && auto.ok) {
      const mt = (man.data.meta && man.data.meta.updatedAt) || 0;
      const at = (auto.data.meta && auto.data.meta.updatedAt) || 0;
      return at > mt ? auto : man;
    }
    if (man.ok) return man;
    if (auto.ok) return auto;
    if (man.reason !== 'empty' || auto.reason === 'empty') return man;
    return auto;
  }

  save(state, slot = 'manual') {
    const def = slotDef(slot);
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
      // Rotation is per slot: an autosave never rotates (or evicts)
      // the manual slot's backup, and vice versa.
      const prev = s.getItem(def.key);
      if (prev !== null && parseSave(prev).ok) {
        try { s.setItem(def.bak, prev); } catch (e) { /* backup is best-effort */ }
      }
      s.setItem(def.key, JSON.stringify(state));
    } catch (e) {
      // Quota guard: never silently overwrite — surface + offer export.
      this.lastError = 'quota';
      return { ok: false, reason: 'quota', exportPayload: JSON.stringify(state) };
    }
    return { ok: true, bytes };
  }

  erase() {
    const s = storage();
    if (s) {
      s.removeItem(SAVE_KEY); s.removeItem(SAVE_KEY_BAK);
      s.removeItem(SAVE_KEY_AUTO); s.removeItem(SAVE_KEY_AUTO_BAK);
    }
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
