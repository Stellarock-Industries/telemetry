// Talks to the REAL phone-link server from the PC app (telemetry-app/src/remote.js) and a stand-in for the website's signing rules.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import http from 'node:http'; import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { Connection, pairWithPc } from '../src/core/connection';
import { KEY_NAMES } from '../src/core/keys';
import { sign } from '../src/core/signing';

const pcDir = path.resolve(__dirname, '../../telemetry-app');
const have = fs.existsSync(path.join(pcDir, 'src/remote.js')) && fs.existsSync(path.join(pcDir, 'node_modules/ws'));
const req = createRequire(path.join(pcDir, 'package.json'));
const WS: any = typeof WebSocket !== 'undefined' ? WebSocket : (have ? req('ws') : undefined);
const rand = (n: number) => crypto.randomBytes(n);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (f: () => boolean, ms = 3000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) throw new Error('timed out'); await sleep(10); } };

test('key names match the PC app exactly', { skip: !have }, () => {
  const { knownKeys } = req('./src/keys'); assert.deepEqual([...KEY_NAMES].sort(), [...knownKeys()].sort());
});

test('pair, stream state, press keys, survive a revoke (real PC server)', { skip: !have }, async () => {
  const { RemoteLink } = req('./src/remote'); const { Keyboard } = req('./src/keys');
  const sent: any[] = []; const actCalls: any[] = []; let state: any = { ship: { name: 'Cutlass', hull: 90, flight: { speed: 210 } } }; let status: any = { game: 'connected' };
  const link = new RemoteLink({
    dir: fs.mkdtempSync(path.join(os.tmpdir(), 'pl-')), getState: () => state, getStatus: () => status,
    keyboard: new Keyboard({ backend: { available: true, send: (e: any) => sent.push(e) }, sleep: async () => {} }),
    trigger: async (name: string, hold: number) => { actCalls.push([name, hold]); return { status: 'ok' }; },
    listActions: async () => ({ ok: true, actions: [{ action_name: 'v_toggle_landing_system', category: 'Vehicle', holdable: false }] }),
  });
  const port: number = await link.start(0);
  try {
    await assert.rejects(() => pairWithPc('127.0.0.1', port, '123456', 'Test phone'), /pairing|Wrong|No pairing/i);
    const p = await link.pairStart();
    await assert.rejects(() => pairWithPc('127.0.0.1', port, 'abc', 'x'), /6 digits/);
    const cfg = await pairWithPc('127.0.0.1', port, p.code.slice(0, 3) + ' ' + p.code.slice(3), 'Test <phone>');
    assert.match(cfg.token, /^[a-f0-9]{64}$/);

    const c = new Connection({ fetch, WebSocket: WS, rand, appVersion: 'test', pcPingEvery: 100, reconnectMax: 100 });
    c.configure(cfg, null); c.start();
    await until(() => c.status.pc === 'connected' && c.status.keys && c.status.actions);
    await until(() => (c.state as any).ship?.hull === 90);
    assert.equal(c.status.source, 'pc'); assert.equal(c.status.game, 'connected');
    state = { ship: { name: 'Cutlass', hull: 41 } }; link.notify(); await until(() => (c.state as any).ship?.hull === 41);

    await c.press(['lctrl', 'g']); assert.ok(sent.length >= 2);
    await c.trigger('v_toggle_landing_system', 300); assert.deepEqual(actCalls, [['v_toggle_landing_system', 300]]);
    const listed = await c.listActions(); assert.equal(listed.length, 1); assert.equal(listed[0].action_name, 'v_toggle_landing_system');
    await assert.rejects(() => c.press(['nope'] as any), /Unknown key/);
    status = { game: 'idle' }; await assert.rejects(() => c.press(['g']), /not connected/);   // PC refuses while the game is down
    status = { game: 'connected' };

    // the PC goes away and comes back: the app reconnects by itself
    await link.stop(); await until(() => c.status.pc !== 'connected'); assert.equal(c.status.keys, false);
    await assert.rejects(() => c.press(['g']), /not connected/);
    await link.start(port); await until(() => c.status.pc === 'connected', 5000);

    // revoked: the app drops the pairing instead of retrying forever
    link.revoke(link.view().devices[0].id); await until(() => c.status.pc === 'off', 5000);
    c.stop();
  } finally { await link.stop(); }
});

test('website source: signed my_state requests the PHP rules would accept, clock skew and bad tokens handled', async () => {
  const secret = 'ab'.repeat(24), token = `sctd1.7.${secret}`; const seen = new Set<string>(); const log: string[] = []; let skewServer = 0, rejectAll = false;
  const srv = http.createServer((rq, rs) => {
    const chunks: Buffer[] = []; rq.on('data', (d) => chunks.push(d)); rq.on('end', () => {
      const raw = Buffer.concat(chunks).toString(); const h = rq.headers; const out = (code: number, o: any) => { rs.writeHead(code, { 'Content-Type': 'application/json' }); rs.end(JSON.stringify(o)); };
      const ts = String(h['x-sc-timestamp']), nonce = String(h['x-sc-nonce']);
      if (rejectAll) return out(401, { error: 'Authentication failed.' });
      if (h['x-sc-device'] !== '7' || h['x-sc-signature'] !== sign(secret, 'POST', rq.url!, ts, nonce, raw)) return out(401, { error: 'Authentication failed.' });
      if (Math.abs(Date.now() / 1000 + skewServer - Number(ts)) > 300) return out(401, { error: 'Clock skew too large.', server_time: Math.floor(Date.now() / 1000 + skewServer) });
      if (seen.has(nonce)) return out(409, { error: 'Replay detected.' }); seen.add(nonce);
      const b = JSON.parse(raw); log.push(b.type);
      if (b.type === 'my_state') return out(200, { ok: true, online: true, state: { ship: { name: 'Pitbull', hull: 77 } } });
      if (b.type === 'roster') return out(200, { ok: true, members: [{ name: 'Kreme', rank: 'Admiral', view: { ship: { name: 'Cutlass' } } }], web: [{ name: 'Kreme', rank: 'Admiral' }, { name: 'Ada', rank: 'Recruit' }] });
      out(400, { error: 'Unknown type.' });
    });
  });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r)); const port = (srv.address() as any).port;
  const c = new Connection({ fetch, WebSocket: WS, rand, appVersion: 't', siteEvery: 30, rosterEvery: 40, reconnectMax: 100 });
  try {
    c.configure(null, { url: `http://127.0.0.1:${port}`, token }); c.wantRoster = true; c.start();
    await until(() => c.status.site === 'ok'); assert.equal((c.state as any).ship.hull, 77); assert.equal(c.status.source, 'site');
    await until(() => c.roster.length === 2); assert.deepEqual(c.roster.map((m) => [m.name, m.status, m.ship]), [['Kreme', 'game', 'Cutlass'], ['Ada', 'online', undefined]]);
    await until(() => log.filter((x) => x === 'my_state').length >= 3).catch(() => { throw new Error('does not keep polling: ' + log.join(',')); });
    c.stop(); skewServer = 3600;                                  // PC clock an hour off the server: the app adapts and still gets through
    const c2 = new Connection({ fetch, WebSocket: WS, rand, appVersion: 't', siteEvery: 30, reconnectMax: 100 }); c2.configure(null, { url: `http://127.0.0.1:${port}`, token }); c2.start();
    await until(() => c2.status.site === 'ok'); c2.stop();
    rejectAll = true; const c3 = new Connection({ fetch, WebSocket: WS, rand, appVersion: 't', siteEvery: 30 }); c3.configure(null, { url: `http://127.0.0.1:${port}`, token }); c3.start();
    await until(() => c3.status.site === 'error'); assert.match(c3.status.siteError, /rejected the token/); c3.stop();
    const c4 = new Connection({ fetch, WebSocket: WS, rand, appVersion: 't' }); c4.configure(null, { url: 'http://example.org', token }); await assert.rejects(() => c4.call({ type: 'my_state' }), /Settings/);   // plain http to a real host is refused
    await assert.rejects(() => c4.press(['g']), /Pair with your PC/);
  } finally { c.stop(); srv.closeAllConnections(); srv.close(); }
});

