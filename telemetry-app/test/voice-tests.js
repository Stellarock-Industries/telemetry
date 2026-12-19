'use strict';
const assert = require('assert');
const { EventEmitter } = require('events');
const { livekitUrlOk, requestAllowed, validPttKey, Ptt, CODE_TO_UIOHOOK } = require('../src/voice');
const { Uploader } = require('../src/uploader');

let failed = 0;
async function t(name, fn) { try { await fn(); console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n   ' + (e.stack || e)); } }

(async () => {
  await t('livekit address must be wss:// on the same domain as the site', () => {
    const site = 'https://stellarock.org';
    assert.deepStrictEqual(livekitUrlOk(site, 'wss://livekit.stellarock.org'), { ok: true, host: 'livekit.stellarock.org', url: 'wss://livekit.stellarock.org' });
    assert.strictEqual(livekitUrlOk(site, 'wss://stellarock.org').ok, true);
    assert.strictEqual(livekitUrlOk('https://web.stellarock.org', 'wss://livekit.stellarock.org').ok, true);
    for (const bad of ['ws://livekit.stellarock.org', 'wss://evil.example', 'wss://stellarock.org.evil.example', 'wss://livekit.stellarock.org.evil.example', 'wss://u:p@livekit.stellarock.org',
                       'wss://livekit.stellarock.org/path', 'wss://livekit.stellarock.org/?x=1', 'https://livekit.stellarock.org', 'wss://notstellarock.org', '', 'garbage']) assert.strictEqual(livekitUrlOk(site, bad).ok, false, bad);
    assert.strictEqual(livekitUrlOk('', 'wss://x.org').ok, false);
  });
  await t('livekit address: local dev site may use ws://, an IP site needs an exact match', () => {
    assert.strictEqual(livekitUrlOk('http://localhost:8300', 'ws://localhost:7880').ok, true);
    assert.strictEqual(livekitUrlOk('https://stellarock.org', 'ws://localhost:7880').ok, false);
    assert.strictEqual(livekitUrlOk('http://127.0.0.1:8300', 'ws://127.0.0.1:7880').ok, true);
    assert.strictEqual(livekitUrlOk('https://10.0.0.5', 'wss://10.9.9.5').ok, false);
  });
  await t('only the voice host may be reached by the page', () => {
    assert.strictEqual(requestAllowed('https://evil.example/x', ''), false);
    assert.strictEqual(requestAllowed('wss://livekit.stellarock.org/rtc?x=1', ''), false);
    assert.strictEqual(requestAllowed('wss://livekit.stellarock.org/rtc?x=1', 'livekit.stellarock.org'), true);
    assert.strictEqual(requestAllowed('https://livekit.stellarock.org/rtc/validate', 'livekit.stellarock.org'), true);
    assert.strictEqual(requestAllowed('https://evil.example/', 'livekit.stellarock.org'), false);
    assert.strictEqual(requestAllowed('https://livekit.stellarock.org.evil.example/', 'livekit.stellarock.org'), false);
    assert.strictEqual(requestAllowed('file:///C:/app/renderer/index.html', ''), true);
    assert.strictEqual(requestAllowed('not a url', 'x'), false);
  });
  await t('push-to-talk keys', () => {
    for (const k of ['KeyV', 'Backquote', 'F13', 'Digit5', 'Numpad3', 'ShiftLeft', 'ControlRight', 'Mouse4', 'Mouse5', 'Space']) assert.ok(validPttKey(k), k);
    for (const k of ['', 'Escape', 'Enter', 'toString', '__proto__', 'KeyVV', 'Mouse9']) assert.ok(!validPttKey(k), k);
    assert.strictEqual(CODE_TO_UIOHOOK.KeyV, 'V'); assert.strictEqual(CODE_TO_UIOHOOK.ControlLeft, 'Ctrl');
  });
  await t('every mapped key exists in the real uiohook key table', () => {
    let real; try { real = require('uiohook-napi').UiohookKey; } catch { console.log('   (uiohook-napi not installed here: skipped)'); return; }
    for (const [code, name] of Object.entries(CODE_TO_UIOHOOK)) assert.ok(real[name] !== undefined, code + ' -> ' + name);
  });
  await t('push-to-talk: down once per hold, up on release, other keys ignored, quiet when stopped', () => {
    const hook = new EventEmitter(); hook.start = () => { hook.started = true; }; hook.stop = () => { hook.started = false; };
    const mod = { uIOhook: hook, UiohookKey: { V: 47, B: 48, Ctrl: 29 } };
    const p = new Ptt(() => mod); const ev = []; p.on('down', () => ev.push('down')); p.on('up', () => ev.push('up'));
    assert.strictEqual(p.setKey('Escape'), false); assert.strictEqual(p.start(), false);             // no key bound yet
    assert.strictEqual(p.setKey('KeyV'), true); assert.strictEqual(p.start(), true); assert.ok(hook.started);
    hook.emit('keydown', { keycode: 48 }); hook.emit('keyup', { keycode: 48 }); assert.deepStrictEqual(ev, []);       // some other key
    hook.emit('keydown', { keycode: 47 }); hook.emit('keydown', { keycode: 47 }); hook.emit('keydown', { keycode: 47 }); assert.deepStrictEqual(ev, ['down']);   // key repeat
    hook.emit('keyup', { keycode: 47 }); assert.deepStrictEqual(ev, ['down', 'up']);
    hook.emit('keydown', { keycode: 47 }); p.stop(); assert.deepStrictEqual(ev, ['down', 'up', 'down', 'up']); assert.ok(!hook.started);   // stopping releases a held key
    hook.emit('keydown', { keycode: 47 }); assert.strictEqual(ev.length, 4);
    p.setKey('Mouse4'); p.start(); hook.emit('mousedown', { button: 4 }); hook.emit('mouseup', { button: 4 }); assert.deepStrictEqual(ev.slice(4), ['down', 'up']);
    hook.emit('mousedown', { button: 1 }); assert.strictEqual(ev.length, 6);
    p.start(); p.start(); hook.emit('mousedown', { button: 4 }); assert.strictEqual(ev.length, 7, 'listeners are only attached once');
  });
  await t('push-to-talk: two keys, one per channel, held independently', () => {
    const { EventEmitter } = require('events'); const hook = new EventEmitter(); hook.start = () => { hook.started = true; }; hook.stop = () => { hook.started = false; };
    const p = new Ptt(() => ({ uIOhook: hook, UiohookKey: { V: 47, B: 48 } })); const ev = []; p.on('down', (s) => ev.push(s + ' down')); p.on('up', (s) => ev.push(s + ' up'));
    assert.ok(p.setKeys({ ship: 'KeyV', cmd: 'KeyB' })); assert.ok(p.start());
    hook.emit('keydown', { keycode: 47 }); hook.emit('keydown', { keycode: 48 }); hook.emit('keydown', { keycode: 48 }); hook.emit('keyup', { keycode: 47 }); hook.emit('keyup', { keycode: 48 });
    assert.deepStrictEqual(ev, ['ship down', 'cmd down', 'ship up', 'cmd up']);
    hook.emit('keydown', { keycode: 48 }); assert.ok(p.setKeys({ ship: 'KeyV' })); assert.deepStrictEqual(ev.slice(-2), ['cmd down', 'cmd up'], 'changing keys releases a held key');
    hook.emit('keydown', { keycode: 48 }); assert.strictEqual(ev.length, 6, 'the command key is off once removed');
    assert.ok(!p.setKeys({ ship: 'KeyV', cmd: 'Escape' })); assert.ok(p.setKeys({ cmd: 'Mouse5' }));
    hook.emit('mousedown', { button: 5 }); hook.emit('mouseup', { button: 5 }); assert.deepStrictEqual(ev.slice(-2), ['cmd down', 'cmd up']);
  });
  await t('push-to-talk: without the native module it just reports unavailable', () => {
    const p = new Ptt(() => { throw new Error('no module'); }); p.setKey('KeyV');
    assert.strictEqual(p.available(), false); assert.strictEqual(p.start(), false); p.stop();
  });
  await t('push-to-talk: says why the global hook could not start', () => {
    const p = new Ptt(() => { throw new Error('The specified module could not be found.\nstack'); }); p.setKey('KeyV');
    assert.strictEqual(p.start(), false); assert.strictEqual(p.error, 'The specified module could not be found.');
    const fail = { uIOhook: { on() {}, start() { throw new Error('UIOHOOK_ERROR_SET_WINDOWS_HOOK_EX'); }, stop() {} }, UiohookKey: { V: 47 } };
    const q = new Ptt(() => fail); q.setKey('KeyV'); assert.strictEqual(q.start(), false); assert.ok(/SET_WINDOWS_HOOK_EX/.test(q.error));
  });
  await t('uploader: voice calls use the signed channel and the right types', async () => {
    const seen = [];
    const up = new Uploader({ getConfig: () => ({ siteUrl: 'https://x.test', token: 'sctd1.1.' + 'a'.repeat(48), mode: 'all' }), post: async (_o, _h, raw) => { seen.push(JSON.parse(raw)); return { status: 200, headers: {}, json: { ok: true } }; } });
    await up.voiceRooms(); await up.voiceJoin(5); await up.voiceMessages(5, 9); await up.voiceSend(5, 'hi'); await up.voiceManage('mute', { room: 5, user: 3 });
    assert.deepStrictEqual(seen.map((b) => b.type), ['voice_rooms', 'voice_join', 'voice_messages', 'voice_send', 'voice_manage']);
    assert.strictEqual(seen[2].after, 9); assert.strictEqual(seen[3].body, 'hi'); assert.strictEqual(seen[4].action, 'mute'); assert.strictEqual(seen[4].user, 3);
    const spoof = new Uploader({ getConfig: () => ({ siteUrl: 'https://x.test', token: 'sctd1.1.' + 'a'.repeat(48), mode: 'all' }), post: async (_o, _h, raw) => { seen.push(JSON.parse(raw)); return { status: 200, headers: {}, json: { ok: true } }; } });
    await spoof.voiceManage('kick', { type: 'state', room: 1 }); assert.strictEqual(seen[seen.length - 1].type, 'voice_manage', 'params cannot override the call type');
  });
  await t('uploader: voiceAuto sends the ship key and name as voice_auto', async () => {
    const seen = [];
    const up = new Uploader({ getConfig: () => ({ siteUrl: 'https://x.test', token: 'sctd1.1.' + 'a'.repeat(48), mode: 'all' }), post: async (_o, _h, raw) => { seen.push(JSON.parse(raw)); return { status: 200, headers: {}, json: { ok: true, room: 42 } }; } });
    const r = await up.voiceAuto('id:abc', 'Cutlass Black');
    assert.strictEqual(seen[0].type, 'voice_auto'); assert.strictEqual(seen[0].key, 'id:abc'); assert.strictEqual(seen[0].name, 'Cutlass Black'); assert.strictEqual(r.room, 42);
  });
  await t('uploader: temp teams and medical location calls use the right types', async () => {
    const seen = [];
    const up = new Uploader({ getConfig: () => ({ siteUrl: 'https://x.test', token: 'sctd1.1.' + 'a'.repeat(48), mode: 'all' }), post: async (_o, _h, raw) => { seen.push(JSON.parse(raw)); return { status: 200, headers: {}, json: { ok: true } }; } });
    await up.teamList(); await up.teamCreate('Reclaimer', 'Salvaging'); await up.teamInvite('t1', 7); await up.teamRemove('t1', 7); await up.teamLeave('t1');
    await up.medRequest('Downed', 'Hurston › Lorville');
    assert.deepStrictEqual(seen.map((b) => b.type), ['team_list', 'team_create', 'team_invite', 'team_remove', 'team_leave', 'med_request']);
    assert.strictEqual(seen[1].name, 'Reclaimer'); assert.strictEqual(seen[1].activity, 'Salvaging');
    assert.strictEqual(seen[2].user, 7); assert.strictEqual(seen[5].location, 'Hurston › Lorville');
  });
  console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASSED'); process.exit(failed ? 1 : 0);
})();
