'use strict';
const fs = require('fs');
const path = require('path');

const MIN_UI_SCALE = 0.75;
const MAX_UI_SCALE = 1.5;
function clampUiScale(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.round(Math.min(MAX_UI_SCALE, Math.max(MIN_UI_SCALE, n)) * 100) / 100;
}

const ETA_UNITS = new Set(['auto', 'sec', 'min']);
const DIST_UNITS = new Set(['auto', 'm', 'km', 'gm', 'mkm']);

const DEFAULTS = { siteUrl: '', mode: 'shared', gameDir: '', cfgVariant: 'dotted', uiScale: 1, quantumEtaUnit: 'auto', quantumDistUnit: 'auto', seasonalTheme: true, tokenEnc: '', passEnc: '', serialKeyEnc: '', shareConsent: false };
/** JSON settings in the user-data folder. The device token is stored encrypted with the OS keystore (Electron safeStorage / Windows DPAPI). */
class Settings {
  constructor(dir, safeStorage) { this.file = path.join(dir, 'settings.json'); this.safe = safeStorage; this.data = { ...DEFAULTS }; this.memToken = ''; this.memPass = ''; this.memSerial = ''; this.load(); }
  load() {
    try {
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const k of Object.keys(DEFAULTS)) if (typeof j[k] === typeof DEFAULTS[k]) this.data[k] = j[k];
      this.data.mode = 'shared';
      this.data.uiScale = clampUiScale(this.data.uiScale);
      if (!ETA_UNITS.has(this.data.quantumEtaUnit)) this.data.quantumEtaUnit = 'auto';
      if (!DIST_UNITS.has(this.data.quantumDistUnit)) this.data.quantumDistUnit = 'auto';
    } catch { /* first run */ }
  }
  save() { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2), { mode: 0o600 }); }
  get encryptionAvailable() { return !!(this.safe && this.safe.isEncryptionAvailable()); }
  getToken() {
    if (this.memToken) return this.memToken;
    if (this.data.tokenEnc && this.encryptionAvailable) { try { return this.safe.decryptString(Buffer.from(this.data.tokenEnc, 'base64')); } catch { return ''; } }
    return '';
  }
  setToken(t) {
    this.memToken = t || ''; this.data.tokenEnc = '';
    if (t && this.encryptionAvailable) { this.data.tokenEnc = this.safe.encryptString(t).toString('base64'); this.memToken = ''; }   // never written in plain text
    this.save(); return this.encryptionAvailable || !t;
  }
  hasToken() { return !!this.getToken(); }
  /** The game telemetry passphrase: encrypted with the OS keystore like the token, never written in plain text. */
  getPassphrase() {
    if (this.memPass) return this.memPass;
    if (this.data.passEnc && this.encryptionAvailable) { try { return this.safe.decryptString(Buffer.from(this.data.passEnc, 'base64')); } catch { return ''; } }
    return '';
  }
  setPassphrase(p) {
    this.memPass = p || ''; this.data.passEnc = '';
    if (p && this.encryptionAvailable) { this.data.passEnc = this.safe.encryptString(p).toString('base64'); this.memPass = ''; }
    this.save(); return this.encryptionAvailable || !p;
  }
  hasPassphrase() { return !!this.getPassphrase(); }
  getSerialKey() {
    if (this.memSerial) return this.memSerial;
    if (this.data.serialKeyEnc && this.encryptionAvailable) { try { return this.safe.decryptString(Buffer.from(this.data.serialKeyEnc, 'base64')); } catch { return ''; } }
    return '';
  }
  setSerialKey(k) {
    const v = typeof k === 'string' ? k.trim().toUpperCase() : '';
    this.memSerial = v; this.data.serialKeyEnc = '';
    if (v && this.encryptionAvailable) { this.data.serialKeyEnc = this.safe.encryptString(v).toString('base64'); this.memSerial = ''; }
    this.save(); return this.encryptionAvailable || !v;
  }
  hasSerialKey() { return !!this.getSerialKey(); }
  set(patch) {
    if (typeof patch.siteUrl === 'string') this.data.siteUrl = patch.siteUrl.trim();
    this.data.mode = 'shared';
    if (typeof patch.gameDir === 'string') this.data.gameDir = patch.gameDir;
    if (patch.cfgVariant === 'dotted' || patch.cfgVariant === 'hyphen') this.data.cfgVariant = patch.cfgVariant;
    if (patch.uiScale !== undefined) this.data.uiScale = clampUiScale(patch.uiScale);
    if (ETA_UNITS.has(patch.quantumEtaUnit)) this.data.quantumEtaUnit = patch.quantumEtaUnit;
    if (DIST_UNITS.has(patch.quantumDistUnit)) this.data.quantumDistUnit = patch.quantumDistUnit;
    if (typeof patch.seasonalTheme === 'boolean') this.data.seasonalTheme = patch.seasonalTheme;
    if (typeof patch.shareConsent === 'boolean') this.data.shareConsent = patch.shareConsent;
    this.save();
  }
  view() { return { siteUrl: this.data.siteUrl, mode: this.data.mode, gameDir: this.data.gameDir, cfgVariant: this.data.cfgVariant, uiScale: this.data.uiScale, quantumEtaUnit: this.data.quantumEtaUnit, quantumDistUnit: this.data.quantumDistUnit, seasonalTheme: this.data.seasonalTheme !== false, hasToken: this.hasToken(), hasPassphrase: this.hasPassphrase(), hasSerialKey: this.hasSerialKey(), shareConsent: !!this.data.shareConsent, encryptionAvailable: this.encryptionAvailable }; }
}
module.exports = { Settings, clampUiScale, MIN_UI_SCALE, MAX_UI_SCALE };
