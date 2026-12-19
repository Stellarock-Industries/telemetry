'use strict';
const fs = require('fs');
const path = require('path');
const { EventEmitter } = require('events');
const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');
const { mapFrame, mapEvents, StateStore } = require('./mapper');
const passphrase = require('./passphrase');

const SERVICE = 'GameTelemetryService';
const MAX_HOLD_MS = 10000;          // the game clamps holds to 10 s
const MIN_TRIGGER_GAP_MS = 250;     // the game rate-limits actions heavily; never send faster than a person can press
const RPC_DEADLINE_MS = 5000;
const EVENT_LOG_MAX = 200;

function listProtos(dir) {
  const out = [];
  (function walk(d) { for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.proto')) out.push(path.relative(dir, p)); } })(dir);
  return out;
}
function findService(root, name = SERVICE) {
  for (const [k, v] of Object.entries(root)) {
    if (k === name && typeof v === 'function' && v.service) return v;
    if (v && typeof v === 'object' && !v.service) { const r = findService(v, name); if (r) return r; }
  }
  return null;
}
/** Loads *.proto files from the schema folder. Returns the generated service constructor. */
function loadSchema(schemaDir) {
  const files = listProtos(schemaDir);
  if (!files.length) throw Object.assign(new Error('No .proto files found in ' + schemaDir), { code: 'NO_SCHEMA' });
  const def = protoLoader.loadSync(files, { keepCase: true, longs: Number, enums: String, defaults: true, oneofs: true, includeDirs: [schemaDir] });
  const Svc = findService(grpc.loadPackageDefinition(def));
  if (!Svc) throw Object.assign(new Error('The schema has no ' + SERVICE + ' service.'), { code: 'NO_SERVICE' });
  return Svc;
}

/** "TRIGGER_GAME_ACTION_STATUS_RATE_LIMITED" -> "rate_limited" */
const statusName = (s) => { const n = String(s || '').replace(/^TRIGGER_GAME_ACTION_STATUS_/, '').toLowerCase(); return n || 'unspecified'; };
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

class GameClient extends EventEmitter {
  /** opts: { schemaDir, address, passphrase } */
  constructor(opts) {
    super();
    this.schemaDir = opts.schemaDir; this.address = opts.address || '127.0.0.1:2942';
    this.pass = passphrase.check(opts.passphrase).value || '';
    this.store = new StateStore(); this.stream = null; this.client = null; this.stopped = true; this.retry = 1000; this.connected = false; this.lastFrame = 0; this.watchdog = null; this.frames = 0;
    this.raw = null; this.contract = null; this.eventLog = []; this.stamps = []; this.actions = null; this.lastTrigger = 0; this.authFailed = false;
  }
  start() {
    this.stopped = false;
    try { this.Svc = loadSchema(this.schemaDir); } catch (e) { this.emit('status', { game: 'schema', text: e.message }); return false; }
    this.connect(); return true;
  }
  stop() { this.stopped = true; clearTimeout(this.timer); clearInterval(this.watchdog); this.retryPending = false; this.teardown(); this.setConnected(false); }
  teardown() { try { this.stream && this.stream.cancel(); } catch { /* */ } try { this.client && this.client.close(); } catch { /* */ } this.stream = null; this.client = null; }
  /** Changes the passphrase and reconnects right away. */
  setPassphrase(p) {
    const c = passphrase.check(p); if (!c.ok) return c;
    this.pass = c.value; this.authFailed = false; this.actions = null;
    if (!this.stopped) { clearTimeout(this.timer); this.retryPending = false; this.retry = 1000; this.teardown(); this.setConnected(false, null, true); this.connect(); }
    return { ok: true };
  }
  hasPassphrase() { return !!this.pass; }
  /** The auth metadata for one call. Every RPC needs it. */
  meta() { const m = new grpc.Metadata(); if (this.pass) m.set('authorization', 'Bearer ' + this.pass); return m; }

  setConnected(v, text, quiet) {
    if (v !== this.connected) { this.connected = v; if (!v) { this.store.reset(); this.raw = null; this.contract = null; } }
    if (!quiet) this.emit('status', { game: v ? 'connected' : 'waiting', text: text || (v ? 'Receiving telemetry' : 'Waiting for Star Citizen…') });
  }
  needPassphrase(text) { this.setConnected(false, null, true); this.emit('status', { game: 'auth', text }); }

  connect() {
    if (this.stopped) return;
    if (!this.pass) { this.teardown(); this.needPassphrase('Enter the game telemetry passphrase in Setup. You can copy it from Options > Comms, FOIP, VR & Head Tracking in the game.'); return; }
    // Cleartext HTTP/2 to the game on this PC only; the address is never user-editable to a remote host here.
    this.client = new this.Svc(this.address, grpc.credentials.createInsecure(), { 'grpc.keepalive_time_ms': 10000 });
    const client = this.client;
    this.client.waitForReady(Date.now() + 3000, (err) => {
      if (this.stopped || client !== this.client) return;
      if (err) return this.scheduleRetry();
      const stream = this.stream = this.client.TelemetryStream({}, this.meta());
      stream.on('data', (frame) => { if (stream === this.stream) this.onFrame(frame); });
      stream.on('error', (e) => { if (stream === this.stream) this.onStreamError(e); });
      stream.on('end', () => { if (stream === this.stream) this.scheduleRetry(); });
    });
    clearInterval(this.watchdog);
    this.watchdog = setInterval(() => { if (this.connected && Date.now() - this.lastFrame > 10000) { this.teardown(); this.setConnected(false); this.scheduleRetry(); } }, 2000);
  }
  onStreamError(e) {
    if (this.stopped || e.code === grpc.status.CANCELLED) return;
    if (e.code === grpc.status.UNAUTHENTICATED) {          // wrong passphrase, or the player made a new one (open streams close with this)
      this.authFailed = true; this.teardown(); this.setConnected(false, null, true);
      this.emit('status', { game: 'auth', text: passphrase.HINT });
      return this.scheduleRetry(30000, true);              // a wrong passphrase will not fix itself: try again slowly, or at once when it is changed
    }
    if (e.code === grpc.status.RESOURCE_EXHAUSTED) return this.scheduleRetry(1500, false, 'Too many wrong passphrases, waiting a moment…');
    if (e.code === grpc.status.UNAVAILABLE && !this.connected) return this.scheduleRetry(3000, false, 'The game has no passphrase yet, or is still starting. Open Options > Comms, FOIP, VR & Head Tracking in the game.');
    this.emit('status', { game: 'waiting', text: 'Stream ended: ' + (e.details || e.message) });
    this.scheduleRetry();
  }
  scheduleRetry(delay, keepStatus, text) {
    if (this.stopped || this.retryPending) return; this.retryPending = true;
    this.teardown();
    if (!keepStatus) { if (this.connected) this.setConnected(false, text); else this.emit('status', { game: 'waiting', text: text || 'Waiting for Star Citizen…' }); }
    else this.setConnected(false, null, true);
    const wait = delay || this.retry;
    this.timer = setTimeout(() => { this.retryPending = false; this.connect(); }, wait);
    if (!delay) this.retry = Math.min(10000, this.retry * 1.5);
  }

  onFrame(frame) {
    const now = Date.now();
    this.lastFrame = now; this.frames++; this.authFailed = false;
    if (!this.connected) { this.retry = 1000; this.setConnected(true); }
    this.keepRaw(frame, now);
    const mapped = mapFrame(frame); const events = mapEvents(frame, mapped.actor && mapped.actor.seat_name);
    const state = this.store.merge(mapped);
    this.emit('state', state); if (events.length) this.emit('events', events);
    this.emit('frame', frame);
    if (this.frames === 1 && process.env.SC_TELEMETRY_DEBUG) this.emit('raw', frame);
  }
  /** Keeps the newest complete frame (every field the game sends), the frame rate, the event log and the tracked contract. */
  keepRaw(frame, now) {
    // The tracked contract is sent in full only once per revision; later frames carry just the revision. Fill the details in from the copy we kept.
    const st = isObj(frame.actor) && isObj(frame.actor.state) ? frame.actor.state : null, tc = st && isObj(st.tracked_contract) ? st.tracked_contract : null;
    if (tc) {
      if (isObj(tc.details)) this.contract = { revision: tc.revision, details: tc.details };
      else if (this.contract && this.contract.revision === tc.revision) { tc.details = this.contract.details; tc.details_cached = true; }
    } else this.contract = null;
    this.raw = frame;
    this.stamps.push(now); while (this.stamps.length && now - this.stamps[0] > 2000) this.stamps.shift();
    const evs = frame.events && Array.isArray(frame.events.events) ? frame.events.events : [];
    for (const e of evs) { this.eventLog.unshift({ t: now, seq: frame.header ? frame.header.sequence : 0, game_time_unix_ms: frame.header ? frame.header.game_time_unix_ms : 0, type: String(e.type || '').replace(/^GAME_EVENT_TYPE_/, '') }); }
    if (this.eventLog.length > EVENT_LOG_MAX) this.eventLog.length = EVENT_LOG_MAX;
  }
  /** Everything the UI needs for the raw telemetry view. */
  snapshot() {
    const hz = this.stamps.length > 1 ? Math.round(((this.stamps.length - 1) * 1000 / (this.stamps[this.stamps.length - 1] - this.stamps[0])) * 10) / 10 : 0;
    return { connected: this.connected, frames: this.frames, hz, ageMs: this.lastFrame ? Date.now() - this.lastFrame : null, frame: this.raw, events: this.eventLog.slice(0, 100) };
  }

  // ---------------------------------------------------------------- commands (unary RPCs)
  unary(method, req) {
    return new Promise((resolve, reject) => {
      if (!this.client || !this.connected) return reject(Object.assign(new Error('Not connected to Star Citizen.'), { local: true }));
      this.client[method](req, this.meta(), { deadline: Date.now() + RPC_DEADLINE_MS }, (err, res) => (err ? reject(err) : resolve(res)));
    });
  }
  rpcError(e) {
    const c = e && e.code, d = (e && (e.details || e.message)) || 'unknown error';
    if (e && e.local) return { code: 'NOT_CONNECTED', error: d };
    if (c === grpc.status.UNAUTHENTICATED) return { code: 'UNAUTHENTICATED', error: passphrase.HINT };
    if (c === grpc.status.RESOURCE_EXHAUSTED) return { code: 'RESOURCE_EXHAUSTED', error: 'The game is rate limiting this app (too many wrong passphrases). Try again in a second.' };
    if (c === grpc.status.UNIMPLEMENTED || c === grpc.status.PERMISSION_DENIED) return { code: grpc.status[c], error: 'The game refused the call. Turn on “Game Telemetry Actions” in the game options (or use the button in the Controls tab), then restart the game. (' + d + ')' };
    if (c === grpc.status.DEADLINE_EXCEEDED) return { code: 'DEADLINE_EXCEEDED', error: 'The game did not answer in time.' };
    return { code: c !== undefined ? (grpc.status[c] || String(c)) : 'ERROR', error: d };
  }
  /** -> { ok, actions:[{action_name, category, holdable}] } */
  async listActions() {
    try {
      const r = await this.unary('ListTriggerableActions', {});
      this.actions = (r.actions || []).map((a) => ({ action_name: String(a.action_name), category: String(a.category || ''), holdable: !!a.holdable })).sort((a, b) => a.category.localeCompare(b.category) || a.action_name.localeCompare(b.action_name));
      return { ok: true, actions: this.actions };
    } catch (e) { return { ok: false, ...this.rpcError(e) }; }
  }
  /**
   * Presses one game action (a tap, or a hold for `holdMs`). Call this only in response to a person's click or key press:
   * the game rate-limits actions and the API terms forbid automating gameplay.
   * -> { ok, status:'ok'|'unknown_action'|'map_inactive'|'rate_limited'|'failed'|'hold_not_allowed'|'filtered'|'unspecified', message }
   */
  async triggerAction(name, holdMs) {
    name = typeof name === 'string' ? name.trim() : '';
    if (!/^[A-Za-z0-9_.\-]{1,100}$/.test(name)) return { ok: false, status: 'unknown_action', message: 'That is not a valid action name.' };
    let hold = Number(holdMs); if (!Number.isFinite(hold) || hold < 0) hold = 0; hold = Math.min(MAX_HOLD_MS, Math.round(hold));
    const known = this.actions && this.actions.find((a) => a.action_name === name);
    if (hold > 0 && known && !known.holdable) return { ok: false, status: 'hold_not_allowed', message: 'This action cannot be held.' };
    if (!this.client || !this.connected) return { ok: false, status: 'error', code: 'NOT_CONNECTED', message: 'Not connected to Star Citizen.' };   // does not use up the rate-limit gap
    const now = Date.now();
    if (now - this.lastTrigger < MIN_TRIGGER_GAP_MS) return { ok: false, status: 'rate_limited', message: 'Too fast. Wait a moment between actions.' };
    this.lastTrigger = now;
    const req = { action_name: name }; if (hold > 0) req.hold_ms = hold;
    try {
      const r = await this.unary('TriggerGameAction', req); const status = statusName(r.status);
      return { ok: status === 'ok', status, message: String(r.message || '') };
    } catch (e) { const x = this.rpcError(e); return { ok: false, status: 'error', code: x.code, message: x.error }; }
  }
}
module.exports = { GameClient, loadSchema, listProtos, MAX_HOLD_MS };
