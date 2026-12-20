'use strict';
/**
 * Phone link: a small server on the home network so the Stellarock Panels phone app can read the live game state
 * and press keys. Off by default. Security model:
 *   - only answers addresses on a private network (192.168.x, 10.x, 172.16-31.x, 100.64.x Tailscale, link-local, loopback)
 *   - pairing needs a 6 digit code shown in this app (5 minutes, 5 wrong guesses and it is void)
 *   - each phone then holds its own random token; only a hash of it is stored here, and it can be revoked
 *   - rejects browser requests (a foreign Origin header) and non-IP Host headers (DNS rebinding)
 *   - key presses only from the fixed table in keys.js, rate limited, optionally only while the game is connected
 */
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const { WebSocketServer } = require('ws');

const DEFAULTS = { enabled: false, port: 47821, requireGame: true, devices: [] };
const PAIR_TTL = 5 * 60 * 1000, PAIR_TRIES = 5, MAX_BODY = 4096, MAX_DEVICES = 8, AUTH_WAIT = 5000, PUSH_MS = 200;
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const eq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function isLanAddress(addr) {
  let a = String(addr || '').replace(/^::ffff:/i, '');
  if (a === '::1' || a === '127.0.0.1') return true;
  if (/^f[cd][0-9a-f]{2}:/i.test(a) || /^fe80:/i.test(a)) return true;          // IPv6 unique-local / link-local
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(a); if (!m) return false;
  const [p, q] = [Number(m[1]), Number(m[2])];
  return p === 10 || (p === 192 && q === 168) || (p === 172 && q >= 16 && q <= 31) || (p === 169 && q === 254) || (p === 100 && q >= 64 && q <= 127) || p === 127;
}
const isLoopback = (addr) => { const a = String(addr || '').replace(/^::ffff:/i, ''); return a === '::1' || a === '127.0.0.1' || /^127\./.test(a); };
const hostOk = (h) => /^(\d{1,3}(\.\d{1,3}){3}|localhost|\[[0-9a-f:]+\])(:\d{1,5})?$/i.test(String(h || ''));
function lanScore(ip) {
  if (/^192\.168\./.test(ip)) return /^192\.168\.56\./.test(ip) ? 4 : 0;   // real home Wi-Fi/LAN first; VirtualBox host-only later
  if (/^10\./.test(ip)) return 1;
  if (/^172\./.test(ip)) return 2;
  if (/^100\./.test(ip)) return 3;
  return 5;
}
function lanUrls(port) {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (i.family === 'IPv4' && !i.internal && isLanAddress(i.address)) out.push(i.address);
  return out.sort((a, b) => lanScore(a) - lanScore(b)).map((ip) => `http://${ip}:${port}`);
}

const BAD_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
/** Reads "actor.vitals.health" from the state object. Plain keys only: no prototype access, no brackets. */
function getPath(obj, p) {
  if (typeof p !== 'string' || !/^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+){0,7}$/.test(p)) return undefined;
  let v = obj;
  for (const k of p.split('.')) { if (BAD_KEYS.has(k) || v === null || typeof v !== 'object' || !Object.prototype.hasOwnProperty.call(v, k)) return undefined; v = v[k]; }
  return v;
}

class RemoteLink extends EventEmitter {
  constructor({ dir, getState = () => ({}), getStatus = () => ({}), keyboard = null, qr = null, trigger = null, listActions = null, now = () => Date.now() }) {
    super(); Object.assign(this, { getState, getStatus, keyboard, qr, trigger, listActions, now });
    this.file = path.join(dir, 'phone-link.json'); this.cfg = { ...DEFAULTS, devices: [] }; this.load();
    this.server = null; this.wss = null; this.pair = null; this.clients = new Set(); this.lastPush = 0; this.timer = null; this.port = 0;
  }
  load() {
    try {
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (typeof j.enabled === 'boolean') this.cfg.enabled = j.enabled;
      if (Number.isInteger(j.port) && j.port >= 1024 && j.port <= 65535) this.cfg.port = j.port;
      if (typeof j.requireGame === 'boolean') this.cfg.requireGame = j.requireGame;
      if (Array.isArray(j.devices)) this.cfg.devices = j.devices.filter((d) => d && /^[a-f0-9]{8}$/.test(d.id) && /^[a-f0-9]{64}$/.test(d.hash)).slice(0, MAX_DEVICES).map((d) => ({ id: d.id, hash: d.hash, name: String(d.name || 'Phone').slice(0, 40), created: Number(d.created) || 0, lastSeen: Number(d.lastSeen) || 0, local: d.local === true }));
    } catch { /* first run */ }
  }
  save() { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.cfg, null, 2), { mode: 0o600 }); }
  view() {
    return { enabled: this.cfg.enabled, running: !!this.server, port: this.port || this.cfg.port, requireGame: this.cfg.requireGame, keysAvailable: !!(this.keyboard && this.keyboard.available), urls: this.server ? lanUrls(this.port) : [],
      devices: this.cfg.devices.map((d) => ({ id: d.id, name: d.name, created: d.created, lastSeen: d.lastSeen, local: !!d.local })), pairing: this.pair && this.pair.exp > this.now() ? { expires: this.pair.exp } : null };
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
      srv.listen(port, '0.0.0.0', () => { srv.removeListener('error', reject); srv.on('error', () => {}); this.server = srv; this.wss = wss; this.port = srv.address().port; this.timer = setInterval(() => this.tick(), 1000); resolve(this.port); });
    });
  }
  async stop() {
    clearInterval(this.timer); this.timer = null;
    for (const c of this.clients) try { c.ws.terminate(); } catch { /* */ }
    this.clients.clear(); this.pair = null;
    if (this.keyboard && this.keyboard.releaseAll) this.keyboard.releaseAll();
    const s = this.server; this.server = null; this.wss = null;
    if (s) await new Promise((r) => { s.close(() => r()); s.closeAllConnections && s.closeAllConnections(); });
  }

  // ---- pairing ----
  async pairStart() {
    if (!this.server) throw new Error('Turn the phone link on first.');
    if (this.cfg.devices.length >= MAX_DEVICES) throw new Error('Remove a paired phone first (limit ' + MAX_DEVICES + ').');
    this.pair = { code: String(crypto.randomInt(0, 1000000)).padStart(6, '0'), exp: this.now() + PAIR_TTL, tries: 0 };
    const urls = lanUrls(this.port), payload = JSON.stringify({ v: 1, h: urls.map((u) => new URL(u).hostname), p: this.port, c: this.pair.code });
    let qr = ''; if (this.qr) { try { qr = await this.qr(payload); } catch { /* */ } }
    return { code: this.pair.code, expires: this.pair.exp, urls, qr };
  }
  pairClaim(code, name) {
    const p = this.pair;
    if (!p || p.exp <= this.now()) { this.pair = null; throw this.err(403, 'No pairing is open. Press "Pair a phone" in the PC app.'); }
    if (!/^\d{6}$/.test(String(code)) || !eq(code, p.code)) { if (++p.tries >= PAIR_TRIES) this.pair = null; throw this.err(403, 'Wrong code.'); }
    this.pair = null;
    const token = crypto.randomBytes(32).toString('hex'), id = crypto.randomBytes(4).toString('hex');
    this.cfg.devices.push({ id, hash: sha(token), name: String(name || 'Phone').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 40) || 'Phone', created: this.now(), lastSeen: this.now() });
    this.save(); this.emit('devices'); return { token, id };
  }
  /**
   * Stream Deck access: one token that only works from this PC (loopback). Creating a new one replaces the old one.
   * The token is returned once; only its hash is kept.
   */
  streamDeckToken() {
    this.cfg.devices = this.cfg.devices.filter((d) => !d.local);
    if (this.cfg.devices.length >= MAX_DEVICES) throw new Error('Remove a paired phone first (limit ' + MAX_DEVICES + ').');
    const token = crypto.randomBytes(32).toString('hex'), id = crypto.randomBytes(4).toString('hex');
    this.cfg.devices.push({ id, hash: sha(token), name: 'Stream Deck', created: this.now(), lastSeen: 0, local: true });
    this.save(); this.emit('devices'); return { token, id, base: 'http://127.0.0.1:' + (this.port || this.cfg.port) };
  }
  revoke(id) {
    const n = this.cfg.devices.length; this.cfg.devices = this.cfg.devices.filter((d) => d.id !== id);
    for (const c of [...this.clients]) if (c.id === id) { try { c.ws.close(4001, 'revoked'); } catch { /* */ } this.clients.delete(c); }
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
  // Browsers always send an Origin of the page that made the request, which is never this server. React Native's socket sends its own address as Origin, so that exact value is fine.
  originOk(req) { const o = req.headers.origin; return o === undefined || o === 'http://' + req.headers.host; }
  preflight(req) { return isLanAddress(req.socket.remoteAddress) && hostOk(req.headers.host); }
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
      if (req.method === 'GET' && url === '/hello') return this.json(res, 200, { app: 'stellarock-telemetry', v: 1, paired: this.cfg.devices.length > 0 });
      if (req.method === 'POST' && url === '/pair') { const b = await this.readJson(req); return this.json(res, 200, { ok: true, ...this.pairClaim(b.code, b.name) }); }
      const dev = this.bearer(req); if (!dev) return this.json(res, 401, { error: 'Not paired.' });
      if (req.method === 'GET' && url === '/state') return this.json(res, 200, { ok: true, state: this.getState() || {}, status: this.getStatus() || {}, t: this.now() });
      if (req.method === 'GET' && url === '/actions') {
        if (!this.listActions) throw this.err(501, 'Game actions are not available.');
        const r = await this.listActions();
        if (!r || !r.ok) throw this.err(409, (r && (r.error || r.message)) || 'Could not load game actions.');
        return this.json(res, 200, { ok: true, actions: r.actions || [] });
      }
      if (dev.local && !isLoopback(req.socket.remoteAddress)) return this.json(res, 403, { error: 'The Stream Deck token only works on this PC.' });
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
        let d = m.t === 'auth' ? this.authToken(m.token) : null; if (d && d.local && !isLoopback(addr)) d = null;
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
module.exports = { RemoteLink, isLanAddress, isLoopback, hostOk, lanUrls, getPath };
