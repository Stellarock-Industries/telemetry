'use strict';
const { EventEmitter } = require('events');
const { cmp } = require('./version');
const { latestRelease, parseRepo } = require('./githubRelease');

/**
 * Keeps the app current.
 *  - auto mode (installed build): checks GitHub for the latest release only (never downloading intermediate
 *    releases), downloads it in the background, and automatically restarts to install it.
 *  - manual mode (portable build / running from source): the app only knows a newer version exists (the site tells
 *    it or GitHub API) and offers a download link.
 * The website also tells the app the newest and the oldest-allowed version on every hello; `noteSite` handles that.
 */
class Updater extends EventEmitter {
  constructor({ currentVersion, autoUpdater = null, auto = false, autoInstall = true, autoInstallDelay = 1500, repo = '', fetchLatest = latestRelease }) {
    super();
    this.repo = parseRepo(repo); this.fetchLatest = fetchLatest; this.etag = ''; this.feedFor = '';
    this.au = autoUpdater; this.auto = !!(auto && autoUpdater);
    this.autoInstall = !!(this.auto && autoInstall);
    this.autoInstallDelay = Math.max(0, Number(autoInstallDelay) || 0);
    this._checking = null; this._installTimer = null;
    this.s = { state: 'idle', current: currentVersion, latest: '', percent: 0, mode: this.auto ? 'auto' : 'manual', required: false, message: '', releaseUrl: '', checkedAt: 0, repo: this.repo };
  }
  get state() { return { ...this.s }; }
  set(p) { Object.assign(this.s, p); this.emit('change', this.state); }

  init() {
    const au = this.au; if (!this.auto) return;
    au.autoDownload = true; au.autoInstallOnAppQuit = true; au.allowPrerelease = false; au.allowDowngrade = false;
    au.on('checking-for-update', () => { if (this.s.state !== 'downloading' && this.s.state !== 'ready') this.set({ state: 'checking', message: '' }); });
    au.on('update-available', (i) => this.set({ state: 'downloading', latest: i.version, percent: 0, message: '' }));
    au.on('update-not-available', () => { if (this.s.state !== 'ready') this.set({ state: 'uptodate', message: '' }); });
    au.on('download-progress', (p) => this.set({ state: 'downloading', percent: Math.round(p.percent || 0) }));
    au.on('update-downloaded', (i) => {
      this.set({ state: 'ready', latest: i.version, percent: 100 });
      if (this.autoInstall) {
        clearTimeout(this._installTimer);
        this._installTimer = setTimeout(() => { this.install(); }, this.autoInstallDelay);
        if (this._installTimer.unref) this._installTimer.unref();
      }
    });
    au.on('error', (e) => this.set({ state: this.s.state === 'ready' ? 'ready' : 'error', message: String((e && e.message) || e).split('\n')[0].slice(0, 160) }));
  }
  /** Which GitHub repository releases come from: the one the website names wins over the one built into the app. */
  setRepo(r) {
    const repo = parseRepo(r); if (!repo || repo === this.repo) return;
    this.repo = repo; this.etag = ''; this.s.repo = repo;
  }
  /** Point electron-updater at the repository explicitly, so updates work even if the build did not embed one. */
  useFeed() {
    if (!this.auto || !this.repo || this.feedFor === this.repo) return;
    const [owner, repo] = this.repo.split('/');
    try { this.au.setFeedURL({ provider: 'github', owner, repo }); this.feedFor = this.repo; } catch { /* keep the built-in feed */ }
  }
  /** Direct look at GitHub (hourly): newest version + release page. In manual mode this drives the "update available" banner. */
  async checkGitHub() {
    if (!this.repo) return;
    try {
      const r = await this.fetchLatest(this.repo, { etag: this.etag });
      this.s.checkedAt = Date.now();
      if (r.notModified) return;
      this.etag = r.etag || '';
      const patch = { releaseUrl: r.url || '', latest: r.version, message: '' };
      if (!this.auto) patch.state = cmp(r.version, this.s.current) > 0 ? 'available' : 'uptodate';
      this.set(patch);
    } catch (e) { if (!this.auto) this.set({ message: String((e && e.message) || e).slice(0, 160) }); }
  }
  async check() {
    if (this._checking) return this._checking;
    this._checking = (async () => {
      if (!this.auto) {
        await this.checkGitHub();
        this.emit('change', this.state);
        return;
      }
      if (this.s.state === 'downloading' || this.s.state === 'ready') return;
      if (this.repo) {
        await this.checkGitHub();
        if (this.s.latest && cmp(this.s.latest, this.s.current) <= 0) {
          this.set({ state: 'uptodate', message: '' });
          return;
        }
      }
      if (this.s.state !== 'downloading' && this.s.state !== 'ready') {
        this.useFeed();
        try { await this.au.checkForUpdates(); } catch { /* errors arrive through the 'error' event */ }
      }
    })();
    try { await this._checking; } finally { this._checking = null; }
  }
  /** Info from the website: { latest, min }. */
  noteSite(u) {
    if (!u) return;
    if (u.repo) this.setRepo(u.repo);
    const patch = {};
    if (u.min) patch.required = cmp(this.s.current, u.min) < 0;
    if (u.latest && cmp(u.latest, this.s.current) > 0) {
      if (!this.auto) Object.assign(patch, { state: 'available', latest: u.latest });
      else if (['idle', 'uptodate', 'error'].includes(this.s.state)) { this.set(patch); return this.check(); }   // the site knows of a newer release -> look now
    } else if (!this.auto && this.s.state === 'available') Object.assign(patch, { state: 'uptodate' });
    if (Object.keys(patch).length) this.set(patch);
  }
  install() {
    clearTimeout(this._installTimer);
    this._installTimer = null;
    if (this.auto && this.s.state === 'ready') { this.au.quitAndInstall(true, true); return true; }
    return false;
  }
}
module.exports = { Updater };
