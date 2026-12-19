'use strict';
const fs = require('fs');
const path = require('path');

const DEFAULTS = { siteUrl: '', mode: 'full', gameDir: '', cfgVariant: 'dotted', tokenEnc: '', passEnc: '' };
/** JSON settings in the user-data folder. The device token is stored encrypted with the OS keystore (Electron safeStorage / Windows DPAPI). */
class Settings {
  constructor(dir, safeStorage) { this.file = path.join(dir, 'settings.json'); this.safe = safeStorage; this.data = { ...DEFAULTS }; this.memToken = ''; this.memPass = ''; this.load(); }
  load() { try { const j = JSON.parse(fs.readFileSync(this.file, 'utf8')); for (const k of Object.keys(DEFAULTS)) if (typeof j[k] === 'string') this.data[k] = j[k]; } catch { /* first run */ } }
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
  set(patch) {
    if (typeof patch.siteUrl === 'string') this.data.siteUrl = patch.siteUrl.trim();
    if (patch.mode === 'full' || patch.mode === 'shared') this.data.mode = patch.mode;
    if (typeof patch.gameDir === 'string') this.data.gameDir = patch.gameDir;
    if (patch.cfgVariant === 'dotted' || patch.cfgVariant === 'hyphen') this.data.cfgVariant = patch.cfgVariant;
    this.save();
  }
  view() { return { siteUrl: this.data.siteUrl, mode: this.data.mode, gameDir: this.data.gameDir, cfgVariant: this.data.cfgVariant, hasToken: this.hasToken(), hasPassphrase: this.hasPassphrase(), encryptionAvailable: this.encryptionAvailable }; }
}
module.exports = { Settings };
