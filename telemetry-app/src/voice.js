'use strict';
const { EventEmitter } = require('events');

/** The site hands the app a LiveKit address to connect to. Only accept one that belongs to the same organisation as the site,
 *  so a compromised or spoofed reply can never point the microphone at some other server. Returns { ok, host, url }. */
function registrable(host) { const p = String(host).split('.'); return p.length <= 2 || /^\d+(\.\d+){3}$/.test(host) ? host : p.slice(-2).join('.'); }
function livekitUrlOk(siteUrl, lkUrl) {
  let site, lk;
  try { site = new URL(siteUrl); lk = new URL(String(lkUrl)); } catch { return { ok: false }; }
  const local = ['localhost', '127.0.0.1'].includes(site.hostname);
  if (lk.protocol !== 'wss:' && !(local && lk.protocol === 'ws:')) return { ok: false };
  if (lk.username || lk.password || (lk.pathname !== '/' && lk.pathname !== '') || lk.search || lk.hash) return { ok: false };
  const sameDomain = lk.hostname === site.hostname || (!local && registrable(lk.hostname) === registrable(site.hostname));
  return sameDomain ? { ok: true, host: lk.host, url: lk.protocol + '//' + lk.host } : { ok: false };
}
/** Is this request allowed to leave the app while the UI is open? Only the LiveKit host the site just handed us. */
function requestAllowed(url, voiceHost) {
  let u; try { u = new URL(url); } catch { return false; }
  if (u.protocol === 'file:' || u.protocol === 'devtools:' || u.protocol === 'data:' || u.protocol === 'blob:') return true;
  return !!voiceHost && ['https:', 'http:', 'wss:', 'ws:'].includes(u.protocol) && u.host === voiceHost;
}

/** DOM KeyboardEvent.code -> uiohook key name. */
const CODE_TO_UIOHOOK = (() => {
  const m = { Space: 'Space', Backquote: 'Backquote', Tab: 'Tab', CapsLock: 'CapsLock', Insert: 'Insert', Delete: 'Delete', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
    ArrowLeft: 'ArrowLeft', ArrowUp: 'ArrowUp', ArrowRight: 'ArrowRight', ArrowDown: 'ArrowDown', ShiftLeft: 'Shift', ShiftRight: 'ShiftRight', ControlLeft: 'Ctrl', ControlRight: 'CtrlRight',
    AltLeft: 'Alt', AltRight: 'AltRight', Minus: 'Minus', Equal: 'Equal', Comma: 'Comma', Period: 'Period', Slash: 'Slash', Semicolon: 'Semicolon', Quote: 'Quote', BracketLeft: 'BracketLeft',
    BracketRight: 'BracketRight', Backslash: 'Backslash', ScrollLock: 'ScrollLock', NumLock: 'NumLock', PrintScreen: 'PrintScreen', NumpadAdd: 'NumpadAdd', NumpadSubtract: 'NumpadSubtract',
    NumpadMultiply: 'NumpadMultiply', NumpadDivide: 'NumpadDivide', NumpadDecimal: 'NumpadDecimal' };
  for (let i = 0; i < 26; i++) { const c = String.fromCharCode(65 + i); m['Key' + c] = c; }
  for (let i = 0; i < 10; i++) { m['Digit' + i] = String(i); m['Numpad' + i] = 'Numpad' + i; }
  for (let i = 1; i <= 24; i++) m['F' + i] = 'F' + i;
  return m;
})();
const MOUSE_BUTTONS = { Mouse4: 4, Mouse5: 5 };      // side buttons (uiohook numbers buttons from 1)
const validPttKey = (code) => Object.prototype.hasOwnProperty.call(CODE_TO_UIOHOOK, code) || Object.prototype.hasOwnProperty.call(MOUSE_BUTTONS, code);

/** Hold-to-talk that also works while the game has focus. Uses a global key hook when the optional native module is present.
 *  Up to two keys, one per channel slot ('ship' and 'cmd'); it only ever compares against those keys: nothing else is read, logged
 *  or sent anywhere. Emits 'down' / 'up' with the slot. */
class Ptt extends EventEmitter {
  constructor(loader) { super(); this.loader = loader || (() => require('uiohook-napi')); this.mod = undefined; this.keys = {}; this.held = {}; this.running = false; this.bound = false; this.error = ''; }
  available() { if (this.mod === undefined) { try { this.mod = this.loader() || null; if (!this.mod) this.error = 'module missing'; } catch (e) { this.mod = null; this.error = String((e && e.message) || e).split('\n')[0].slice(0, 160); } } return !!this.mod; }
  /** {ship: code, cmd: code}; a slot left out or empty is off. False if any given key can't be used. */
  setKeys(keys) {
    const next = {};
    for (const slot of ['ship', 'cmd']) { const c = keys && keys[slot]; if (!c) continue; if (!validPttKey(c)) return false; next[slot] = c; }
    this.release(); this.keys = next; return true;
  }
  setKey(code) { return this.setKeys({ ship: code }); }
  release() { for (const slot of Object.keys(this.held)) if (this.held[slot]) { this.held[slot] = false; this.emit('up', slot); } }
  start() {
    if (!this.available() || !Object.keys(this.keys).length) return false;
    const { uIOhook, UiohookKey } = this.mod;
    if (!this.bound) {
      this.bound = true;
      const match = (code, e, mouse) => { if (mouse) return MOUSE_BUTTONS[code] === e.button; const n = CODE_TO_UIOHOOK[code]; return !!n && UiohookKey[n] === e.keycode; };
      const each = (e, mouse, down) => {
        if (!this.running) return;
        for (const [slot, code] of Object.entries(this.keys)) {
          if (!match(code, e, mouse) || !!this.held[slot] === down) continue;
          this.held[slot] = down; this.emit(down ? 'down' : 'up', slot);
        }
      };
      uIOhook.on('keydown', (e) => each(e, false, true)); uIOhook.on('keyup', (e) => each(e, false, false));
      uIOhook.on('mousedown', (e) => each(e, true, true)); uIOhook.on('mouseup', (e) => each(e, true, false));
    }
    this.running = true;
    try { uIOhook.start(); this.error = ''; } catch (e) { this.running = false; this.error = String((e && e.message) || e).slice(0, 160); return false; }
    return true;
  }
  stop() { this.release(); this.running = false; try { if (this.mod) this.mod.uIOhook.stop(); } catch { /* not started */ } }
}
module.exports = { livekitUrlOk, requestAllowed, validPttKey, Ptt, CODE_TO_UIOHOOK };
