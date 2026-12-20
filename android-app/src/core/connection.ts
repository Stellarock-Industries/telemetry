// Where the panels get live data from, and how key presses get to the PC.
//   PC link   : WebSocket to the Stellarock Telemetry app on the home network (fast, full data, can press keys)
//   Website   : signed requests to the org site's device API (works anywhere, data only)
import { sign, parseToken, newNonce, normalizeSiteUrl, Rand } from './signing';
import { GameState } from './bindings';

export interface PcConfig { host: string; port: number; token: string }
export interface SiteConfig { url: string; token: string }
export interface GameAction { action_name: string; category: string; holdable: boolean }
export interface Status { pc: 'off' | 'connecting' | 'connected'; site: 'off' | 'ok' | 'error'; game: string; keys: boolean; actions: boolean; siteError: string; source: 'pc' | 'site' | 'none' }
export interface RosterEntry { name: string; rank?: string; ship?: string; status: 'game' | 'online' }
export interface Deps {
  fetch: typeof fetch; WebSocket: any; rand: Rand; appVersion: string;
  now?: () => number; siteEvery?: number; rosterEvery?: number; pcPingEvery?: number; pcStale?: number; reconnectMax?: number; requestTimeout?: number;
}
export type Listener = () => void;

const hostOk = (h: string) => /^(\d{1,3}(\.\d{1,3}){3}|[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*)$/.test(h);
const isAbort = (ctl: AbortController, e: any) => ctl.signal.aborted || (e && (e.name === 'AbortError' || /abort|cancel/i.test(String(e.message || ''))));

export async function probePc(host: string, port: number, f: typeof fetch = fetch): Promise<boolean> {
  if (!hostOk(host) || !Number.isInteger(port) || port < 1024 || port > 65535) return false;
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 2500);
  try {
    const r = await f(`http://${host}:${port}/hello`, { signal: ctl.signal });
    return r.ok;
  } catch { return false; } finally { clearTimeout(t); }
}

export async function pairWithPc(host: string, port: number, code: string, name: string, f: typeof fetch = fetch): Promise<PcConfig> {
  if (!hostOk(host) || !Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Check the PC address and port.');
  if (!/^\d{6}$/.test(code.replace(/\s/g, ''))) throw new Error('The pairing code is 6 digits.');
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await f(`http://${host}:${port}/pair`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code.replace(/\s/g, ''), name }), signal: ctl.signal });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || typeof j.token !== 'string') throw new Error(j.error || 'The PC refused the pairing.');
    return { host, port, token: j.token };
  } catch (e: any) {
    throw new Error(isAbort(ctl, e)
      ? `No answer from ${host}:${port}. Check that Phone link is on, both devices are on the same Wi-Fi, and Windows Firewall allows port ${port}.`
      : e.message || `Could not reach ${host}:${port}.`);
  }
  finally { clearTimeout(t); }
}

export class Connection {
  private d: Required<Deps>; private pc: PcConfig | null = null; private site: SiteConfig | null = null;
  private ws: any = null; private wsAlive = 0; private wsTries = 0; private pcTimer: any = null; private pingTimer: any = null; private watch: any = null;
  private siteTimer: any = null; private rosterTimer: any = null; private siteDelay = 0; private skew = 0; private running = false;
  private pending = new Map<number, { ok: (v?: any) => void; no: (e: Error) => void; t: any }>(); private seq = 0;
  private listeners = new Set<Listener>(); private pcState: GameState | null = null; private siteState: GameState | null = null; private siteAt = 0;
  status: Status = { pc: 'off', site: 'off', game: 'unknown', keys: false, actions: false, siteError: '', source: 'none' };
  roster: RosterEntry[] = []; wantRoster = false; cachedActions: GameAction[] = [];

  constructor(deps: Deps) { this.d = { now: () => Date.now(), siteEvery: 2000, rosterEvery: 15000, pcPingEvery: 8000, pcStale: 20000, reconnectMax: 10000, requestTimeout: 8000, ...deps }; }
  subscribe(l: Listener): () => void { this.listeners.add(l); return () => this.listeners.delete(l); }
  private emit() { for (const l of this.listeners) l(); }
  /** The state widgets should show: the PC's when it is connected, otherwise the website's. */
  get state(): GameState { if (this.pc && this.status.pc === 'connected' && this.pcState) return this.pcState; if (this.siteState && this.status.site === 'ok') return this.siteState; return {}; }

  configure(pc: PcConfig | null, site: SiteConfig | null) {
    const pcChanged = JSON.stringify(pc) !== JSON.stringify(this.pc), siteChanged = JSON.stringify(site) !== JSON.stringify(this.site);
    this.pc = pc; this.site = site;
    if (this.running) { if (pcChanged) { this.closePc(); this.openPc(); } if (siteChanged) { this.stopSite(); this.startSite(); } }
    this.refresh();
  }
  start() { if (this.running) return; this.running = true; this.openPc(); this.startSite(); this.watch = setInterval(() => this.healthCheck(), 2000); }
  stop() { this.running = false; this.closePc(); this.stopSite(); clearInterval(this.watch); this.watch = null; }
  get active() { return this.running; }
  private refresh() {
    const s = this.status;
    if (!this.pc) { s.pc = 'off'; s.keys = false; s.actions = false; }
    if (!this.site) { s.site = 'off'; s.siteError = ''; }
    s.source = this.pc && s.pc === 'connected' ? 'pc' : this.site && s.site === 'ok' ? 'site' : 'none';
    const st = this.state as any; s.game = s.source === 'pc' ? (this.pcGame || 'unknown') : s.source === 'site' ? (Object.keys(st).length ? 'connected' : 'idle') : 'unknown';
    this.emit();
  }
  private pcGame = '';

  // ---------- PC link ----------
  private openPc() {
    if (!this.running || !this.pc || this.ws) return;
    clearInterval(this.pingTimer); this.status.pc = 'connecting'; this.refresh();
    let ws: any; try { ws = new this.d.WebSocket(`ws://${this.pc.host}:${this.pc.port}/live`); } catch { return this.retryPc(); }
    this.ws = ws; const token = this.pc.token;
    ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', token }));
    ws.onmessage = (e: any) => {
      let m: any; try { m = JSON.parse(String(e.data)); } catch { return; } this.wsAlive = this.d.now();
      if (m.t === 'auth') { if (!m.ok) { this.pc = null; this.closePc(); this.status.pc = 'off'; this.status.siteError = ''; this.refresh(); return; } this.wsTries = 0; this.status.pc = 'connected'; this.status.keys = !!m.keys; this.status.actions = !!m.actions; this.refresh(); }
      else if (m.t === 'state') { this.pcState = m.state && typeof m.state === 'object' ? m.state : {}; this.pcGame = m.status && typeof m.status.game === 'string' ? m.status.game : ''; this.refresh(); }
      else if (m.t === 'ack') { const p = this.pending.get(m.id); if (p) { this.pending.delete(m.id); clearTimeout(p.t); m.ok ? p.ok() : p.no(new Error(m.error || 'Key press failed.')); } }
    };
    ws.onclose = () => { if (this.ws === ws) { this.ws = null; clearInterval(this.pingTimer); this.failPending('Connection to the PC was lost.'); this.status.pc = this.pc ? 'connecting' : 'off'; this.status.keys = false; this.status.actions = false; this.pcState = null; this.refresh(); this.retryPc(); } };
    ws.onerror = () => {};
    this.pingTimer = setInterval(() => { try { ws.readyState === 1 && ws.send(JSON.stringify({ t: 'ping' })); } catch { /* */ } }, this.d.pcPingEvery);
    this.wsAlive = this.d.now();
  }
  private retryPc() { if (!this.running || !this.pc) return; clearTimeout(this.pcTimer); const wait = Math.min(this.d.reconnectMax, 500 * 2 ** Math.min(this.wsTries++, 5)); this.pcTimer = setTimeout(() => this.openPc(), wait); }
  private closePc() { clearTimeout(this.pcTimer); clearInterval(this.pingTimer); const ws = this.ws; this.ws = null; try { ws && (ws.onclose = null, ws.close()); } catch { /* */ } this.failPending('Disconnected.'); this.pcState = null; if (this.pc) this.status.pc = 'connecting'; }
  private healthCheck() { if (this.ws && this.d.now() - this.wsAlive > this.d.pcStale) { const w = this.ws; try { w.close(); } catch { /* */ } } }
  private failPending(msg: string) { for (const [, p] of this.pending) { clearTimeout(p.t); p.no(new Error(msg)); } this.pending.clear(); }

  private sendPc(payload: Record<string, unknown>, timeoutMsg: string): Promise<void> {
    const ws = this.ws;
    if (!ws || this.status.pc !== 'connected') return Promise.reject(new Error('The PC is not connected.'));
    const id = ++this.seq;
    return new Promise<void>((ok, no) => {
      const t = setTimeout(() => { this.pending.delete(id); no(new Error(timeoutMsg)); }, 3000);
      this.pending.set(id, { ok, no, t }); try { ws.send(JSON.stringify({ ...payload, id })); } catch { this.pending.delete(id); clearTimeout(t); no(new Error('The PC is not connected.')); }
    });
  }

  /** Presses keys on the PC. Needs the PC link; rejects with a plain message when it is not there. */
  async press(keys: string[], mode: 'tap' | 'down' | 'up' = 'tap'): Promise<void> {
    if (!this.pc) throw new Error('Pair with your PC in Settings to send keys.');
    if (!this.ws || this.status.pc !== 'connected') throw new Error('The PC is not connected.');
    if (!this.status.keys) throw new Error('Key sending is not available on the PC.');
    return this.sendPc({ t: 'key', keys, mode }, 'The PC did not confirm the key press.');
  }

  /** Triggers a Star Citizen in-game action on the PC. */
  async trigger(action: string, hold = 0): Promise<void> {
    if (!this.pc) throw new Error('Pair with your PC in Settings to send actions.');
    if (!this.ws || this.status.pc !== 'connected') throw new Error('The PC is not connected.');
    if (!this.status.actions) throw new Error('Game actions are not available on this PC app version.');
    return this.sendPc({ t: 'action', action, hold }, 'The PC did not confirm the action.');
  }

  /** Loads the list of triggerable Star Citizen actions from the paired PC. */
  async listActions(force = false): Promise<GameAction[]> {
    if (!force && this.cachedActions.length) return this.cachedActions;
    if (!this.pc) throw new Error('Pair with your PC in Settings first.');
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), this.d.requestTimeout);
    try {
      const r = await this.d.fetch(`http://${this.pc.host}:${this.pc.port}/actions`, { headers: { Authorization: `Bearer ${this.pc.token}` }, signal: ctl.signal });
      const j: any = await r.json().catch(() => ({}));
      if (!r.ok || !Array.isArray(j.actions)) throw new Error(j.error || 'Could not load actions from PC.');
      this.cachedActions = j.actions;
      return this.cachedActions;
    } catch (e: any) {
      throw new Error(isAbort(ctl, e) ? 'The PC did not answer.' : e.message || 'Could not load actions.');
    } finally { clearTimeout(t); }
  }

  // ---------- website ----------
  private startSite() { if (!this.running || !this.site) return; this.siteDelay = this.d.siteEvery; this.siteTick(); this.rosterTick(); }
  private stopSite() { clearTimeout(this.siteTimer); clearTimeout(this.rosterTimer); this.siteTimer = this.rosterTimer = null; this.siteState = null; }
  async call(body: Record<string, unknown>): Promise<any> {
    const cfg = this.site, tok = cfg && parseToken(cfg.token), base = cfg && normalizeSiteUrl(cfg.url);
    if (!cfg || !tok || !base) throw new Error('Set up the website link in Settings.');
    const path = '/api/telemetry/', raw = JSON.stringify({ ...body, app_version: this.d.appVersion });
    const ts = String(Math.floor((this.d.now() + this.skew) / 1000)), nonce = newNonce(this.d.rand);
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), this.d.requestTimeout);
    try {
      const r = await this.d.fetch(base + path, { method: 'POST', signal: ctl.signal, body: raw, headers: { 'Content-Type': 'application/json', 'X-SC-Device': tok.deviceId, 'X-SC-Timestamp': ts, 'X-SC-Nonce': nonce, 'X-SC-Signature': sign(tok.secret, 'POST', path, ts, nonce, raw) } });
      const j: any = await r.json().catch(() => ({}));
      if (r.status === 401 && typeof j.server_time === 'number') { this.skew = j.server_time * 1000 - this.d.now(); const e: any = new Error('Adjusting the clock, retrying.'); e.retry = true; throw e; }
      if (!r.ok) { const e: any = new Error(r.status === 401 ? 'The website rejected the token. Create a new one.' : j.error || 'Website error ' + r.status); e.fatal = r.status === 401; throw e; }
      return j;
    } catch (e: any) { if (isAbort(ctl, e)) throw new Error('The website did not answer.'); throw e; } finally { clearTimeout(t); }
  }
  private async siteTick() {
    if (!this.running || !this.site) return;
    try {
      const j = await this.call({ type: 'my_state' }); this.siteState = j.online && j.state && typeof j.state === 'object' ? j.state : {}; this.siteAt = this.d.now();
      this.status.site = 'ok'; this.status.siteError = ''; this.siteDelay = this.d.siteEvery;
    } catch (e: any) {
      if (e && e.retry) { this.siteDelay = 50; } else { this.status.site = 'error'; this.status.siteError = String(e && e.message || e); this.siteDelay = e && e.fatal ? 60000 : Math.min(30000, (this.siteDelay || this.d.siteEvery) * 2); }
    }
    this.refresh(); clearTimeout(this.siteTimer); if (this.running && this.site) this.siteTimer = setTimeout(() => this.siteTick(), this.siteDelay);
  }
  private async rosterTick() {
    if (!this.running || !this.site) return;
    if (this.wantRoster) {
      try {
        const j = await this.call({ type: 'roster' });
        const mk = (m: any, status: 'game' | 'online'): RosterEntry => ({ name: String(m.name || '?').slice(0, 40), rank: m.rank ? String(m.rank).slice(0, 30) : undefined, ship: m.view && m.view.ship && m.view.ship.name ? String(m.view.ship.name).slice(0, 40) : undefined, status });
        const game = (Array.isArray(j.members) ? j.members : []).map((m: any) => mk(m, 'game')); const web = (Array.isArray(j.web) ? j.web : []).map((m: any) => mk(m, 'online'));
        const names = new Set(game.map((m: RosterEntry) => m.name)); this.roster = [...game, ...web.filter((m: RosterEntry) => !names.has(m.name))].slice(0, 60); this.emit();
      } catch { /* the main tick reports connection problems */ }
    }
    clearTimeout(this.rosterTimer); if (this.running && this.site) this.rosterTimer = setTimeout(() => this.rosterTick(), this.d.rosterEvery);
  }
}
