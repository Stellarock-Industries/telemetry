'use strict';
/**
 * Local Stream Deck server: a loopback-only HTTP + WebSocket server so Elgato Stream Deck on this PC can read the
 * live game state, send game actions, and press keys. Off by default. Security model:
 *   - only binds to 127.0.0.1 and only answers loopback addresses (127.x, ::1)
 *   - requires a random Bearer token; only a SHA-256 hash of it is stored on disk, and it can be revoked
 *   - rejects browser requests (any Origin header not matching this host) and non-IP/localhost Host headers (DNS rebinding)
 *   - key presses only from the fixed table in keys.js, rate limited, optionally only while the game is connected
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { WebSocketServer } = require('ws');

const DEFAULTS = { enabled: false, port: 47821, requireGame: true, devices: [] };
const MAX_BODY = 4096, AUTH_WAIT = 5000, PUSH_MS = 200;
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

const isLoopback = (addr) => { const a = String(addr || '').replace(/^::ffff:/i, ''); return a === '::1' || a === '127.0.0.1' || /^127\./.test(a); };
const hostOk = (h) => /^(\d{1,3}(\.\d{1,3}){3}|localhost|\[[0-9a-f:]+\])(:\d{1,5})?$/i.test(String(h || ''));

const BAD_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
/** Reads "actor.vitals.health" from the state object. Plain keys only: no prototype access, no brackets. */
function getPath(obj, p) {
  if (typeof p !== 'string' || !/^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+){0,7}$/.test(p)) return undefined;
  let v = obj;
  for (const k of p.split('.')) { if (BAD_KEYS.has(k) || v === null || typeof v !== 'object' || !Object.prototype.hasOwnProperty.call(v, k)) return undefined; v = v[k]; }
  return v;
}

class RemoteLink extends EventEmitter {
  constructor({ dir, getState = () => ({}), getStatus = () => ({}), keyboard = null, trigger = null, listActions = null, now = () => Date.now() }) {
    super(); Object.assign(this, { getState, getStatus, keyboard, trigger, listActions, now });
    this.file = path.join(dir, 'streamdeck.json');
    this.legacyFile = path.join(dir, 'phone-link.json');
    this.cfg = { ...DEFAULTS, devices: [] }; this.load();
    this.server = null; this.wss = null; this.clients = new Set(); this.lastPush = 0; this.timer = null; this.port = 0;
  }
  load() {
    try {
      const src = fs.existsSync(this.file) ? this.file : (fs.existsSync(this.legacyFile) ? this.legacyFile : '');
      if (!src) return;
      const j = JSON.parse(fs.readFileSync(src, 'utf8'));
      if (typeof j.enabled === 'boolean') this.cfg.enabled = j.enabled;
      if (Number.isInteger(j.port) && j.port >= 1024 && j.port <= 65535) this.cfg.port = j.port;
      if (typeof j.requireGame === 'boolean') this.cfg.requireGame = j.requireGame;
      if (Array.isArray(j.devices)) {
        this.cfg.devices = j.devices
          .filter((d) => d && d.local === true && /^[a-f0-9]{8}$/.test(d.id) && /^[a-f0-9]{64}$/.test(d.hash))
          .slice(0, 1)
          .map((d) => ({ id: d.id, hash: d.hash, name: 'Stream Deck', created: Number(d.created) || 0, lastSeen: Number(d.lastSeen) || 0, local: true }));
      }
    } catch { /* first run */ }
  }
  save() { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.cfg, null, 2), { mode: 0o600 }); }
  view() {
    const port = this.port || this.cfg.port;
    return {
      enabled: this.cfg.enabled,
      running: !!this.server,
      port,
      base: 'http://127.0.0.1:' + port,
      requireGame: this.cfg.requireGame,
      keysAvailable: !!(this.keyboard && this.keyboard.available),
      devices: this.cfg.devices.map((d) => ({ id: d.id, name: d.name, created: d.created, lastSeen: d.lastSeen, local: true })),
    };
  }
  async configure(patch = {}) {
    if (typeof patch.requireGame === 'boolean') this.cfg.requireGame = patch.requireGame;
    if (patch.port !== undefined) { const p = Number(patch.port); if (!Number.isInteger(p) || p < 1024 || p > 65535) throw new Error('Port must be between 1024 and 65535.'); this.cfg.port = p; }
    const was = !!this.server;
    if (typeof patch.enabled === 'boolean') this.cfg.enabled = patch.enabled;
    this.save();
    if (was && (patch.enabled === false || patch.port !== undefined)) await this.stop();
    if (this.cfg.enabled && !this.server) await this.start();
    return this.view();
  }
  start(port = this.cfg.port) {
    if (this.server) return Promise.resolve(this.port);
    return new Promise((resolve, reject) => {
      const srv = http.createServer((req, res) => this.onHttp(req, res).catch(() => this.json(res, 500, { error: 'Server error.' })));
      srv.headersTimeout = 10000; srv.requestTimeout = 15000; srv.maxHeadersCount = 40;
      const wss = new WebSocketServer({ noServer: true, maxPayload: 2048 });
      srv.on('upgrade', (req, sock, head) => {
        if (!this.preflight(req) || !this.originOk(req) || (req.url || '').split('?')[0] !== '/live') { sock.destroy(); return; }
        wss.handleUpgrade(req, sock, head, (ws) => this.onSocket(ws, req.socket.remoteAddress));
      });
      srv.once('error', reject);
      srv.listen(port, '127.0.0.1', () => { srv.removeListener('error', reject); srv.on('error', () => {}); this.server = srv; this.wss = wss; this.port = srv.address().port; this.timer = setInterval(() => this.tick(), 1000); resolve(this.port); });
    });
  }
  async stop() {
    clearInterval(this.timer); this.timer = null;
    for (const c of this.clients) try { c.ws.terminate(); } catch { /* */ }
    this.clients.clear();
    if (this.keyboard && this.keyboard.releaseAll) this.keyboard.releaseAll();
    const s = this.server; this.server = null; this.wss = null;
    if (s) await new Promise((r) => { s.close(() => r()); s.closeAllConnections && s.closeAllConnections(); });
  }

  /**
   * Stream Deck access: one token that only works from this PC (loopback). Creating a new one replaces the old one.
   * The token is returned once; only its hash is kept.
   */
  streamDeckToken() {
    const token = crypto.randomBytes(32).toString('hex'), id = crypto.randomBytes(4).toString('hex');
    this.cfg.devices = [{ id, hash: sha(token), name: 'Stream Deck', created: this.now(), lastSeen: 0, local: true }];
    this.save(); this.emit('devices'); return { token, id, base: 'http://127.0.0.1:' + (this.port || this.cfg.port) };
  }
  revoke(id) {
    const n = this.cfg.devices.length;
    this.cfg.devices = id ? this.cfg.devices.filter((d) => d.id !== id) : [];
    for (const c of [...this.clients]) if (!id || c.id === id) { try { c.ws.close(4001, 'revoked'); } catch { /* */ } this.clients.delete(c); }
    if (n !== this.cfg.devices.length) { this.save(); this.emit('devices'); }
    return this.view();
  }
  authToken(tok) {
    if (typeof tok !== 'string' || !/^[a-f0-9]{64}$/.test(tok)) return null;
    const h = sha(tok); let hit = null;
    for (const d of this.cfg.devices) if (eq(d.hash, h)) hit = d;
    if (hit && this.now() - hit.lastSeen > 60000) { hit.lastSeen = this.now(); this.save(); }
    return hit;
  }

  // ---- http ----
  err(status, message) { const e = new Error(message); e.status = status; return e; }
  json(res, code, body) { const s = JSON.stringify(body); res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Length': Buffer.byteLength(s) }); res.end(s); }
  originOk(req) { const o = req.headers.origin; return o === undefined || o === 'http://' + req.headers.host; }
  preflight(req) { return isLoopback(req.socket.remoteAddress) && hostOk(req.headers.host); }
  readJson(req) {
    return new Promise((resolve, reject) => {
      if (!/^application\/json/i.test(req.headers['content-type'] || '')) return reject(this.err(415, 'JSON only.'));
      let n = 0; const parts = [];
      req.on('data', (c) => { n += c.length; if (n > MAX_BODY) reject(this.err(413, 'Too large.')); else if (n <= MAX_BODY) parts.push(c); });
      req.on('end', () => { try { const j = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}'); j && typeof j === 'object' && !Array.isArray(j) ? resolve(j) : reject(this.err(400, 'Bad JSON.')); } catch { reject(this.err(400, 'Bad JSON.')); } });
      req.on('error', () => reject(this.err(400, 'Bad request.')));
    });
  }
  bearer(req) { const m = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || ''); return m ? this.authToken(m[1]) : null; }
  async doKey(keys, mode) {
    if (!this.keyboard) throw this.err(501, 'Key sending is not available.');
    if (this.cfg.requireGame && (this.getStatus() || {}).game !== 'connected') throw this.err(409, 'Star Citizen is not connected, so keys are not sent.');
    try { await this.keyboard.press(keys, mode); } catch (e) { throw this.err(/Too many/.test(e.message) ? 429 : 400, e.message); }
  }
  async doAction(name, holdMs) {
    if (!this.trigger) throw this.err(501, 'Game actions are not available.');
    if (this.cfg.requireGame && (this.getStatus() || {}).game !== 'connected') throw this.err(409, 'Star Citizen is not connected, so actions are not sent.');
    const action = typeof name === 'string' ? name : '', hold = Number(holdMs) || 0;
    if (!/^[A-Za-z0-9_.\-]{1,100}$/.test(action)) throw this.err(400, 'Bad action name.');
    return this.trigger(action, hold);
  }
  async onHttp(req, res) {
    try {
      if (!this.preflight(req) || !this.originOk(req)) return this.json(res, 403, { error: 'Not allowed.' });
      const url = (req.url || '/').split('?')[0];
      if (req.method === 'GET' && url === '/hello') return this.json(res, 200, { app: 'stellarock-telemetry', v: 1, configured: this.cfg.devices.length > 0 });
      const dev = this.bearer(req); if (!dev) return this.json(res, 401, { error: 'Unauthorized.' });
      if (req.method === 'GET' && url === '/state') return this.json(res, 200, { ok: true, state: this.getState() || {}, status: this.getStatus() || {}, t: this.now() });
      if (req.method === 'GET' && url === '/actions') {
        if (!this.listActions) throw this.err(501, 'Game actions are not available.');
        const r = await this.listActions();
        if (!r || !r.ok) throw this.err(409, (r && (r.error || r.message)) || 'Could not load game actions.');
        return this.json(res, 200, { ok: true, actions: r.actions || [] });
      }
      if (req.method === 'GET' && url === '/value') {
        const q = new URL(req.url, 'http://x').searchParams, v = getPath(this.getState() || {}, q.get('path'));
        if (v === undefined || (v !== null && typeof v === 'object')) return this.json(res, 404, { error: 'No such value.' });
        if (q.get('format') === 'text') { const t = String(v); res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Length': Buffer.byteLength(t) }); return res.end(t); }
        return this.json(res, 200, { ok: true, value: v });
      }
      if (req.method === 'POST' && url === '/action') {
        const b = await this.readJson(req), r = await this.doAction(b.action, b.hold);
        return this.json(res, r && r.status === 'ok' ? 200 : 409, { ok: !!(r && r.status === 'ok'), status: r && r.status, message: r && r.message });
      }
      if (req.method === 'POST' && url === '/key') { const b = await this.readJson(req); await this.doKey(b.keys, b.mode || 'tap'); return this.json(res, 200, { ok: true }); }
      return this.json(res, 404, { error: 'Not found.' });
    } catch (e) {
      if (e.status === 413) { res.setHeader('Connection', 'close'); res.once('finish', () => req.socket.destroy()); }   // stop reading an oversized upload once we have answered
      return this.json(res, e.status || 500, { error: e.status ? e.message : 'Server error.' });
    }
  }

  // ---- live socket ----
  onSocket(ws, addr) {
    const c = { ws, id: '', authed: false, last: '' };
    const kill = setTimeout(() => { if (!c.authed) ws.close(4000, 'auth timeout'); }, AUTH_WAIT);
    const send = (o) => { try { ws.send(JSON.stringify(o)); } catch { /* */ } };
    ws.on('message', async (raw) => {
      let m; try { m = JSON.parse(raw.toString('utf8')); } catch { return; } if (!m || typeof m !== 'object') return;
      if (!c.authed) {
        let d = m.t === 'auth' ? this.authToken(m.token) : null; if (d && !isLoopback(addr)) d = null;
        if (!d) { send({ t: 'auth', ok: false }); return ws.close(4001, 'unauthorized'); }
        c.authed = true; c.id = d.id; clearTimeout(kill); this.clients.add(c); send({ t: 'auth', ok: true, keys: !!(this.keyboard && this.keyboard.available), actions: !!this.trigger }); this.push(c, true); return;
      }
      if (m.t === 'ping') return send({ t: 'pong' });
      if (m.t === 'key') { try { await this.doKey(m.keys, m.mode || 'tap'); send({ t: 'ack', id: m.id, ok: true }); } catch (e) { send({ t: 'ack', id: m.id, ok: false, error: e.message }); } }
      if (m.t === 'action') { try { const r = await this.doAction(m.action, m.hold); send({ t: 'ack', id: m.id, ok: !!(r && r.status === 'ok'), status: r && r.status, error: r && r.status !== 'ok' ? (r.message || 'Action failed.') : undefined }); } catch (e) { send({ t: 'ack', id: m.id, ok: false, error: e.message }); } }
    });
    ws.on('close', () => { clearTimeout(kill); this.clients.delete(c); if (!this.hasLive() && this.keyboard && this.keyboard.releaseAll) this.keyboard.releaseAll(); });
    ws.on('error', () => {});
  }
  hasLive() { return this.clients.size > 0; }
  push(c, force) {
    const body = JSON.stringify({ t: 'state', state: this.getState() || {}, status: this.getStatus() || {} });
    if (force || body !== c.last) { c.last = body; try { c.ws.send(body); } catch { /* */ } }
  }
  /** Called when the game state or status changes. */
  notify() { if (!this.clients.size) return; const t = this.now(); if (t - this.lastPush < PUSH_MS) return; this.lastPush = t; for (const c of this.clients) this.push(c, false); }
  tick() { for (const c of this.clients) this.push(c, false); }
}
module.exports = { RemoteLink, isLoopback, hostOk, getPath };
