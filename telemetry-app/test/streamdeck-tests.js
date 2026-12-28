'use strict';
const assert = require('assert');
const fs = require('fs'); const os = require('os'); const path = require('path'); const http = require('http');
const WebSocket = require('ws');
const { Keyboard, chordToEvents, parseChord, knownKeys } = require('../src/keys');
const { RemoteLink, hostOk, isLoopback, getPath } = require('../src/remote');

let failed = 0;
async function t(name, fn) { try { await fn(); console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n   ' + (e.stack || e)); } }
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sd-'));

function req(port, method, url, { body, token, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : (typeof body === 'string' ? body : JSON.stringify(body));
    const h = { Host: '127.0.0.1:' + port, ...headers }; if (data !== null) { h['Content-Type'] = h['Content-Type'] || 'application/json'; h['Content-Length'] = Buffer.byteLength(data); } if (token) h.Authorization = 'Bearer ' + token;
    const r = http.request({ host: '127.0.0.1', port, method, path: url, headers: h, setHost: false }, (res) => { const c = []; res.on('data', (x) => c.push(x)); res.on('end', () => { let j = null; try { j = JSON.parse(Buffer.concat(c).toString()); } catch { /* */ } resolve({ status: res.statusCode, json: j, text: Buffer.concat(c).toString() }); }); });
    r.on('error', reject); if (data !== null) r.write(data); r.end();
  });
}
function wsOpen(port, headers = {}) { return new Promise((res, rej) => { const ws = new WebSocket('ws://127.0.0.1:' + port + '/live', { headers }); const q = []; let waiter = null; ws.on('message', (m) => { const o = JSON.parse(m.toString()); waiter ? (waiter(o), waiter = null) : q.push(o); }); ws.next = () => new Promise((r) => (q.length ? r(q.shift()) : (waiter = r))); ws.closed = new Promise((r) => ws.on('close', (code) => r(code))); ws.on('open', () => res(ws)); ws.on('error', rej); }); }

(async () => {
  // ---- keys ----
  await t('key table: scan codes and extended flags', () => {
    const k = (n) => chordToEvents([n], 'down')[0];
    assert.deepStrictEqual([k('a').code, k('a').ext], [0x1e, false]); assert.deepStrictEqual([k('space').code, k('space').ext], [0x39, false]);
    assert.deepStrictEqual([k('up').code, k('up').ext], [0x48, true]); assert.deepStrictEqual([k('rctrl').code, k('rctrl').ext], [0x1d, true]); assert.strictEqual(k('f12').code, 0x58); assert.strictEqual(k('num5').code, 0x4c);
    const codes = knownKeys().filter((n) => !/^(rctrl|ralt|insert|delete|home|end|pageup|pagedown|up|down|left|right|numdiv|numenter)$/.test(n)).map((n) => k(n).code);
    assert.ok(knownKeys().length > 90); assert.ok(codes.every((c) => c > 0 && c < 0x60));
  });
  await t('chords are validated', () => {
    for (const bad of [[], ['nope'], ['a', 'a'], ['a', 'b', 'c', 'd', 'e'], 'a', null, [1], ['A;rm -rf /'], ['']]) assert.throws(() => parseChord(bad));
    assert.deepStrictEqual(parseChord(['LCTRL', ' K ']), ['lctrl', 'k']);
  });
  await t('tap presses in order and releases in reverse; down/up are one-sided', () => {
    assert.deepStrictEqual(chordToEvents(['lctrl', 'k']).map((e) => (e.down ? 'D' : 'U') + e.code), ['D29', 'D37', 'U37', 'U29']);
    assert.deepStrictEqual(chordToEvents(['lalt', 'g'], 'down').map((e) => e.down), [true, true]);
    assert.deepStrictEqual(chordToEvents(['lalt', 'g'], 'up').map((e) => e.code), [0x22, 0x38]);
    assert.throws(() => chordToEvents(['a'], 'weird'));
  });
  await t('Keyboard: holds between down and up, rate limits, refuses without a backend', async () => {
    const log = []; let now = 1000;
    const kb = new Keyboard({ backend: { available: true, send: (e) => log.push(e.map((x) => (x.down ? 'D' : 'U') + x.code).join(',')) }, sleep: async () => log.push('wait'), perSecond: 3, now: () => now });
    await kb.press(['g']); assert.deepStrictEqual(log, ['D34', 'wait', 'U34']);
    await kb.press(['g']); await kb.press(['g']); await assert.rejects(() => kb.press(['g']), /Too many/); now += 1500; await kb.press(['g']);
    await assert.rejects(() => new Keyboard({ backend: { available: false, send() {} } }).press(['a']), /Windows/);
  });

  // ---- network rules ----
  await t('only loopback addresses and IP/localhost hosts are accepted', () => {
    assert.ok(isLoopback('127.0.0.1') && isLoopback('::1') && isLoopback('::ffff:127.0.0.1'));
    for (const bad of ['192.168.1.5', '10.0.0.2', '8.8.8.8', '', undefined, 'evil.example']) assert.ok(!isLoopback(bad), String(bad));
    for (const ok of ['127.0.0.1:47821', 'localhost:1234', '[::1]:80', '127.0.0.1']) assert.ok(hostOk(ok), ok);
    for (const bad of ['evil.example', 'evil.example:47821', '127.0.0.1.evil.example', '', undefined, 'a b']) assert.ok(!hostOk(bad), String(bad));
  });

  // ---- server ----
  const dir = tmp(); const sent = []; let state = { actor: { vitals: { health: 80 } }, ship: { name: 'Cutlass', hull: 90 } }; let status = { game: 'idle' };
  const kb = new Keyboard({ backend: { available: true, send: (e) => sent.push(e) }, sleep: async () => {} }); let released = 0; const realRelease = kb.releaseAll.bind(kb); kb.releaseAll = () => { released++; realRelease(); };
  let clock = 1000000; const link = new RemoteLink({ dir, getState: () => state, getStatus: () => status, keyboard: kb, now: () => clock });
  const port = await link.start(0);
  const sd = link.streamDeckToken();
  const token = sd.token, devId = sd.id;

  await t('hello is public, everything else needs a token, token stored only as hash', async () => {
    assert.strictEqual((await req(port, 'GET', '/hello')).status, 200);
    for (const [m, u] of [['GET', '/state'], ['POST', '/key'], ['POST', '/action']]) assert.strictEqual((await req(port, m, u, { body: m === 'POST' ? {} : undefined })).status, 401);
    assert.strictEqual((await req(port, 'GET', '/state', { token: 'f'.repeat(64) })).status, 401);
    assert.strictEqual((await req(port, 'GET', '/state', { headers: { Authorization: 'Bearer nope' } })).status, 401);
    assert.strictEqual((await req(port, 'GET', '/nothing')).status, 401);
    assert.ok(!fs.readFileSync(path.join(dir, 'streamdeck.json'), 'utf8').includes(token), 'token must not be on disk');
  });
  await t('browser-style and rebinding requests are refused', async () => {
    assert.strictEqual((await req(port, 'GET', '/hello', { headers: { Origin: 'https://evil.example' } })).status, 403);
    assert.strictEqual((await req(port, 'GET', '/hello', { headers: { Host: 'evil.example' } })).status, 403);
    assert.strictEqual((await req(port, 'GET', '/hello', { headers: { Origin: 'http://127.0.0.1:' + port } })).status, 200);
  });
  await t('state is readable with the token', async () => {
    const r = await req(port, 'GET', '/state', { token }); assert.strictEqual(r.status, 200); assert.strictEqual(r.json.state.ship.name, 'Cutlass'); assert.strictEqual(r.json.status.game, 'idle');
  });
  await t('keys: blocked while the game is not connected, sent when it is, validated, size and type limited', async () => {
    assert.strictEqual((await req(port, 'POST', '/key', { token, body: { keys: ['g'] } })).status, 409); assert.strictEqual(sent.length, 0);
    status = { game: 'connected' };
    assert.strictEqual((await req(port, 'POST', '/key', { token, body: { keys: ['lctrl', 'g'] } })).status, 200); assert.ok(sent.length >= 2);
    assert.strictEqual((await req(port, 'POST', '/key', { token, body: { keys: ['bogus'] } })).status, 400);
    assert.strictEqual((await req(port, 'POST', '/key', { token, body: 'not json' })).status, 400);
    assert.strictEqual((await req(port, 'POST', '/key', { token, body: '{}', headers: { 'Content-Type': 'text/plain' } })).status, 415);
    assert.strictEqual((await req(port, 'POST', '/key', { token, body: { keys: ['g'], pad: 'x'.repeat(5000) } })).status, 413);
    await link.configure({ requireGame: false }); status = { game: 'idle' };
    assert.strictEqual((await req(port, 'POST', '/key', { token, body: { keys: ['h'], mode: 'down' } })).status, 200, 'works without the game when the safety option is off');
    await link.configure({ requireGame: true });
  });
  await t('live socket: auth, initial state, pushes, key and action ack', async () => {
    const bad = await wsOpen(port); bad.send(JSON.stringify({ t: 'auth', token: 'a'.repeat(64) })); assert.strictEqual((await bad.next()).ok, false); assert.strictEqual(await bad.closed, 4001);
    assert.ok(await wsOpen(port, { Origin: 'https://evil.example' }).then(() => false, () => true), 'foreign origin refused');
    const calls = []; link.trigger = async (n, h) => { calls.push([n, h]); return { status: 'ok' }; };
    const ws = await wsOpen(port); ws.send(JSON.stringify({ t: 'auth', token }));
    const a = await ws.next(); assert.deepStrictEqual([a.t, a.ok, a.keys, a.actions], ['auth', true, true, true]);
    const s1 = await ws.next(); assert.strictEqual(s1.t, 'state'); assert.strictEqual(s1.state.ship.hull, 90);
    state = { actor: { vitals: { health: 80 } }, ship: { name: 'Cutlass', hull: 55 } }; clock += 500; link.notify(); const s2 = await ws.next(); assert.strictEqual(s2.state.ship.hull, 55);
    status = { game: 'connected' }; ws.send(JSON.stringify({ t: 'key', id: 7, keys: ['k'] })); let ack = await ws.next(); while (ack.t !== 'ack') ack = await ws.next(); assert.deepStrictEqual([ack.id, ack.ok], [7, true]);
    ws.send(JSON.stringify({ t: 'key', id: 8, keys: ['nope'] })); ack = await ws.next(); while (ack.t !== 'ack') ack = await ws.next(); assert.strictEqual(ack.ok, false);
    ws.send(JSON.stringify({ t: 'action', id: 21, action: 'v_toggle_lights', hold: 250 })); ack = await ws.next(); while (ack.t !== 'ack') ack = await ws.next();
    assert.deepStrictEqual([ack.id, ack.ok], [21, true]);
    assert.deepStrictEqual(calls[0], ['v_toggle_lights', 250]);
    ws.send(JSON.stringify({ t: 'action', id: 22, action: 'bad name;' })); ack = await ws.next(); while (ack.t !== 'ack') ack = await ws.next();
    assert.strictEqual(ack.ok, false);
    ws.send(JSON.stringify({ t: 'ping' })); let pong = await ws.next(); while (pong.t !== 'pong') pong = await ws.next(); assert.strictEqual(pong.t, 'pong');
    ws.send('x'.repeat(5000)); assert.strictEqual(await ws.closed, 1009, 'oversized frames are cut off');
  });
  await t('stream deck: value reads, actions, token replacement, persistence, and revoke', async () => {
    const st = { actor: { vitals: { health: 80 } }, ship: { name: 'Gladius' } };
    assert.strictEqual(getPath(st, 'actor.vitals.health'), 80); assert.strictEqual(getPath(st, 'actor.vitals.nope'), undefined);
    for (const bad of ['__proto__', 'actor.__proto__.x', 'constructor.name', 'actor["vitals"]', 'actor..vitals', '', 'a.b.c.d.e.f.g.h.i']) assert.strictEqual(getPath(st, bad), undefined, bad);
    state = st; status = { game: 'connected' };
    const calls = []; link.trigger = async (n, h) => { calls.push([n, h]); return { status: 'ok' }; };
    assert.ok(/^[a-f0-9]{64}$/.test(token)); assert.ok(link.view().devices.some((d) => d.local));
    const v = await req(port, 'GET', '/value?path=actor.vitals.health', { token }); assert.strictEqual(v.status, 200); assert.strictEqual(v.json.value, 80);
    const vt = await req(port, 'GET', '/value?path=actor.vitals.health&format=text', { token }); assert.strictEqual(vt.status, 200); assert.strictEqual(vt.text, '80');
    assert.strictEqual((await req(port, 'GET', '/value?path=actor.vitals', { token })).status, 404);
    assert.strictEqual((await req(port, 'GET', '/value?path=__proto__', { token })).status, 404);
    assert.strictEqual((await req(port, 'GET', '/value?path=actor.vitals.health')).status, 401);
    const a = await req(port, 'POST', '/action', { token, body: { action: 'v_toggle_lights', hold: 0 } }); assert.strictEqual(a.status, 200); assert.deepStrictEqual(calls, [['v_toggle_lights', 0]]);
    assert.strictEqual((await req(port, 'POST', '/action', { token, body: { action: 'bad name;' } })).status, 400);
    link.listActions = async () => ({ ok: true, actions: [{ action_name: 'v_toggle_lights', category: 'Vehicle', holdable: false }] });
    const acts = await req(port, 'GET', '/actions', { token }); assert.strictEqual(acts.status, 200); assert.strictEqual(acts.json.actions[0].action_name, 'v_toggle_lights');

    const sd2 = link.streamDeckToken(); assert.strictEqual(link.view().devices.length, 1);
    assert.strictEqual((await req(port, 'GET', '/value?path=ship.name', { token })).status, 401, 'old token replaced');
    assert.strictEqual((await req(port, 'GET', '/value?path=ship.name', { token: sd2.token })).status, 200);

    const again = new RemoteLink({ dir, keyboard: kb }); assert.strictEqual(again.view().devices.length, 1);
    const ws = await wsOpen(port); ws.send(JSON.stringify({ t: 'auth', token: sd2.token })); await ws.next();
    link.revoke(sd2.id); assert.strictEqual(await ws.closed, 4001);
    assert.strictEqual((await req(port, 'GET', '/state', { token: sd2.token })).status, 401);
    assert.strictEqual(link.view().devices.length, 0);
  });
  await t('configure validates the port; stop releases every key', async () => {
    await assert.rejects(() => link.configure({ port: 80 }), /Port/); await assert.rejects(() => link.configure({ port: 'x' }), /Port/);
    const before = released; await link.stop(); assert.ok(released > before); assert.strictEqual(link.view().running, false);
    assert.ok(await req(port, 'GET', '/hello').then(() => false, () => true), 'port is closed');
  });

  console.log(failed ? `\n${failed} FAILED` : '\nSTREAM DECK TESTS PASSED'); process.exit(failed ? 1 : 0);
})();
