'use strict';
const { app, BrowserWindow, ipcMain, safeStorage, dialog, session, shell, Tray, Menu, nativeImage, powerMonitor } = require('electron');
const path = require('path');
const os = require('os');
const { Settings } = require('./src/settings');
const { GameClient } = require('./src/gameClient');
const { Uploader, verifySerial, startAuth, pollAuth, cancelAuth } = require('./src/uploader');
const { normalizeSiteUrl, parseToken } = require('./src/signing');
const gameCfg = require('./src/gameCfg');
const schemaFetch = require('./src/schemaFetch');
const gameEnv = require('./src/gameEnv');
const { Updater } = require('./src/updater');
const passphrase = require('./src/passphrase');
const { livekitUrlOk, requestAllowed, validPttKey, Ptt } = require('./src/voice');
const { extractPlayerInfo } = require('./src/playerInfo');
const { extractFlightInfo } = require('./src/flightInfo');

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.enableSandbox();

let win = null, settings, game, uploader, updater;
let voiceHost = '';                 // the LiveKit host the site handed us for the room we are in; the only server the UI may talk to
const ptt = new Ptt();
const status = { game: { game: 'waiting', text: 'Waiting for Star Citizen…' }, site: { ok: false, text: 'Not linked yet' }, prefs: null, online_only: false, seasonal_themes: true, user: '' };
let lastState = {}, events = [];

// Bundled schema (read-only) and the user's own schema folder (writable). The user's wins.
const userSchemaDir = () => path.join(app.getPath('userData'), 'schema');
// The user's own schema folder wins; otherwise use the .proto files bundled with the app.
// A copy saved by an older app version (before the header / game fields existed) would silently drop data, so it is ignored.
const userSchemaCurrent = () => { try { return /GameFrame\s+game\s*=\s*9/.test(require('fs').readFileSync(path.join(userSchemaDir(), 'sc', 'game', 'telemetry', 'v1', 'api.proto'), 'utf8')); } catch { return false; } };
const schemaDir = () => (require('./src/gameClient').listProtos(userSchemaDir()).length && userSchemaCurrent() ? userSchemaDir() : path.join(__dirname, 'schema'));
const send = (ch, payload) => { if (win && !win.isDestroyed()) win.webContents.send(ch, payload); };

let recoveryStamps = [];
function reloadRendererSafely() {
  if (!win || win.isDestroyed()) return;
  const now = Date.now();
  recoveryStamps = recoveryStamps.filter((t) => now - t < 60000);
  if (recoveryStamps.length >= 5) return;
  recoveryStamps.push(now);
  try { win.loadFile(path.join(__dirname, 'renderer', 'index.html')); } catch { /* */ }
}

function pushSnapshot() {
  send('status', status);
  if (updater) send('update', updater.state);
  send('state', { state: lastState, events, player: extractPlayerInfo(game && game.raw), flight: extractFlightInfo(game && game.raw), connected: status.game.game === 'connected' });
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 640, minHeight: 480, backgroundColor: '#0a0d12', title: 'Stellarock Telemetry (Beta)', icon: path.join(__dirname, 'build', 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.on('did-finish-load', () => {
    if (win && !win.isDestroyed()) {
      win.webContents.setZoomFactor(settings.data.uiScale || 1);
      pushSnapshot();
    }
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    if (details && details.reason !== 'clean-exit') setTimeout(reloadRendererSafely, 250);
  });
  win.webContents.on('did-fail-load', (_e, code) => {
    if (code !== -3) setTimeout(reloadRendererSafely, 1000);
  });
  win.on('show', () => {
    if (win && !win.isDestroyed()) { try { win.webContents.invalidate(); } catch { /* */ } pushSnapshot(); }
  });
  win.on('restore', () => {
    if (win && !win.isDestroyed()) { try { win.webContents.invalidate(); } catch { /* */ } pushSnapshot(); }
  });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('closed', () => { win = null; });
}

function syncAccountFromHello(r) {
  if (!r || !r.me || !r.me.id || !r.me.name) return;
  const tok = settings.getToken();
  if (!tok) return;
  const prevId = settings.data.activeUserId;
  const prevAcc = settings.listAccounts().find((a) => a.id === r.me.id);
  const rankName = (r.me.rank && r.me.rank.name) || '';
  if (prevId !== r.me.id || !prevAcc || prevAcc.name !== r.me.name || prevAcc.rank !== rankName) {
    settings.upsertAccount({ id: r.me.id, name: r.me.name, rank: rankName, token: tok });
    send('settings', settings.view());
  }
}

/** Tests the saved site address + token and shows "Linked as <name>" (retries while the network or site is not reachable yet). */
let linkTimer = null, linkTries = 0;
async function linkNow() {
  clearTimeout(linkTimer);
  if (!settings.data.siteUrl || !settings.getToken()) {
    status.site = { ok: false, text: settings.data.tokenEnc && !settings.getToken() ? 'The saved token could not be read on this PC. Sign in again.' : 'Not linked yet' };
    return send('status', status);
  }
  try {
    const r = await uploader.hello(); linkTries = 0;
    status.user = r.user; status.prefs = r.prefs; if (typeof r.online_only === 'boolean') status.online_only = r.online_only; if (typeof r.seasonal_themes === 'boolean') status.seasonal_themes = r.seasonal_themes; if (r.me && r.me.name) status.me = r.me; status.site = { ok: true, text: 'Linked as ' + r.user };
    syncAccountFromHello(r);
    send('status', status);
  } catch (e) {
    if (e.fatal) { status.site = { ok: false, fatal: true, text: e.status === 401 && !/suspended/i.test(e.message) ? 'Rejected by the site. The token was revoked or is wrong. Sign in again.' : e.message }; send('status', status); return; }
    status.site = { ok: false, text: 'Cannot reach the site (' + (e.message || 'network') + '). Retrying' }; send('status', status);
    linkTimer = setTimeout(linkNow, Math.min(300000, 10000 * 2 ** Math.min(linkTries++, 5)));
  }
}

let remote = null, keyboard = null;
function startRemote() {
  const { RemoteLink } = require('./src/remote'); const { Keyboard } = require('./src/keys');
  keyboard = new Keyboard();
  remote = new RemoteLink({ dir: app.getPath('userData'), keyboard, trigger: (name, hold) => game.triggerAction(name, hold), listActions: () => game.listActions(), getState: () => lastState, getStatus: () => ({ game: (status.game && status.game.game) || 'idle', siteOk: !!(status.site && status.site.ok) }) });
  remote.on('devices', () => send('streamdeck', remote.view()));
  if (remote.cfg.enabled) remote.start().then(() => send('streamdeck', remote.view())).catch(() => { remote.cfg.enabled = false; remote.save(); });
}
function startServices() {
  game = new GameClient({ schemaDir: schemaDir(), passphrase: settings.getPassphrase() });
  uploader = new Uploader({ getConfig: () => ({ siteUrl: settings.data.siteUrl, token: settings.getToken(), mode: settings.data.mode, serialKey: settings.getSerialKey() }), appVersion: app.getVersion() });
  game.on('status', (s) => { status.game = s; uploader.setGameUp(s.game === 'connected'); send('status', status); remote && remote.notify(); });
  game.on('state', (s) => { lastState = s; uploader.setState(s); remote && remote.notify(); });
  game.on('events', (e) => { events = [...e.map((x) => ({ ...x, t: Date.now() })), ...events].slice(0, 30); uploader.pushEvents(e); });
  uploader.on('status', (s) => { status.site = s; send('status', status); });
  uploader.on('prefs', (p) => { status.prefs = p; send('status', status); });
  uploader.on('online-only', (v) => { if (status.online_only !== v) { status.online_only = v; send('status', status); } });
  uploader.on('seasonal-themes', (v) => { if (status.seasonal_themes !== v) { status.seasonal_themes = v; send('status', status); } });
  uploader.on('serial-required', (msg) => {
    settings.setSerialKey('');
    try { game && game.stop(); } catch { /* */ }
    try { uploader && uploader.stop(); } catch { /* */ }
    send('serial-required', { error: msg || 'Serial key is required.' });
  });
  uploader.on('permission-denied', (msg) => {
    try { game && game.stop(); } catch { /* */ }
    try { uploader && uploader.stop(); } catch { /* */ }
    status.me = null; status.user = ''; status.site = { ok: false, fatal: true, text: msg || 'Permission denied.' };
    send('status', status);
    send('permission-denied', { error: msg || 'Your rank does not have permission to use Telemetry.' });
  });
  uploader.on('site-url', (u) => {                       // the site says its address is now different (domain move): follow it
    const n = normalizeSiteUrl(u), cur = normalizeSiteUrl(settings.data.siteUrl);
    if (n && cur && n !== cur && n.startsWith('https://')) { settings.set({ siteUrl: n }); send('site-url', n); }
  });
  uploader.on('update-info', (u) => updater && updater.noteSite(u));
  uploader.on('med', (m) => send('med', m));
  uploader.on('team-invites', (ti) => send('team-invites', ti));
  uploader.on('team-requests', (tr) => send('team-requests', tr));
  uploader.on('me', (m) => { status.me = m; status.user = m.name; send('status', status); });
  // Self-update: installed (NSIS) builds update themselves from GitHub Releases; the portable build / source runs only get a notice.
  let au = null; const auto = app.isPackaged && process.platform === 'win32' && !process.env.PORTABLE_EXECUTABLE_FILE;
  if (auto) { try { au = require('electron-updater').autoUpdater; } catch { au = null; } }
  const pkgRepo = (() => { try { return require('./package.json').repository; } catch { return ''; } })();
  updater = new Updater({ currentVersion: app.getVersion(), autoUpdater: au, auto, repo: pkgRepo });
  updater.on('change', (s) => send('update', s)); updater.init();
  const housekeeping = () => { updater.check(); if (settings.hasSerialKey() && (!status.site.ok || !status.site.fatal)) linkNow(); };   // hello also tells us the newest version
  setTimeout(housekeeping, 8000); setInterval(housekeeping, 60 * 60 * 1000);   // GitHub is checked every hour
  // Auto-refresh rank/permissions/teams from the site every 45s so rank changes apply immediately without restart.
  setInterval(() => {
    if (settings.hasSerialKey() && status.site.ok && !status.site.fatal && settings.data.siteUrl && settings.getToken()) {
      uploader.hello().then((r) => {
        if (r && r.me && r.me.name) {
          const prev = JSON.stringify(status.me || null);
          const next = JSON.stringify(r.me);
          status.me = r.me; status.user = r.me.name;
          if (r.prefs) status.prefs = r.prefs;
          if (typeof r.online_only === 'boolean') status.online_only = r.online_only;
          if (typeof r.seasonal_themes === 'boolean') status.seasonal_themes = r.seasonal_themes;
          if (prev !== next) send('status', status);
        }
      }).catch((e) => { if (e && e.fatal) uploader.fail(e); });
    }
  }, 45000);
  // Link automatically on every launch when activated with a serial key and signed in.
  if (settings.hasSerialKey() && settings.hasToken()) { linkNow(); uploader.start(); game.start(); }
  setInterval(() => {
    if (!win || win.isDestroyed() || win.isMinimized() || !win.isVisible()) return;
    send('state', { state: lastState, events, player: extractPlayerInfo(game && game.raw), flight: extractFlightInfo(game && game.raw), connected: status.game.game === 'connected' });
  }, 250);   // UI refresh rate, independent of the 50 ms stream
}
function restartGame() { game.stop(); game.schemaDir = schemaDir(); game.start(); }

function registerIpc() {
  ipcMain.handle('update:get', () => updater.state);
  ipcMain.handle('update:check', async () => { await updater.check(); try { await uploader.hello(); } catch { /* not linked yet */ } return updater.state; });
  ipcMain.handle('update:install', () => ({ ok: updater.install() }));
  ipcMain.handle('update:download', () => { const o = normalizeSiteUrl(settings.data.siteUrl); if (!o) return { ok: false, error: 'Enter your website address first.' }; shell.openExternal(o + '/guide/telemetry/#download'); return { ok: true }; });
  ipcMain.handle('env:status', () => gameEnv.status());
  ipcMain.handle('env:set', async () => { const r = await gameEnv.set(); return { ...r, status: await gameEnv.status() }; });
  ipcMain.handle('env:remove', async () => { const r = await gameEnv.remove(); return { ...r, status: await gameEnv.status() }; });
  ipcMain.handle('app:info', () => ({ version: app.getVersion(), schemaDir: schemaDir(), settings: settings.view(), status }));
  ipcMain.handle('serial:verify', async (_e, siteUrl, serialKey) => {
    const origin = normalizeSiteUrl(siteUrl || settings.data.siteUrl || '');
    if (!origin) return { ok: false, error: 'Website address must start with https://' };
    const cleanKey = String(serialKey || '').trim().toUpperCase();
    try {
      const r = await verifySerial(origin, cleanKey);
      if (!r.ok) return r;
      settings.set({ siteUrl: origin });
      settings.setSerialKey(cleanKey);
      if (settings.hasToken()) { uploader.clearFatal(); uploader.start(); game.start(); linkNow(); }
      return { ok: true, settings: settings.view() };
    } catch (e) { return { ok: false, error: e.message || 'Could not reach the site.' }; }
  });
  let activeAuth = null;
  function clearActiveAuth(notifySite) {
    if (!activeAuth) return;
    clearInterval(activeAuth.timer);
    if (notifySite) cancelAuth(activeAuth.origin, activeAuth.authId, activeAuth.pollSecret).catch(() => {});
    activeAuth = null;
  }
  async function sayGoodbyeQuick() {
    try {
      uploader.setGameUp(false);
      if (settings.data.siteUrl && settings.getToken()) {
        await Promise.race([uploader.goodbye().catch(() => {}), new Promise((r) => setTimeout(r, 1500))]);
      }
    } catch { /* */ }
  }
  ipcMain.handle('auth:start', async (_e, siteUrl) => {
    const origin = normalizeSiteUrl(siteUrl || settings.data.siteUrl || '');
    if (!origin) return { ok: false, error: 'Website address must start with https://' };
    clearActiveAuth(true);
    try {
      const deviceName = 'Desktop App (' + (os.hostname() || 'PC').slice(0, 30) + ')';
      const r = await startAuth(origin, settings.getSerialKey(), deviceName);
      if (!r.ok) {
        if (r.serialRequired) { settings.setSerialKey(''); send('serial-required', { error: r.error }); }
        return r;
      }
      let loginUrlObj;
      try { loginUrlObj = new URL(String(r.login_url || '')); } catch { loginUrlObj = null; }
      if (!loginUrlObj || loginUrlObj.origin !== origin || loginUrlObj.pathname !== '/auth/telemetry/') {
        return { ok: false, error: 'Site returned an invalid login address.' };
      }
      settings.set({ siteUrl: origin });
      shell.openExternal(loginUrlObj.toString());
      const sessionObj = { origin, authId: r.auth_id, pollSecret: r.poll_secret, busy: false, expiresAt: Date.now() + ((r.expires_in || 600) * 1000), timer: null };
      activeAuth = sessionObj;
      const pollOnce = async () => {
        if (activeAuth !== sessionObj || sessionObj.busy) return;
        if (Date.now() > sessionObj.expiresAt) {
          clearActiveAuth(false);
          send('auth:state', { state: 'error', error: 'Login timed out. Please try again.' });
          return;
        }
        sessionObj.busy = true;
        try {
          const p = await pollAuth(sessionObj.origin, sessionObj.authId, sessionObj.pollSecret, settings.getSerialKey());
          if (activeAuth !== sessionObj) return;
          if (!p.ok) {
            clearActiveAuth(false);
            if (p.serialRequired) { settings.setSerialKey(''); send('serial-required', { error: p.error }); }
            send('auth:state', { state: 'error', error: p.error || 'Login failed.' });
            return;
          }
          if (p.status === 'pending') return;
          clearActiveAuth(false);
          if (p.status === 'denied') {
            send('auth:state', { state: 'denied', error: p.error || 'Sign-in denied.' });
            return;
          }
          if (p.status === 'approved' && p.token) {
            await sayGoodbyeQuick();
            const me = p.me || {};
            const uid = me.id || Date.now();
            const uname = me.name || p.user || 'Member';
            const rankName = (me.rank && me.rank.name) || '';
            settings.upsertAccount({ id: uid, name: uname, rank: rankName, token: p.token });
            status.user = p.user || uname;
            status.me = me.name ? me : null;
            if (p.prefs) status.prefs = p.prefs;
            if (typeof p.online_only === 'boolean') status.online_only = p.online_only;
            if (typeof p.seasonal_themes === 'boolean') status.seasonal_themes = p.seasonal_themes;
            status.site = { ok: true, text: 'Linked as ' + status.user };
            uploader.closing = false;
            uploader.clearFatal(); uploader.prefs = p.prefs || null;
            uploader.start(); game.start(); linkNow();
            send('status', status);
            send('settings', settings.view());
            send('auth:state', { state: 'approved', user: status.user, settings: settings.view() });
          }
        } catch (err) {
          // Transient network error while polling: keep polling until timeout or cancel
        } finally {
          sessionObj.busy = false;
        }
      };
      sessionObj.timer = setInterval(pollOnce, 1500);
      send('auth:state', { state: 'waiting', loginUrl: r.login_url });
      return { ok: true, loginUrl: r.login_url };
    } catch (e) {
      return { ok: false, error: e.message || 'Could not reach the site.' };
    }
  });
  ipcMain.handle('auth:cancel', () => { clearActiveAuth(true); send('auth:state', { state: 'idle' }); return { ok: true }; });
  ipcMain.handle('auth:switch', async (_e, accountId) => {
    clearActiveAuth(true);
    await sayGoodbyeQuick();
    try { game && game.stop(); } catch { /* */ }
    try { uploader && uploader.stop(); } catch { /* */ }
    const sw = settings.switchAccount(accountId);
    if (!sw.ok) return { ok: false, error: sw.error, settings: settings.view() };
    uploader.closing = false;
    uploader.clearFatal(); uploader.prefs = null;
    try {
      const r = await uploader.hello();
      status.user = r.user; status.prefs = r.prefs;
      if (typeof r.online_only === 'boolean') status.online_only = r.online_only;
      if (typeof r.seasonal_themes === 'boolean') status.seasonal_themes = r.seasonal_themes;
      if (r.me && r.me.name) status.me = r.me;
      status.site = { ok: true, text: 'Linked as ' + r.user };
      syncAccountFromHello(r);
      if (settings.hasSerialKey()) { uploader.start(); game.start(); }
      send('status', status);
      send('settings', settings.view());
      return { ok: true, user: r.user, settings: settings.view() };
    } catch (e) {
      if (e.fatal) {
        if (e.serialRequired) { settings.setSerialKey(''); send('serial-required', { error: e.message }); }
        settings.clearToken();
        status.me = null; status.user = ''; status.site = { ok: false, fatal: true, text: e.message };
        send('status', status);
        send('settings', settings.view());
        return { ok: false, error: e.message, permissionDenied: !!e.permissionDenied, settings: settings.view() };
      }
      if (settings.hasSerialKey()) { uploader.start(); game.start(); linkNow(); }
      return { ok: true, user: sw.name, settings: settings.view() };
    }
  });
  ipcMain.handle('auth:remove', async (_e, accountId) => {
    clearActiveAuth(true);
    const activeId = settings.data.activeUserId;
    if (Number(accountId) === activeId) {
      await sayGoodbyeQuick();
      try { game && game.stop(); } catch { /* */ }
      try { uploader && uploader.stop(); } catch { /* */ }
      status.me = null; status.user = ''; status.site = { ok: false, text: 'Signed out' };
    }
    settings.removeAccount(accountId);
    send('status', status);
    send('settings', settings.view());
    return { ok: true, settings: settings.view() };
  });
  ipcMain.handle('auth:logout', async () => {
    clearActiveAuth(true);
    await sayGoodbyeQuick();
    try { game && game.stop(); } catch { /* */ }
    try { uploader && uploader.stop(); } catch { /* */ }
    settings.clearToken();
    status.me = null; status.user = ''; status.site = { ok: false, text: 'Signed out' };
    send('status', status);
    send('settings', settings.view());
    return { ok: true, settings: settings.view() };
  });
  ipcMain.handle('settings:save', async (_e, patch) => {
    if (patch.siteUrl !== undefined && patch.siteUrl !== '' && !normalizeSiteUrl(patch.siteUrl)) return { ok: false, error: 'The site address must start with https://' };
    settings.set(patch);
    if (patch.uiScale !== undefined && win && !win.isDestroyed()) win.webContents.setZoomFactor(settings.data.uiScale);
    uploader.clearFatal(); uploader.prefs = null; if (settings.hasSerialKey()) setTimeout(linkNow, 200); return { ok: true, settings: settings.view() };
  });
  ipcMain.handle('ui:scale', (_e, scale) => {
    settings.set({ uiScale: scale });
    if (win && !win.isDestroyed()) win.webContents.setZoomFactor(settings.data.uiScale);
    return { ok: true, uiScale: settings.data.uiScale };
  });
  ipcMain.handle('ui:display', (_e, patch) => {
    settings.set(patch && typeof patch === 'object' ? patch : {});
    if (patch && patch.uiScale !== undefined && win && !win.isDestroyed()) win.webContents.setZoomFactor(settings.data.uiScale);
    return { ok: true, settings: settings.view() };
  });
  ipcMain.handle('token:set', async (_e, token) => {
    if (token && !parseToken(token)) return { ok: false, error: 'That does not look like a device token (it starts with sctd1.).' };
    if (token && !settings.encryptionAvailable) {
      const kept = settings.setToken(token);
      if (settings.hasSerialKey()) { uploader.closing = false; uploader.clearFatal(); uploader.prefs = null; uploader.start(); game.start(); setTimeout(linkNow, 200); }
      return { ok: false, error: 'Secure storage is not available on this PC, so the token will not be saved to disk; it is kept in memory until you close the app.', kept, settings: settings.view() };
    }
    settings.setToken(token || ''); uploader.closing = false; uploader.clearFatal(); uploader.prefs = null;
    if (token && settings.hasSerialKey()) { uploader.start(); game.start(); setTimeout(linkNow, 200); }
    return { ok: true, settings: settings.view() };
  });
  // ---- game telemetry passphrase (Options > Comms, FOIP, VR & Head Tracking). Stored encrypted; never sent to the page. ----
  ipcMain.handle('pass:set', (_e, value) => {
    const c = passphrase.check(value); if (!c.ok) return { ok: false, error: c.error };
    const kept = settings.setPassphrase(c.value); game.setPassphrase(c.value);
    if (c.value && !settings.encryptionAvailable) return { ok: true, warning: 'Secure storage is not available on this PC, so the passphrase is kept in memory until you close the app.', settings: settings.view() };
    return { ok: true, kept, settings: settings.view() };
  });
  // ---- raw telemetry (every field of the newest frame) and game actions ----
  ipcMain.handle('game:raw', () => game.snapshot());
  ipcMain.handle('game:actions', () => game.listActions());
  ipcMain.handle('game:trigger', (_e, name, holdMs) => game.triggerAction(String(name || '').slice(0, 100), Number(holdMs) || 0));
  ipcMain.handle('keys:press', async (_e, keys) => {
    try {
      if (!keyboard) return { ok: false, error: 'Keyboard backend is not ready.' };
      await keyboard.press(keys, 'tap');
      return { ok: true };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('cfg:actions', () => { const dir = settings.data.gameDir || gameCfg.detectGameDir(); return { dir: dir || '', status: dir ? gameCfg.actionsStatus(dir) : null }; });
  ipcMain.handle('cfg:actions:set', (_e, enabled) => {
    const dir = settings.data.gameDir || gameCfg.detectGameDir(); if (!dir) return { ok: false, error: 'Choose your Star Citizen game folder (LIVE or PTU) in Setup first.' };
    try { return { ok: true, dir, status: gameCfg.setActionsEnabled(dir, !!enabled, settings.data.cfgVariant) }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('site:test', async () => {
    try { uploader.closing = false; uploader.clearFatal(); const r = await uploader.hello(); status.user = r.user; status.prefs = r.prefs; if (typeof r.online_only === 'boolean') status.online_only = r.online_only; if (r.me && r.me.name) status.me = r.me; status.site = { ok: true, text: 'Linked as ' + r.user }; syncAccountFromHello(r); send('status', status); return { ok: true, user: r.user, prefs: r.prefs, online_only: status.online_only, settings: settings.view() }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  const chatCall = (fn) => async (_e, ...a) => { try { return Object.assign({ ok: true }, await fn(...a)); } catch (e) { return { ok: false, error: /unknown type/i.test(e.message) ? 'Your website is running an older version without chat. Ask a leader to update the site.' : e.message }; } };
  ipcMain.handle('chat:channels', chatCall(() => uploader.chatChannels()));
  ipcMain.handle('chat:fetch', chatCall((c, after) => uploader.chatFetch(Number(c) | 0, Number(after) | 0)));
  ipcMain.handle('chat:send', chatCall((c, body) => uploader.chatSend(Number(c) | 0, String(body || '').slice(0, 800))));
  // ---- voice rooms (LiveKit) ----
  const voiceCall = (fn) => async (_e, ...a) => { try { return Object.assign({ ok: true }, await fn(...a)); } catch (e) { return { ok: false, error: /unknown type/i.test(e.message) ? 'Your website is running an older version without voice rooms. Ask a leader to update the site.' : e.message }; } };
  ipcMain.handle('voice:rooms', voiceCall(() => uploader.voiceRooms()));
  ipcMain.handle('voice:messages', voiceCall((r, after) => uploader.voiceMessages(Number(r) | 0, Number(after) | 0)));
  ipcMain.handle('voice:send', voiceCall((r, body) => uploader.voiceSend(Number(r) | 0, String(body || '').slice(0, 500))));
  ipcMain.handle('voice:manage', voiceCall((action, params) => {
    const p = params && typeof params === 'object' ? params : {};
    const out = { room: Number(p.room) | 0, user: Number(p.user) | 0, users: Array.isArray(p.users) ? p.users.slice(0, 50).map((x) => Number(x) | 0) : [], name: String(p.name || '').slice(0, 40), max: Number(p.max) | 0, q: String(p.q || '').slice(0, 40) };
    if (p.kind !== undefined) out.kind = String(p.kind).slice(0, 20);
    if (p.locked !== undefined) out.locked = !!p.locked;
    if (p.invite_only !== undefined) out.invite_only = !!p.invite_only;
    if (p.team_id !== undefined) out.team_id = String(p.team_id).slice(0, 64);
    return uploader.voiceManage(String(action || '').slice(0, 20), out);
  }));
  ipcMain.handle('voice:auto', voiceCall((key, name) => uploader.voiceAuto(String(key || '').slice(0, 120), String(name || '').slice(0, 40))));
  ipcMain.handle('voice:join', voiceCall(async (room) => {
    const r = await uploader.voiceJoin(Number(room) | 0);
    const ok = livekitUrlOk(normalizeSiteUrl(settings.data.siteUrl), r.url);
    if (!ok.ok) throw new Error('The voice server address from the website does not match your site, so the app refused to connect to it.');
    voiceHost = ok.host;
    return { url: ok.url, token: r.token, room: r.room, name: r.name, identity: r.identity, can_manage: !!r.can_manage };
  }));
  ipcMain.handle('voice:leave', () => { voiceHost = ''; ptt.stop(); return { ok: true }; });
  // Push-to-talk: a global key hook (optional native module) so holding the key works while the game has focus.
  // Two keys: one for the ship channel, one for the command channel. Each press is sent to the page with its slot.
  ptt.on('down', (slot) => send('ptt', { slot, down: true })); ptt.on('up', (slot) => send('ptt', { slot, down: false }));
  ipcMain.handle('ptt:set', (_e, enabled, keys) => {
    if (!enabled) { ptt.stop(); return { ok: true, global: ptt.available() }; }
    const k = keys && typeof keys === 'object' ? { ship: keys.ship || '', cmd: keys.cmd || '' } : { ship: keys };
    if ((k.ship && !validPttKey(k.ship)) || (k.cmd && !validPttKey(k.cmd))) return { ok: false, error: 'That key cannot be used for push-to-talk.' };
    if (k.ship && k.ship === k.cmd) return { ok: false, error: 'The ship and command keys must be different.' };
    ptt.stop(); ptt.setKeys(k); const started = ptt.start();
    return { ok: true, global: started, why: started ? '' : (ptt.error || 'unknown') };   // false: only works while this window is focused
  });
  ipcMain.handle('med:status', chatCall(() => uploader.medStatus()));
  ipcMain.handle('med:request', chatCall((note, location) => uploader.medRequest(String(note || '').slice(0, 200), location ? String(location).slice(0, 200) : '')));
  ipcMain.handle('med:act', chatCall((action, id) => uploader.medAct(action === 'claim' ? 'claim' : 'resolve', Number(id) | 0)));
  const teamCall = (fn) => async (_e, ...a) => { try { return Object.assign({ ok: true }, await fn(...a)); } catch (e) { return { ok: false, unsupported: /unknown type/i.test(e.message), error: /unknown type/i.test(e.message) ? 'Your website does not support temporary teams yet.' : e.message }; } };
  ipcMain.handle('team:list', teamCall(() => uploader.teamList()));
  ipcMain.handle('team:create', teamCall((name, activity) => uploader.teamCreate(String(name || '').slice(0, 40), String(activity || '').slice(0, 40))));
  ipcMain.handle('team:invite', teamCall((teamId, userId) => uploader.teamInvite(String(teamId || '').slice(0, 64), Number(userId) | 0)));
  ipcMain.handle('team:accept', teamCall((teamId) => uploader.teamAccept(String(teamId || '').slice(0, 64))));
  ipcMain.handle('team:decline', teamCall((teamId) => uploader.teamDecline(String(teamId || '').slice(0, 64))));
  ipcMain.handle('team:request', teamCall((teamId) => uploader.teamRequest(String(teamId || '').slice(0, 64))));
  ipcMain.handle('team:approve', teamCall((teamId, userId) => uploader.teamApprove(String(teamId || '').slice(0, 64), Number(userId) | 0)));
  ipcMain.handle('team:deny', teamCall((teamId, userId) => uploader.teamDeny(String(teamId || '').slice(0, 64), Number(userId) | 0)));
  ipcMain.handle('team:remove', teamCall((teamId, userId) => uploader.teamRemove(String(teamId || '').slice(0, 64), Number(userId) | 0)));
  ipcMain.handle('team:leave', teamCall((teamId) => uploader.teamLeave(String(teamId || '').slice(0, 64))));
  ipcMain.handle('me:refresh', async () => {
    try {
      const r = await uploader.hello();
      if (r && r.me && r.me.name) { status.me = r.me; status.user = r.me.name; }
      if (r && r.prefs) status.prefs = r.prefs;
      if (r && typeof r.online_only === 'boolean') status.online_only = r.online_only;
      send('status', status);
      return { ok: true, me: status.me || null, prefs: status.prefs || null, online_only: status.online_only };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('roster:get', async () => { try { const r = await uploader.roster(); return { ok: true, members: r.members || [], ships: r.ships || [], myKey: r.my_key || null, web: r.web || [], divisions: r.divisions || [], teams: r.teams || [] }; } catch (e) { return { ok: false, error: /unknown type/i.test(e.message) ? 'Your website is running an older version that cannot list online members yet. Ask a leader to update the site (src/telemetry.php and public/api/telemetry/index.php).' : e.message }; } });
  const sdCall = (fn) => async (_e, ...a) => { try { return Object.assign({ ok: true }, await fn(...a)); } catch (e) { return { ok: false, error: e.message }; } };
  ipcMain.handle('sd:get', sdCall(() => ({ sd: remote.view() })));
  ipcMain.handle('sd:configure', sdCall(async (p) => ({ sd: await remote.configure({ enabled: p && p.enabled, requireGame: p && p.requireGame, port: p && p.port }) })));
  ipcMain.handle('sd:token', sdCall(() => ({ streamdeck: remote.streamDeckToken(), sd: remote.view() })));
  ipcMain.handle('sd:revoke', sdCall((id) => ({ sd: remote.revoke(String(id || '')) })));
  ipcMain.handle('prefs:save', async (_e, prefs, consent) => {
    const anyOn = prefs && typeof prefs === 'object' && Object.values(prefs).some(Boolean);
    if (consent !== undefined) settings.set({ shareConsent: !!consent });
    if (anyOn && !settings.data.shareConsent) return { ok: false, error: 'Please agree to both sharing statements before enabling sharing.' };
    try { const r = await uploader.setPrefs(prefs); status.prefs = r.prefs; if (typeof r.online_only === 'boolean') status.online_only = r.online_only; send('status', status); return { ok: true, prefs: r.prefs, online_only: status.online_only }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('schema:download', async () => { try { const n = await schemaFetch.download(userSchemaDir()); restartGame(); return { ok: true, files: n }; } catch (e) { return { ok: false, error: e.message }; } });
  ipcMain.handle('schema:open', () => { require('fs').mkdirSync(userSchemaDir(), { recursive: true }); return shell.openPath(userSchemaDir()); });
  ipcMain.handle('schema:reload', () => { restartGame(); return { ok: true }; });
  ipcMain.handle('cfg:pick', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Select your Star Citizen game folder (LIVE or PTU)', properties: ['openDirectory'], defaultPath: settings.data.gameDir || gameCfg.detectGameDir() || undefined });
    if (r.canceled || !r.filePaths[0]) return { ok: false };
    settings.set({ gameDir: r.filePaths[0] }); return { ok: true, dir: r.filePaths[0], status: gameCfg.status(r.filePaths[0]) };
  });
  ipcMain.handle('cfg:status', () => { const found = gameCfg.detectGameDirs(); const dir = settings.data.gameDir || found[0] || ''; return { dir, found, status: dir ? gameCfg.status(dir) : null }; });
  ipcMain.handle('cfg:use', (_e, dir) => { const ok = gameCfg.detectGameDirs().includes(dir); if (ok) settings.set({ gameDir: dir }); return { ok }; });
  ipcMain.handle('cfg:set', (_e, enabled) => {
    const dir = settings.data.gameDir || gameCfg.detectGameDir(); if (!dir) return { ok: false, error: 'Choose your Star Citizen game folder (LIVE or PTU) first.' };
    try { return { ok: true, dir, status: gameCfg.setEnabled(dir, !!enabled, settings.data.cfgVariant) }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('guide:open', () => {
    const origin = normalizeSiteUrl(settings.data.siteUrl); if (!origin) return { ok: false, error: 'Enter your website address first.' };
    shell.openExternal(origin + '/guide/telemetry/'); return { ok: true };
  });
  ipcMain.handle('open:guide', () => { const o = normalizeSiteUrl(settings.data.siteUrl); if (o) shell.openExternal(o + '/guide/telemetry/'); return { ok: !!o }; });
  ipcMain.handle('open:external', (_e, url) => { if (typeof url === 'string' && /^https:\/\//.test(url)) shell.openExternal(url); });
}

app.whenReady().then(() => {
  // No network access from the UI at all, no permissions, strict CSP.
  // The only permission the UI gets is the microphone (audio only) for voice rooms, and only for our own page.
  const ownPage = (u) => typeof u === 'string' && u.startsWith('file://');
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb, details) => cb(perm === 'media' && ownPage(details && details.requestingUrl) && Array.isArray(details.mediaTypes) && details.mediaTypes.length > 0 && details.mediaTypes.every((t) => t === 'audio')));
  session.defaultSession.setPermissionCheckHandler((_wc, perm, origin) => perm === 'media' && ownPage(origin || ''));
  // The UI makes no network requests, except to the LiveKit server of the room you are in (enforced here, not just by the page's CSP).
  session.defaultSession.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (d, cb) => cb({ cancel: d.webContentsId != null && !requestAllowed(d.url, voiceHost) }));     // only the page's own requests; the main process (updater, site calls) is not touched
  session.defaultSession.webRequest.onHeadersReceived((d, cb) => cb({ responseHeaders: { ...d.responseHeaders, 'Content-Security-Policy': ["default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src wss: https:; media-src 'self' mediastream:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"] } }));
  settings = new Settings(app.getPath('userData'), safeStorage);
  registerIpc(); createWindow(); startServices(); startRemote();
  app.on('child-process-gone', (_e, details) => {
    if (details && details.type === 'GPU' && details.reason !== 'clean-exit' && win && !win.isDestroyed()) {
      setTimeout(() => {
        if (win && !win.isDestroyed()) { try { win.webContents.invalidate(); } catch { /* */ } pushSnapshot(); }
      }, 350);
    }
  });
  powerMonitor.on('resume', () => {
    if (win && !win.isDestroyed()) { try { win.webContents.invalidate(); } catch { /* */ } pushSnapshot(); }
  });
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('before-quit', () => { try { ptt.stop(); } catch { /* */ } try { remote && remote.stop(); keyboard && keyboard.stop(); } catch { /* */ } try { game && game.stop(); uploader && uploader.setGameUp(false); } catch { /* */ } });
app.on('window-all-closed', async () => {
  // tell the site we are going offline before quitting (best effort, 2 s max)
  try { uploader.setGameUp(false); if (settings.data.siteUrl && settings.getToken()) await Promise.race([uploader.tick().then(() => uploader.goodbye()).catch(() => {}), new Promise((r) => setTimeout(r, 2500))]); } catch { /* */ }
  app.quit();
});
