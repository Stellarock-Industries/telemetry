'use strict';
const https = require('https');
const http = require('http');
const { EventEmitter } = require('events');
const { sign, newNonce, parseToken, normalizeSiteUrl } = require('./signing');
const { filterForUpload } = require('./privacy');

const PATH = '/api/telemetry/';
const SERIAL_PATH = '/api/telemetry/serial/';
const AUTH_PATH = '/api/telemetry/auth/';

/** Plain HTTPS POST with a hard timeout and response cap. TLS certificates are always verified. */
function httpPost(origin, headers, body, timeoutMs = 8000, pathOverride = PATH) {
  return new Promise((resolve, reject) => {
    const u = new URL(origin + pathOverride);
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request({ method: 'POST', hostname: u.hostname, port: u.port || undefined, path: u.pathname, headers: { ...headers, 'Content-Length': Buffer.byteLength(body), 'User-Agent': 'StellarockTelemetry' }, timeout: timeoutMs }, (res) => {
      const chunks = []; let n = 0;
      res.on('data', (c) => { n += c.length; if (n > 65536) { req.destroy(new Error('response too large')); return; } chunks.push(c); });
      res.on('end', () => { let json = {}; try { json = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); } catch { /* not json */ } resolve({ status: res.statusCode, json, headers: res.headers }); });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end(body);
  });
}

async function verifySerial(origin, serialKey, post = httpPost) {
  const cleanOrigin = normalizeSiteUrl(origin);
  if (!cleanOrigin) return { ok: false, error: 'Site address must be https://…' };
  const key = String(serialKey || '').trim().toUpperCase();
  if (!key) return { ok: false, error: 'Enter a serial key.' };
  const raw = JSON.stringify({ serial_key: key });
  const r = await post(cleanOrigin, { 'Content-Type': 'application/json' }, raw, 8000, SERIAL_PATH);
  if (r.status === 200 && r.json && r.json.ok) return { ok: true };
  return { ok: false, error: (r.json && r.json.error) || ('HTTP ' + r.status) };
}

async function startAuth(origin, serialKey = '', deviceName = 'Desktop App', post = httpPost) {
  const cleanOrigin = normalizeSiteUrl(origin);
  if (!cleanOrigin) return { ok: false, error: 'Site address must be https://…' };
  const payload = { action: 'start', device_name: String(deviceName || 'Desktop App').slice(0, 60) };
  if (serialKey) payload.serial_key = String(serialKey).trim().toUpperCase();
  const r = await post(cleanOrigin, { 'Content-Type': 'application/json' }, JSON.stringify(payload), 8000, AUTH_PATH);
  if (r.status === 200 && r.json && r.json.ok) return r.json;
  return { ok: false, serialRequired: !!(r.json && r.json.serial_required), error: (r.json && r.json.error) || ('HTTP ' + r.status) };
}

async function pollAuth(origin, authId, pollSecret, serialKey = '', post = httpPost) {
  const cleanOrigin = normalizeSiteUrl(origin);
  if (!cleanOrigin) return { ok: false, error: 'Site address must be https://…' };
  const payload = { action: 'poll', auth_id: authId, poll_secret: pollSecret };
  if (serialKey) payload.serial_key = String(serialKey).trim().toUpperCase();
  const r = await post(cleanOrigin, { 'Content-Type': 'application/json' }, JSON.stringify(payload), 8000, AUTH_PATH);
  if (r.status === 200 && r.json && r.json.ok) return r.json;
  return { ok: false, status: (r.json && r.json.status) || '', serialRequired: !!(r.json && r.json.serial_required), error: (r.json && r.json.error) || ('HTTP ' + r.status) };
}

async function cancelAuth(origin, authId, pollSecret, post = httpPost) {
  const cleanOrigin = normalizeSiteUrl(origin);
  if (!cleanOrigin || !authId || !pollSecret) return { ok: false };
  try {
    await post(cleanOrigin, { 'Content-Type': 'application/json' }, JSON.stringify({ action: 'cancel', auth_id: authId, poll_secret: pollSecret }), 4000, AUTH_PATH);
  } catch { /* best effort */ }
  return { ok: true };
}

class Uploader extends EventEmitter {
  /** opts.getConfig() -> { siteUrl, token, mode }  |  opts.post (test hook) | opts.appVersion */
  constructor(opts) {
    super();
    this.getConfig = opts.getConfig; this.post = opts.post || httpPost; this.appVersion = opts.appVersion || '1.0.0';
    this.minInterval = opts.minInterval || 1000; this.heartbeat = opts.heartbeat || 15000;
    this.state = null; this.lastSent = ''; this.lastSentAt = 0; this.events = []; this.prefs = null;
    this.timer = null; this.backoff = 0; this.nextAt = 0; this.busy = false; this.fatal = null; this.gameUp = false; this.wentOffline = true; this.lastPing = 0; this.pingEvery = opts.pingEvery || 30000; this.closing = false;
  }
  start() { if (!this.timer) this.timer = setInterval(() => this.tick().catch(() => {}), 250); }
  stop() { clearInterval(this.timer); this.timer = null; }
  setState(s) { this.state = s; }
  setGameUp(up) { this.gameUp = up; }
  pushEvents(evts) { this.events.push(...evts); if (this.events.length > 100) this.events.splice(0, this.events.length - 100); }
  clearFatal() { this.fatal = null; this.backoff = 0; this.nextAt = 0; }

  async request(body) {
    const cfg = this.getConfig(); const origin = normalizeSiteUrl(cfg.siteUrl); const tok = parseToken(cfg.token);
    if (!origin) throw Object.assign(new Error('Site address must be https://…'), { fatal: true });
    if (!tok) throw Object.assign(new Error('Device token is missing or malformed.'), { fatal: true });
    const payload = cfg.serialKey !== undefined ? { ...body, client: 'desktop', serial_key: cfg.serialKey || '' } : body;
    const raw = JSON.stringify(payload), ts = String(Math.floor(Date.now() / 1000)), nonce = newNonce();
    const sig = sign(tok.secret, 'POST', PATH, ts, nonce, raw);
    return this.post(origin, { 'Content-Type': 'application/json', 'X-SC-Device': tok.deviceId, 'X-SC-Timestamp': ts, 'X-SC-Nonce': nonce, 'X-SC-Signature': sig }, raw);
  }
  async send(body) {
    const r = await this.request(body);
    if (r.json && r.json.update) this.emit('update-info', r.json.update);
    if (r.status === 200 && r.json && typeof r.json.site_url === 'string') this.emit('site-url', r.json.site_url);   // the site's own address: lets the app follow a move to a new domain
    if (r.status === 200 && r.json && r.json.me && r.json.me.name) { this.me = r.json.me; this.emit('me', this.me); }   // rank, permissions, division, teams - always read from the site     // newest / oldest-allowed version, from the site
    if (r.status === 200 && r.json && r.json.med) this.emit('med', r.json.med);                    // medics: open alerts ride along with every upload
    if (r.status === 200 && r.json && Array.isArray(r.json.team_invites)) this.emit('team-invites', r.json.team_invites);
    if (r.status === 200 && r.json && Array.isArray(r.json.team_requests)) this.emit('team-requests', r.json.team_requests);
    if (r.status === 200) { if (typeof r.json.online_only === 'boolean') this.emit('online-only', r.json.online_only); if (typeof r.json.seasonal_themes === 'boolean') this.emit('seasonal-themes', r.json.seasonal_themes); if (r.json.prefs) { this.prefs = r.json.prefs; this.emit('prefs', this.prefs); } this.backoff = 0; return r.json; }
    const err = new Error(r.json.error || ('HTTP ' + r.status)); err.status = r.status; err.json = r.json;
    if (r.status === 403 && r.json && r.json.serial_required) { err.fatal = true; err.serialRequired = true; this.emit('serial-required', err.message); }
    if (r.status === 403 && r.json && r.json.permission_denied) { err.fatal = true; err.permissionDenied = true; this.emit('permission-denied', err.message); }
    if (r.status === 401 || r.status === 426) err.fatal = true;            // 426 = this version is too old for the site
    if (r.status === 429) err.retryAfter = Number(r.headers['retry-after']) || 10;
    throw err;
  }
  /** Used by the settings screen: verifies the token and returns the member's name + sharing rules. */
  async hello() { return this.send({ type: 'hello', app_version: this.appVersion }); }
  /** Online members as this member is allowed to see them (the site applies every member's sharing rules). */
  async roster() { return this.send({ type: 'roster', app_version: this.appVersion }); }
  async chatChannels() { return this.send({ type: 'chat_channels', app_version: this.appVersion }); }
  async chatFetch(channel, after) { return this.send({ type: 'chat_fetch', channel, after: after || 0, app_version: this.appVersion }); }
  async chatSend(channel, body) { return this.send({ type: 'chat_send', channel, body, app_version: this.appVersion }); }
  async medStatus() { return this.send({ type: 'med_status', app_version: this.appVersion }); }
  async medRequest(note, location) {
    const body = { type: 'med_request', note, app_version: this.appVersion };
    if (location && typeof location === 'string' && location.trim()) body.location = location.trim().slice(0, 200);
    return this.send(body);
  }
  async medAct(action, id) { return this.send({ type: 'med_act', action, id, app_version: this.appVersion }); }
  // Temporary teams (linked with temp voice channels)
  async teamList() { return this.send({ type: 'team_list', app_version: this.appVersion }); }
  async teamCreate(name, activity) { return this.send({ type: 'team_create', name, activity, app_version: this.appVersion }); }
  async teamInvite(teamId, userId) { return this.send({ type: 'team_invite', team_id: teamId, user: userId, app_version: this.appVersion }); }
  async teamAccept(teamId) { return this.send({ type: 'team_accept', team_id: teamId, app_version: this.appVersion }); }
  async teamDecline(teamId) { return this.send({ type: 'team_decline', team_id: teamId, app_version: this.appVersion }); }
  async teamRequest(teamId) { return this.send({ type: 'team_request', team_id: teamId, app_version: this.appVersion }); }
  async teamApprove(teamId, userId) { return this.send({ type: 'team_approve', team_id: teamId, user: userId, app_version: this.appVersion }); }
  async teamDeny(teamId, userId) { return this.send({ type: 'team_deny', team_id: teamId, user: userId, app_version: this.appVersion }); }
  async teamRemove(teamId, userId) { return this.send({ type: 'team_remove', team_id: teamId, user: userId, app_version: this.appVersion }); }
  async teamLeave(teamId) { return this.send({ type: 'team_leave', team_id: teamId, app_version: this.appVersion }); }
  // Voice rooms (LiveKit). The site decides who may join and hands back a short-lived token.
  async voiceRooms() { return this.send({ type: 'voice_rooms', app_version: this.appVersion }); }
  async voiceJoin(room) { return this.send({ type: 'voice_join', room, app_version: this.appVersion }); }
  async voiceMessages(room, after) { return this.send({ type: 'voice_messages', room, after: after || 0, app_version: this.appVersion }); }
  async voiceSend(room, body) { return this.send({ type: 'voice_send', room, body, app_version: this.appVersion }); }
  async voiceManage(action, params) { return this.send({ ...params, type: 'voice_manage', action, app_version: this.appVersion }); }
  async voiceAuto(key, name) { return this.send({ type: 'voice_auto', key, name, app_version: this.appVersion }); }
  /** The app is closing: the site shows this member as Offline straight away (best effort). */
  async goodbye() { this.closing = true; return this.send({ type: 'goodbye', app_version: this.appVersion }); }
  async setPrefs(prefs) { return this.send({ type: 'prefs', prefs, app_version: this.appVersion }); }

  async tick() {
    if (this.busy || this.fatal || Date.now() < this.nextAt) return;
    const cfg = this.getConfig(); if (!cfg.siteUrl || !cfg.token) return;
    if (!this.gameUp) {                                                   // game closed -> tell the site once
      if (!this.wentOffline) { this.busy = true; try { await this.send({ type: 'offline' }); this.wentOffline = true; this.lastSent = ''; this.lastPing = Date.now(); this.emit('status', { ok: true, text: 'Online. Waiting for the game' }); } catch (e) { this.fail(e); } finally { this.busy = false; } }
      if (this.wentOffline && !this.closing && Date.now() - this.lastPing >= this.pingEvery) {     // app open, no game: tell the site we are Online
        this.busy = true; this.lastPing = Date.now();
        try { await this.send({ type: 'ping', app_version: this.appVersion }); this.emit('status', { ok: true, text: 'Online. Waiting for the game' }); } catch (e) { this.fail(e); } finally { this.busy = false; }
      }
      return;
    }
    if (!this.state) return;
    if (!this.prefs) { try { this.busy = true; await this.hello(); } catch (e) { this.fail(e); return; } finally { this.busy = false; } }
    const payload = filterForUpload(this.state, this.prefs, cfg.mode);
    if (payload === null) { this.emit('status', { ok: true, text: 'Online status hidden. Nothing is being sent' }); return; }
    const key = JSON.stringify(payload), now = Date.now();
    const changed = key !== this.lastSent;
    if (!(changed && now - this.lastSentAt >= this.minInterval) && !(now - this.lastSentAt >= this.heartbeat) && !(this.events.length && now - this.lastSentAt >= this.minInterval)) return;
    const evts = this.events.splice(0, 20);
    this.busy = true;
    try {
      await this.send({ type: 'state', app_version: this.appVersion, ...payload, events: evts });
      this.lastSent = key; this.lastSentAt = Date.now(); this.wentOffline = false;
      this.emit('status', { ok: true, text: 'Connected. Last upload ' + new Date().toLocaleTimeString() });
    } catch (e) { this.events.unshift(...evts); this.fail(e); }
    finally { this.busy = false; }
  }
  fail(e) {
    if (e.fatal) { this.fatal = e; this.emit('status', { ok: false, fatal: true, text: e.status === 401 ? ((e.json && e.json.server_time) || /suspended/i.test(e.message) ? e.message : 'Rejected by the site. The token was revoked or is wrong. Create a new one.') : e.message }); return; }
    this.backoff = e.retryAfter ? e.retryAfter * 1000 : Math.min(30000, this.backoff ? this.backoff * 2 : 2000);
    this.nextAt = Date.now() + this.backoff;
    this.emit('status', { ok: false, text: 'Upload failed (' + (e.message || 'network') + '). Retrying in ' + Math.round(this.backoff / 1000) + ' s' });
  }
}
module.exports = { Uploader, httpPost, verifySerial, startAuth, pollAuth, cancelAuth, PATH, SERIAL_PATH, AUTH_PATH };
