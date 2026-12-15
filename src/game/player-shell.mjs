// player-shell.mjs — the play page around the game canvas.
// Thin, zero-dependency adapter (no player library was adopted: see
// WAR-ROOM.md Phase 1 verdict). It adds what a visitor expects from a
// professional play page: a Play gate, a toolbar (pause, volume, screenshot,
// fullscreen, pixel/smooth scaling, saves), save export / import as files,
// and gamepad connect notices. Gameplay code is untouched; this only calls
// public Game / Loop / Audio / SaveStore methods.
import { SaveStore, SAVE_KEY_BAK } from '../save/store.mjs';
import { SAVE_KEY, SAVE_KEY_AUTO, validateSave, migrate } from '../save/schema.mjs';

const PS_PREFS_KEY = 'kian.player.prefs';
const PS_SLOTS = [
  { id: 'manual', key: SAVE_KEY, label: 'Manual save' },
  { id: 'auto', key: SAVE_KEY_AUTO, label: 'Autosave' },
];

const PS_CSS = '' +
  '#ps-gate{position:fixed;inset:0;z-index:50;display:flex;align-items:center;justify-content:center;background:rgba(10,14,28,.78);backdrop-filter:blur(2px)}' +
  '#ps-gate.hide{display:none}' +
  '.ps-plate{background:#1b2236;border:3px solid #8d9bbf;border-radius:6px;padding:28px 34px;text-align:center;color:#f4f1e6;font-family:PtGalmuri,monospace;box-shadow:0 8px 40px rgba(0,0,0,.5);max-width:86vw}' +
  '.ps-title{font-size:26px;letter-spacing:2px;margin:0 0 4px}.ps-sub{font-size:14px;opacity:.85;margin:0 0 20px}' +
  '.ps-btn{font-family:inherit;font-size:14px;color:#f4f1e6;background:#2c3a63;border:2px solid #8d9bbf;border-radius:4px;padding:10px 16px;cursor:pointer;min-height:44px;min-width:44px}' +
  '.ps-btn:hover,.ps-btn:focus-visible{background:#3d4f88;outline:2px solid #f4d35e}' +
  '.ps-play{font-size:20px;padding:14px 44px}' +
  '#ps-bar{position:fixed;bottom:max(6px,env(safe-area-inset-bottom,0px));left:max(6px,env(safe-area-inset-left,0px));z-index:40;display:flex;gap:4px;opacity:.82}' +
  '#ps-bar .ps-btn{padding:4px 8px;font-size:14px;min-height:34px;min-width:34px}' +
  '#ps-panel{position:fixed;bottom:52px;left:8px;max-height:calc(100vh - 70px);overflow:auto;z-index:41;background:#1b2236;border:2px solid #8d9bbf;border-radius:6px;padding:12px;color:#f4f1e6;font:14px PtGalmuri,monospace;width:min(300px,86vw)}' +
  '#ps-panel.hide{display:none}#ps-panel h3{margin:0 0 8px;font-size:14px}.ps-row{display:flex;gap:6px;align-items:center;margin:6px 0;flex-wrap:wrap}' +
  '.ps-slot{border-top:1px solid #3d4f88;padding-top:6px;margin-top:6px}.ps-msg{margin-top:8px;min-height:16px;color:#f4d35e}' +
  '#ps-bar.fs-hide{display:none}';

function psLoadPrefs() {
  try { return JSON.parse(localStorage.getItem(PS_PREFS_KEY)) || {}; } catch (e) { return {}; }
}
function psSavePrefs(p) {
  try { localStorage.setItem(PS_PREFS_KEY, JSON.stringify(p)); } catch (e) { /* storage may be blocked */ }
}
function psEl(tag, attrs, text) {
  const e = document.createElement(tag);
  if (attrs) for (const k of Object.keys(attrs)) e.setAttribute(k, attrs[k]);
  if (text) e.textContent = text;
  return e;
}
function psDownload(name, blob) {
  const url = URL.createObjectURL(blob);
  const a = psEl('a', { href: url, download: name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function psStamp() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '-' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
}

// Validate an imported save with the game's own pipeline (parse, migrate,
// validate) before it touches storage. Returns { ok, data } or { ok:false, why }.
export function psParseImport(text) {
  let data;
  try { data = JSON.parse(text); } catch (e) { return { ok: false, why: 'That file is not valid JSON.' }; }
  if (data && data.kian_save_export === 1 && data.save) data = data.save; // wrapper from export
  data = migrate(data);
  const v = validateSave(data);
  if (!v.ok) return { ok: false, why: 'That file is not a valid Kian\'s Journey save.' };
  return { ok: true, data };
}

export function attachPlayerShell(game) {
  if (typeof document === 'undefined' || document.getElementById('ps-bar')) return;
  const prefs = psLoadPrefs();
  const canvas = game.canvas;
  const store = game.store || new SaveStore();
  const style = psEl('style'); style.textContent = PS_CSS; document.head.appendChild(style);

  // ---- scaling: sharp pixels (default) or smooth HD -----------------------
  const applyScale = () => { canvas.style.imageRendering = prefs.smooth ? 'auto' : 'pixelated'; };
  applyScale();

  // ---- Play gate -----------------------------------------------------------
  const gate = psEl('div', { id: 'ps-gate', role: 'dialog', 'aria-label': 'Start' });
  const plate = psEl('div', { class: 'ps-plate' });
  plate.appendChild(psEl('h1', { class: 'ps-title' }, "KIAN'S JOURNEY"));
  plate.appendChild(psEl('p', { class: 'ps-sub' }, 'An original Kin-taming adventure'));
  const play = psEl('button', { class: 'ps-btn ps-play', type: 'button' }, 'PLAY');
  plate.appendChild(play); gate.appendChild(plate); document.body.appendChild(gate);
  const start = () => {
    gate.classList.add('hide');
    try { game.audio.unlock(); } catch (e) { /* audio is optional */ }
    if (!game.loop.running && !paused) game.loop.start();
    if (canvas.focus) canvas.focus();
  };
  play.addEventListener('click', start);
  gate.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); start(); } });
  try { play.focus(); } catch (e) { /* ignore */ }

  // ---- toolbar: one small Menu button; every action lives in its panel -----
  const bar = psEl('div', { id: 'ps-bar' });
  let paused = false;
  const panel = psEl('div', { id: 'ps-panel', class: 'hide' });
  const msg = psEl('div', { class: 'ps-msg', role: 'status' });
  const say = (t) => { msg.textContent = t; };
  const menuBtn = psEl('button', { class: 'ps-btn', type: 'button', title: 'Display, sound and saves', 'aria-label': 'Menu' }, 'Menu');
  menuBtn.addEventListener('click', () => { panel.classList.toggle('hide'); renderPanel(); });
  bar.appendChild(menuBtn);
  document.body.appendChild(bar); document.body.appendChild(panel);
  const act = (label, fn) => { const b = psEl('button', { class: 'ps-btn', type: 'button' }, label); b.addEventListener('click', fn); return b; };
  function togglePause() {
    paused = !paused;
    if (paused) { game.loop.stop(); try { if (game.audio.ctx) game.audio.ctx.suspend(); } catch (e) { /* ignore */ } }
    else { game.loop.start(); try { game.audio.resume(); } catch (e) { /* ignore */ } }
    renderPanel();
  }
  function shot() { canvas.toBlob((b) => { if (b) { psDownload('kians-journey-' + psStamp() + '.png', b); say('Screenshot saved.'); } }, 'image/png'); }
  function full() {
    const stage = document.getElementById('stage') || document.documentElement;
    if (document.fullscreenElement) document.exitFullscreen(); else if (stage.requestFullscreen) stage.requestFullscreen();
  }

  // ---- panel: scaling + save management -----------------------------------
  const file = psEl('input', { type: 'file', accept: '.json,application/json', style: 'display:none' });
  document.body.appendChild(file);
  let importSlot = 'manual';
  file.addEventListener('change', () => {
    const f = file.files && file.files[0]; file.value = '';
    if (!f) return;
    f.text().then((t) => {
      const r = psParseImport(t);
      if (!r.ok) { say(r.why); return; }
      const res = store.save(r.data, importSlot);
      say(res.ok ? 'Imported into ' + (importSlot === 'auto' ? 'Autosave' : 'Manual save') + '. Choose Continue on the title screen.' : 'Import failed: ' + res.reason);
      renderPanel();
    });
  });
  function renderPanel() {
    panel.textContent = '';
    panel.appendChild(psEl('h3', null, 'Play'));
    const top = psEl('div', { class: 'ps-row' });
    top.appendChild(act(paused ? 'Resume' : 'Pause', togglePause));
    top.appendChild(act(game.audio.muted ? 'Unmute' : 'Mute', () => { game.audio.setMuted(!game.audio.muted); renderPanel(); }));
    top.appendChild(act('Screenshot', shot));
    top.appendChild(act('Fullscreen', full));
    panel.appendChild(top);
    panel.appendChild(psEl('h3', null, 'Display and sound'));
    const row = psEl('div', { class: 'ps-row' });
    const sharp = psEl('button', { class: 'ps-btn', type: 'button' }, prefs.smooth ? 'Pixels: off' : 'Pixels: sharp');
    sharp.addEventListener('click', () => { prefs.smooth = !prefs.smooth; psSavePrefs(prefs); applyScale(); renderPanel(); });
    row.appendChild(sharp);
    const vol = psEl('input', { type: 'range', min: '0', max: '100', value: String(Math.round((game.audio.musicVol == null ? 1 : game.audio.musicVol) * 100)), 'aria-label': 'Music volume' });
    vol.addEventListener('input', () => game.audio.setMusicVolume(vol.value / 100));
    row.appendChild(psEl('span', null, 'Music')); row.appendChild(vol);
    panel.appendChild(row);
    panel.appendChild(psEl('h3', null, 'Saves'));
    for (const s of PS_SLOTS) {
      const info = store.peek(s.id);
      const box = psEl('div', { class: 'ps-slot' });
      box.appendChild(psEl('div', null, s.label + ': ' + (info ? info.name + ', ' + new Date(info.updatedAt).toLocaleString() : 'empty')));
      const r = psEl('div', { class: 'ps-row' });
      const ex = psEl('button', { class: 'ps-btn', type: 'button' }, 'Export'); ex.disabled = !info;
      ex.addEventListener('click', () => {
        const got = store.load(s.id);
        if (!got.ok) { say('Nothing to export.'); return; }
        psDownload('kians-journey-' + s.id + '-' + psStamp() + '.json', new Blob([JSON.stringify({ kian_save_export: 1, slot: s.id, save: got.data })], { type: 'application/json' }));
        say('Exported ' + s.label + '.');
      });
      const im = psEl('button', { class: 'ps-btn', type: 'button' }, 'Import');
      im.addEventListener('click', () => { importSlot = s.id; file.click(); });
      r.appendChild(ex); r.appendChild(im); box.appendChild(r); panel.appendChild(box);
    }
    panel.appendChild(msg);
  }

  // ---- gamepad notices ------------------------------------------------------
  window.addEventListener('gamepadconnected', () => { try { game.ui.toast('Gamepad connected.'); } catch (e) { /* ignore */ } });
  window.addEventListener('gamepaddisconnected', () => { try { game.ui.toast('Gamepad disconnected.'); } catch (e) { /* ignore */ } });
  // Web edition: the page's own Play gate (same plate, shown before this
  // bundle loads) already took the player's Play press, so start at once
  // instead of asking a second time.
  if (window.__KIAN_PLAY) { window.__KIAN_PLAY = false; start(); }
  return { start };
}
