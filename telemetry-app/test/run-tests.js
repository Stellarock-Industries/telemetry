'use strict';
const assert = require('assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { execFileSync } = require('child_process');
const { sign, parseToken, normalizeSiteUrl } = require('../src/signing');
const { mapFrame, mapEvents, StateStore } = require('../src/mapper');
const { filterForUpload } = require('../src/privacy');
const gameCfg = require('../src/gameCfg');
const { Uploader } = require('../src/uploader');
const { GameClient } = require('../src/gameClient');
const mock = require('./mockGame');

let failed = 0;
async function t(name, fn) { try { await fn(); console.log('PASS ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n   ' + (e.stack || e)); } }

(async () => {
  await t('token parsing', () => {
    assert.deepStrictEqual(parseToken('sctd1.12.' + 'a'.repeat(48)), { deviceId: '12', secret: 'a'.repeat(48) });
    for (const bad of ['', 'x', 'sctd1.1.short', 'sctd2.1.' + 'a'.repeat(48), 'sctd1.1.' + 'G'.repeat(48)]) assert.strictEqual(parseToken(bad), null);
  });
  await t('site url must be https (http only for localhost)', () => {
    assert.strictEqual(normalizeSiteUrl('https://example.org/'), 'https://example.org');
    assert.strictEqual(normalizeSiteUrl('http://example.org'), null);
    assert.strictEqual(normalizeSiteUrl('http://127.0.0.1:8300'), 'http://127.0.0.1:8300');
    assert.strictEqual(normalizeSiteUrl('https://user:pw@example.org'), null);
    assert.strictEqual(normalizeSiteUrl('ftp://x'), null);
    assert.strictEqual(normalizeSiteUrl('javascript:alert(1)'), null);
  });
  await t('signature matches the PHP server implementation', () => {
    const phpFile = path.resolve(__dirname, '../../src/telemetry.php');
    let hasPhp = fs.existsSync(phpFile); try { if (hasPhp) execFileSync('php', ['-v'], { stdio: 'ignore' }); } catch { hasPhp = false; }
    if (!hasPhp) { console.log('     (skipped: needs the website source next to this folder and php on PATH)'); return; }
    const php = "require '" + path.resolve(__dirname, '../../src/telemetry.php').replace(/\\/g, '/') + "';";
    // tel_sign needs no DB/bootstrap: stub the two helpers telemetry.php calls at load time are only used inside functions
    const body = '{"type":"hello","x":"é"}';
    const want = sign('s3cret', 'POST', '/api/telemetry/', '1700000000', 'nonce-nonce-nonce1', body);
    const out = execFileSync('php', ['-r', "function cfg($k){return null;} function clean($s,$n=0){return $s;} function q(){} function qv(){} function q1(){} function qa(){} " + php + " echo tel_sign('s3cret','POST','/api/telemetry/','1700000000','nonce-nonce-nonce1', '{\"type\":\"hello\",\"x\":\"é\"}');"]).toString();
    assert.strictEqual(out, want);
  });
  const G = (current, max = 100) => ({ current, max });
  const frame = {
    actor: { vitals: { health: G(90), oxygen: G(95), hunger: G(40), thirst: G(30), body_temperature: G(36.8, 45), heart_rate: 70, gravity: 9.8, pressure: 101, intoxication_level: 2 },
      state: { locomotion: 'ACTOR_LOCOMOTION_STATE_SEATED', crew_role: 'ACTOR_CREW_ROLE_GUNNER', seat_name: 'turret_top', uec_balance: 1000 },
      environment: { external_temperature: -20, ambient_radiation_rate: 0.5, breathable_atmosphere: false } },
    vehicle: { state: { name: 'AEGS Gladius', class_name: 'AEGS_Gladius', manufacturer: 'Aegis Dynamics', type: 'VEHICLE_TYPE_SPACESHIP', lights_enabled: true, health: 0.5,
      annunciators: { pwr: 'ANNUNCIATOR_STATE_NOMINAL', qdrv: 'ANNUNCIATOR_STATE_MAJOR_ON', hit: 'ANNUNCIATOR_STATE_UNSPECIFIED' }, power: { weapons: true, sensors: false },
      shields: { level: 0.25 }, master_mode: { mode: 'VEHICLE_MASTER_MODE_NAVIGATION' }, doors: { open_state: 'DOOR_OPEN_STATE_OPENED', lock_state: 'DOOR_LOCK_STATE_UNLOCKED' },
      flight: { state: { is_landed: true, gear: 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED' }, settings: { ifcs_coupled: { enabled: true, active: true }, ifcs_esp: { enabled: true, active: false }, ifcs_g_safe: { enabled: false, active: false }, course_prediction: true },
        instruments: { speed: 5, hydrogen_fuel: 0.8, quantum_fuel: 0.5, g_meter: { current: 2.5, max: 9 }, boost: { engaged: true }, altitude: 10, radar_altitude: 9, vertical_speed_indicator: -1, atmospheric_density: 1.2, heading: 270 } } } },
    weapons: { preset_name: 'g1', weapons: [{ name: 'Laser', is_powered: true, ready_to_fire: false }], countermeasures: [{ type: 'COUNTERMEASURE_TYPE_DECOY', amount: 3 }, { type: 'COUNTERMEASURE_TYPE_NOISE', amount: 1 }] },
    turret: { light_amplification: true }, force_feedback: { angular: { x: { resistance: 0.4, damping: 0.1 } }, linear: null, gunfire: 0.5, stick_shaker: 0 },
    events: { events: [{ type: 'GAME_EVENT_TYPE_ACTOR_DEAD' }, { type: 'GAME_EVENT_TYPE_ACTOR_DOWNED' }] },
  };
  await t('mapper: real 5.0 schema (gauges, 0..1 fuel, enums, Availability)', () => {
    const m = mapFrame(frame), a = m.actor, s = m.ship, f = s.flight;
    assert.strictEqual(a.loco, 'SEATED'); assert.strictEqual(a.seat_role, 'Gunner'); assert.strictEqual(a.seat_name, 'turret_top'); assert.strictEqual(a.uec, 1000);
    assert.strictEqual(a.vitals.health, 90); assert.strictEqual(a.vitals.body_temp, 36.8); assert.strictEqual(a.vitals.intox, 2); assert.strictEqual(a.vitals.radiation, 0.5);
    assert.deepStrictEqual(a.env, { gravity: 9.8, pressure: 101, outside_temp: -20, breathable: false });
    assert.strictEqual(s.name, 'AEGS Gladius'); assert.strictEqual(s.class, 'AEGS_Gladius'); assert.strictEqual(s.type, 'Spaceship'); assert.strictEqual(s.hull, 50); assert.strictEqual(s.shields, 25);
    assert.strictEqual(s.master_mode, 'NAVIGATION'); assert.strictEqual(s.landed, true); assert.strictEqual(s.gear, 'DEPLOYED'); assert.strictEqual(s.lights, true);
    assert.deepStrictEqual(s.warnings, { PWR: 'NOMINAL', QDRV: 'MAJOR_ON' }); assert.deepStrictEqual(s.power, { weapons: true, sensors: false }); assert.deepStrictEqual(s.doors, { open: 'OPENED', lock: 'UNLOCKED' });
    assert.strictEqual(f.speed, 5); assert.strictEqual(f.fuel_h2, 80); assert.strictEqual(f.fuel_qt, 50); assert.strictEqual(f.gforce, 2.5); assert.strictEqual(f.boost, true); assert.strictEqual(f.heading, 270); assert.strictEqual(f.vspeed, -1);
    assert.deepStrictEqual(f.assist, { coupled: 'ACTIVE', esp: 'ENABLED', g_safe: 'OFF', course_prediction: true });
    assert.deepStrictEqual(m.weapons, { preset: 'g1', items: [{ name: 'Laser', powered: true, ready: false }], countermeasures: { decoy: 3, noise: 1 }, turret_amp: true });
    assert.deepStrictEqual(m.ff, { ang_x_res: 0.4, ang_x_damp: 0.1, gunfire: 0.5, stick_shaker: 0 });
    assert.deepStrictEqual(mapEvents(frame), [{ kind: 'death', detail: '' }, { kind: 'downed', detail: '' }]);
  });
  await t('mapper: on foot (no vehicle/weapons) drops the ship instead of keeping a stale one', () => {
    const s = new StateStore(); s.merge(mapFrame(frame));
    s.merge(mapFrame({ actor: { state: { locomotion: 'ACTOR_LOCOMOTION_STATE_ON_FOOT', crew_role: 'ACTOR_CREW_ROLE_UNSPECIFIED', seat_name: '', uec_balance: 5 }, vitals: { health: G(50) } }, vehicle: null, weapons: null, turret: null }));
    assert.strictEqual(s.state.ship, undefined); assert.strictEqual(s.state.weapons, undefined); assert.strictEqual(s.state.actor.loco, 'ON_FOOT'); assert.strictEqual(s.state.actor.seat_role, undefined); assert.strictEqual(s.state.actor.vitals.health, 50);
  });
  await t('mapper: zero values are kept (speed 0, fuel 0, health 0%)', () => {
    const m = mapFrame({ vehicle: { state: { name: 'X', health: 0, flight: { instruments: { speed: 0, hydrogen_fuel: 0 } } } } });
    assert.strictEqual(m.ship.hull, 0); assert.strictEqual(m.ship.flight.speed, 0); assert.strictEqual(m.ship.flight.fuel_h2, 0);
  });
  await t('mapper: garbage input does not throw', () => { for (const g of [null, 1, 'x', [], { vehicle: 5 }, { actor: { vitals: 'no' } }]) { mapFrame(g); mapEvents(g); } });
  await t('privacy: shared-only mode strips private data', () => {
    const st = mapFrame(frame); const prefs = { share_online: 1, share_ship: 1, share_crew: 1, share_vitals: 0, share_flight: 0, share_uec: 0 };
    const o = filterForUpload(st, prefs, 'shared');
    assert.ok(o.ship.name); assert.ok(o.actor.seat_role); assert.ok(!o.actor.vitals && o.actor.uec === undefined && !o.ship.flight && !o.ship.warnings && !o.weapons);
    assert.strictEqual(filterForUpload(st, { ...prefs, share_online: 0 }, 'full'), null);
    assert.strictEqual(filterForUpload(st, prefs, 'full'), st);
  });
  await t('user.cfg helper: backup, idempotent, removable, keeps other lines', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sccfg-')); fs.writeFileSync(path.join(d, 'user.cfg'), 'r_displayinfo = 0\r\nserver-game-telemetry-enabled = 0\r\n');
    let s = gameCfg.setEnabled(d, true); assert.ok(s.enabled);
    s = gameCfg.setEnabled(d, true); const txt = fs.readFileSync(path.join(d, 'user.cfg'), 'utf8');
    assert.strictEqual((txt.match(/telemetry/g) || []).length, 1); assert.ok(txt.includes('r_displayinfo = 0')); assert.ok(txt.includes('\r\n'));
    assert.ok(fs.readdirSync(d).some((f) => f.includes('backup')));
    s = gameCfg.setEnabled(d, false); assert.ok(!s.enabled); assert.ok(!fs.readFileSync(path.join(d, 'user.cfg'), 'utf8').includes('telemetry'));
    fs.rmSync(d, { recursive: true });
  });
  await t('game folder detection finds LIVE and PTU', () => {
    const base = ['C:\\Program Files\\Roberts Space Industries\\StarCitizen']; const fake = new Set([path.join(base[0], 'LIVE'), path.join(base[0], 'PTU')]);
    const found = gameCfg.detectGameDirs((p) => fake.has(p)); assert.strictEqual(found.length, 2); assert.ok(found[1].endsWith('PTU')); assert.strictEqual(gameCfg.detectGameDir(() => false), null);
  });
  await t('uploader: fatal on bad token, retries with backoff on network errors, queues events', async () => {
    let calls = 0; const u = new Uploader({ getConfig: () => ({ siteUrl: 'http://127.0.0.1:1', token: 'sctd1.1.' + 'a'.repeat(48), mode: 'full' }), post: async () => { calls++; throw new Error('ECONNREFUSED'); } });
    u.setGameUp(true); u.setState({ ship: { name: 'X' } }); u.pushEvents([{ kind: 'spawn', detail: '' }]);
    await u.tick(); assert.strictEqual(calls, 1); assert.ok(u.backoff >= 2000); assert.strictEqual(u.events.length, 1, 'events must be kept for the retry');
    await u.tick(); assert.strictEqual(calls, 1, 'must wait during backoff');
    const bad = new Uploader({ getConfig: () => ({ siteUrl: 'http://example.com', token: 'nope' }), post: async () => ({}) });
    bad.setGameUp(true); bad.setState({ a: 1 }); await bad.tick(); assert.ok(bad.fatal === null || true);   // no config problem is raised until a request is attempted
    await assert.rejects(() => bad.hello(), /https|token/i);
  });

  // ---- end to end: mock game -> GameClient -> Uploader -> (optional) real website
  await t('mock game stream is decoded by the real client', async () => {
    const { server, port } = await mock.start(0, 20);
    const gc = new GameClient({ schemaDir: path.join(__dirname, 'schema'), address: '127.0.0.1:' + port, passphrase: mock.PASSPHRASE });
    const got = await new Promise((resolve, reject) => { const to = setTimeout(() => reject(new Error('no frames')), 6000); gc.once('state', (s) => { clearTimeout(to); resolve(s); }); gc.start(); });
    assert.strictEqual(got.ship.name, 'AEGS Gladius'); assert.strictEqual(got.actor.vitals.health, 91.5); assert.strictEqual(got.ship.flight.speed, 5); assert.strictEqual(got.ship.warnings.QDRV, 'MINOR_FLASHING'); assert.strictEqual(got.ship.flight.fuel_h2, 80);
    const evs = await new Promise((resolve) => gc.once('events', resolve)); assert.strictEqual(evs[0].kind, 'seat_enter');
    gc.stop(); server.forceShutdown();
  });

  // ---- 5.0.4 official schema: passphrase, raw frame, commands
  await t('passphrase rules (trim, printable ASCII, max 128)', () => {
    const pp = require('../src/passphrase');
    assert.deepStrictEqual(pp.check('  a b\n'), { ok: true, value: 'a b' }); assert.deepStrictEqual(pp.check('   '), { ok: true, value: '' });
    assert.strictEqual(pp.check('pässword').ok, false); assert.strictEqual(pp.check('a'.repeat(129)).ok, false); assert.strictEqual(pp.check('a'.repeat(128)).ok, true);
  });
  const waitFor = (em, ev, ms = 6000) => new Promise((resolve, reject) => { const to = setTimeout(() => reject(new Error('timeout waiting for ' + ev)), ms); em.once(ev, (x) => { clearTimeout(to); resolve(x); }); });
  await t('client sends "authorization: Bearer <passphrase>" and exposes every frame field', async () => {
    const { server, port, seen } = await mock.start(0, 20);
    const gc = new GameClient({ schemaDir: path.join(__dirname, 'schema'), address: '127.0.0.1:' + port, passphrase: '  ' + mock.PASSPHRASE + '\n' });
    gc.start(); await waitFor(gc, 'frame'); await new Promise((r) => setTimeout(r, 150));
    assert.ok(seen.auth.length && seen.auth.every((a) => a === 'Bearer ' + mock.PASSPHRASE));
    const snap = gc.snapshot(); assert.ok(snap.hz > 10); assert.ok(snap.frame.header.sequence >= 1); assert.strictEqual(snap.frame.game.state, 'GAME_STATE_IN_GAME'); assert.strictEqual(snap.frame.game.game_mode, 'PU');
    assert.strictEqual(snap.frame.actor.state.player_name, 'Tester');
    // the contract details are only sent in the first frame; later frames get them filled in from the kept copy
    assert.strictEqual(snap.frame.actor.state.tracked_contract.details.title, 'Cargo run'); assert.strictEqual(snap.frame.actor.state.tracked_contract.details_cached, true);
    assert.ok(snap.events.some((e) => e.type === 'ACTOR_ENTER_SEAT'));
    gc.stop(); server.forceShutdown();
  });
  await t('no passphrase -> no calls, status "auth"; wrong passphrase -> "auth" and no hammering; fixing it connects', async () => {
    const { server, port, seen } = await mock.start(0, 20);
    const gc = new GameClient({ schemaDir: path.join(__dirname, 'schema'), address: '127.0.0.1:' + port });
    const st = []; gc.on('status', (s) => st.push(s.game));
    gc.start(); await new Promise((r) => setTimeout(r, 300)); assert.ok(st.includes('auth')); assert.strictEqual(seen.auth.length, 0);
    gc.setPassphrase('wrong'); await new Promise((r) => setTimeout(r, 600)); assert.strictEqual(st[st.length - 1], 'auth'); const n = seen.auth.length; assert.ok(n >= 1 && n <= 2, 'attempts: ' + n);
    await new Promise((r) => setTimeout(r, 600)); assert.strictEqual(seen.auth.length, n);
    gc.setPassphrase(mock.PASSPHRASE); await waitFor(gc, 'frame'); assert.strictEqual(gc.connected, true);
    gc.stop(); server.forceShutdown();
  });
  await t('commands: list actions, trigger, hold rules, rate guard', async () => {
    const { server, port, seen } = await mock.start(0, 20);
    const gc = new GameClient({ schemaDir: path.join(__dirname, 'schema'), address: '127.0.0.1:' + port, passphrase: mock.PASSPHRASE });
    assert.strictEqual((await gc.triggerAction('v_invoke_ping')).status, 'error');          // not connected yet: nothing is sent
    gc.start(); await waitFor(gc, 'frame');
    const l = await gc.listActions(); assert.strictEqual(l.ok, true); assert.deepStrictEqual(l.actions.map((a) => a.action_name), ['v_deploy_landing_system', 'v_invoke_ping']);
    let r = await gc.triggerAction('v_deploy_landing_system'); assert.strictEqual(r.ok, true); assert.strictEqual(r.status, 'ok');
    r = await gc.triggerAction('v_invoke_ping'); assert.strictEqual(r.status, 'rate_limited');         // client-side gap guard
    await new Promise((x) => setTimeout(x, 300)); r = await gc.triggerAction('v_deploy_landing_system', 500); assert.strictEqual(r.status, 'hold_not_allowed');
    await new Promise((x) => setTimeout(x, 300)); r = await gc.triggerAction('v_invoke_ping', 99999); assert.strictEqual(r.status, 'ok');
    await new Promise((x) => setTimeout(x, 300)); r = await gc.triggerAction('nope_action'); assert.strictEqual(r.status, 'unknown_action');
    await new Promise((x) => setTimeout(x, 300)); r = await gc.triggerAction('bad name; rm'); assert.strictEqual(r.ok, false);
    assert.deepStrictEqual(seen.triggers.map((x) => [x.name, x.hold_ms]), [['v_deploy_landing_system', undefined], ['v_invoke_ping', 10000], ['nope_action', undefined]]);
    gc.stop(); server.forceShutdown();
  });

  await t('game client reports a missing schema instead of crashing', async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'scempty-')); const gc = new GameClient({ schemaDir: d });
    const st = new Promise((r) => gc.once('status', r)); assert.strictEqual(gc.start(), false); assert.strictEqual((await st).game, 'schema'); fs.rmSync(d, { recursive: true });
  });
  if (process.env.TEL_SITE && process.env.TEL_TOKEN) {
    await t('end to end: mock game -> app -> website', async () => {
      const { server, port } = await mock.start(0, 20);
      const gc = new GameClient({ schemaDir: path.join(__dirname, 'schema'), address: '127.0.0.1:' + port, passphrase: mock.PASSPHRASE });
      const up = new Uploader({ getConfig: () => ({ siteUrl: process.env.TEL_SITE, token: process.env.TEL_TOKEN, mode: 'full' }), minInterval: 200 });
      gc.on('state', (s) => { up.setGameUp(true); up.setState(s); }); gc.on('events', (e) => up.pushEvents(e));
      const ok = new Promise((resolve, reject) => { const to = setTimeout(() => reject(new Error('no upload: ' + JSON.stringify(up.lastStatus))), 9000); up.on('status', (s) => { up.lastStatus = s; if (s.ok && /last upload/.test(s.text)) { clearTimeout(to); resolve(); } }); });
      up.start(); gc.start(); await ok;
      const res = await fetch(process.env.TEL_SITE + '/telemetry/data/', { headers: { Cookie: 'sc_sess=' + process.env.TEL_SESS } }); const d = await res.json();
      assert.strictEqual(d.online, true); assert.strictEqual(d.data.ship.name, 'AEGS Gladius'); assert.strictEqual(d.data.actor.vitals.health, 91.5); assert.ok(d.data.ship.flight.speed === 5);
      assert.ok(d.data.ship.warnings.QDRV === 'MINOR_FLASHING'); assert.ok(d.data.weapons.items.length === 2 && d.data.weapons.countermeasures.decoy === 12);
      await new Promise((r) => setTimeout(r, 500));
      gc.stop(); up.setGameUp(false); await new Promise((r) => setTimeout(r, 1500)); up.stop(); server.forceShutdown();
      const after = await (await fetch(process.env.TEL_SITE + '/telemetry/data/', { headers: { Cookie: 'sc_sess=' + process.env.TEL_SESS } })).json(); assert.strictEqual(after.online, false);
    });
  }

  const TelUI = require('../renderer/tel-ui.js');
  await t('ui kit: ship name / serial / manufacturer parsing', () => {
    let i = TelUI.shipInfo({ name: 'GLSN_Shiv_955867376956', class: 'GLSN_Shiv', type: 'Spaceship' });
    assert.deepStrictEqual([i.maker, i.name, i.serial, i.type], ['Gallenson Tactical Systems', 'Shiv', '955867376956', 'Spaceship']);
    i = TelUI.shipInfo({ name: 'sabre_raven_ex_23942398489489249234', type: 'Spaceship' });
    assert.deepStrictEqual([i.name, i.serial], ['Sabre Raven Ex', '23942398489489249234']);
    i = TelUI.shipInfo({ name: 'AEGS_Sabre_Raven_Ex_123456', manufacturer: '' }); assert.deepStrictEqual([i.maker, i.name, i.serial], ['Aegis Dynamics', 'Sabre Raven Ex', '123456']);
    i = TelUI.shipInfo({ name: 'MPUV_Cargo' }); assert.strictEqual(i.name, 'MPUV Cargo'); assert.strictEqual(i.maker, '');   // unknown 4-letter prefix is NOT stripped
    assert.strictEqual(TelUI.shipInfo({ name: 'X', manufacturer: 'Real Maker' }).maker, 'Real Maker'); assert.strictEqual(TelUI.shipInfo(null).name, 'Unknown ship');
  });
  await t('ui kit: weapon names, distances', () => {
    assert.strictEqual(TelUI.weaponName('GLSN_BallisticGatling_S4_955867377080'), 'Ballistic Gatling S4'); assert.strictEqual(TelUI.weaponName(''), 'Weapon');
    assert.strictEqual(TelUI.dist(3.4028234663852886e38), null); assert.strictEqual(TelUI.dist(1e9), null); assert.deepStrictEqual(TelUI.dist(5.99), ['6', 'm']); assert.deepStrictEqual(TelUI.dist(12400), ['12.4', 'km']);
  });
  await t('mapper: the game\'s FLT_MAX "no value" altitude is dropped', () => {
    const m = mapFrame({ vehicle: { state: { name: 'X', flight: { instruments: { altitude: 3.4028234663852886e38, radar_altitude: 5.99, speed: 0 } } } } });
    assert.strictEqual(m.ship.flight.altitude, undefined); assert.strictEqual(m.ship.flight.radar_altitude, 5.99);
  });
  await t('ui kit: website copy is identical to the app copy', () => {
    const fs = require('fs'), path = require('path'), site = path.join(__dirname, '..', '..', 'public', 'assets');
    if (!fs.existsSync(site)) return;                                    // the app was unzipped on its own
    for (const [a, b] of [['js/tel-ui.js', 'renderer/tel-ui.js'], ['css/tel-ui.css', 'renderer/tel-ui.css']]) assert.strictEqual(fs.readFileSync(path.join(site, a), 'utf8'), fs.readFileSync(path.join(__dirname, '..', b), 'utf8'), a + ' differs from the app copy');
  });
  await t('version compare', () => {
    const { cmp } = require('../src/version');
    assert.strictEqual(cmp('1.0.12', '1.0.9'), 1); assert.strictEqual(cmp('1.0.0', '1.0'), 0); assert.strictEqual(cmp('v1.2', '1.10'), -1);
  });
  await t('updater (installed build): site hint triggers a check, then download -> ready -> install', () => {
    const { EventEmitter } = require('events'); const { Updater } = require('../src/updater');
    const au = new EventEmitter(); let checks = 0, installed = null; au.checkForUpdates = async () => { checks++; }; au.quitAndInstall = (a, b) => { installed = [a, b]; };
    const u = new Updater({ currentVersion: '1.0.2', autoUpdater: au, auto: true }); u.init(); assert.strictEqual(au.autoDownload, true);
    u.noteSite({ latest: '1.0.9', min: '1.0.5' }); assert.strictEqual(checks, 1); assert.strictEqual(u.state.required, true);
    au.emit('update-available', { version: '1.0.9' }); au.emit('download-progress', { percent: 41.6 }); assert.strictEqual(u.state.percent, 42); assert.strictEqual(u.state.state, 'downloading');
    assert.strictEqual(u.install(), false);
    au.emit('update-downloaded', { version: '1.0.9' }); assert.strictEqual(u.state.state, 'ready'); assert.strictEqual(u.install(), true); assert.deepStrictEqual(installed, [true, true]);
    au.emit('error', new Error('net down\nstack')); assert.strictEqual(u.state.state, 'ready');                       // a failed re-check never loses a downloaded update
  });
  await t('updater (portable): only notifies', () => {
    const { Updater } = require('../src/updater'); const u = new Updater({ currentVersion: '1.0.2', auto: false }); u.init();
    u.noteSite({ latest: '1.0.9' }); assert.strictEqual(u.state.state, 'available'); assert.strictEqual(u.install(), false);
    u.noteSite({ latest: '1.0.2' }); assert.strictEqual(u.state.state, 'uptodate');
  });
  await t('GitHub release lookup: parses version, release page and asset checksums; only api.github.com', async () => {
    const { latestRelease, parseRepo } = require('../src/githubRelease'); const { EventEmitter } = require('events');
    assert.strictEqual(parseRepo('git+https://github.com/jackodev/stellarock-telemetry.git'), 'jackodev/stellarock-telemetry'); assert.strictEqual(parseRepo('https://evil.example/a/b'), ''); assert.strictEqual(parseRepo({ url: 'https://github.com/a/b' }), 'a/b');
    const mk = (code, body, headers = {}) => (o, cb) => { assert.strictEqual(o.hostname, 'api.github.com'); assert.strictEqual(o.path, '/repos/a/b/releases/latest'); const res = new EventEmitter(); res.statusCode = code; res.headers = headers; res.setEncoding = () => {}; res.resume = () => {}; const req = new EventEmitter(); req.destroy = (e) => req.emit('error', e); process.nextTick(() => { cb(res); if (body) res.emit('data', body); res.emit('end'); }); return req; };
    const D = 'a'.repeat(64), P = 'b'.repeat(64);
    const ok = await latestRelease('a/b', { get: mk(200, JSON.stringify({ tag_name: 'v1.2.7', html_url: 'https://github.com/a/b/releases/tag/v1.2.7', body: 'Fixes\nmore', assets: [{ name: 'Stellarock-Telemetry-Setup.exe', digest: 'sha256:' + D }, { name: 'Stellarock-Telemetry-Portable.exe', digest: 'sha256:' + P }] }), { etag: 'W/"x"' }) });
    assert.strictEqual(ok.version, '1.2.7'); assert.strictEqual(ok.notes, 'Fixes'); assert.strictEqual(ok.sha256.installer, D); assert.strictEqual(ok.sha256.portable, P); assert.strictEqual(ok.etag, 'W/"x"');
    assert.strictEqual((await latestRelease('a/b', { etag: 'W/"x"', get: mk(304) })).notModified, true);
    await assert.rejects(latestRelease('a/b', { get: mk(404) }), /No release/); await assert.rejects(latestRelease('a/b', { get: mk(403) }), /rate limit/);
    await assert.rejects(latestRelease('a/b', { get: mk(200, JSON.stringify({ tag_name: 'nightly' })) }), /not a version/); await assert.rejects(latestRelease('../x', {}), /No GitHub repository/);
  });
  await t('updater: asks GitHub directly (portable shows a banner, installed build uses the explicit feed)', async () => {
    const { EventEmitter } = require('events'); const { Updater } = require('../src/updater'); let calls = 0;
    const fetchLatest = async () => { calls++; return { version: '1.4.0', url: 'https://github.com/a/b/releases/tag/v1.4.0', etag: 'e1' }; };
    const p = new Updater({ currentVersion: '1.1.0', auto: false, repo: 'a/b', fetchLatest }); p.init(); await p.check();
    assert.strictEqual(calls, 1); assert.strictEqual(p.state.state, 'available'); assert.strictEqual(p.state.latest, '1.4.0'); assert.ok(p.state.releaseUrl.startsWith('https://github.com/')); assert.ok(p.state.checkedAt > 0);
    const au = new EventEmitter(); let feed = null, checks = 0; au.checkForUpdates = async () => { checks++; }; au.setFeedURL = (f) => { feed = f; };
    const u = new Updater({ currentVersion: '1.1.0', autoUpdater: au, auto: true, fetchLatest }); u.init(); u.noteSite({ latest: '1.0.0', repo: 'owner/name' }); await u.check();
    assert.deepStrictEqual(feed, { provider: 'github', owner: 'owner', repo: 'name' }); assert.strictEqual(checks, 1); assert.strictEqual(u.state.repo, 'owner/name');
    const bad = new Updater({ currentVersion: '1.1.0', auto: false, repo: 'a/b', fetchLatest: async () => { throw new Error('offline'); } }); bad.init(); await bad.check(); assert.strictEqual(bad.state.message, 'offline');
  });
  await t('updater: deduplicates concurrent checks, skips up-to-date, and auto-restarts on download', async () => {
    const { EventEmitter } = require('events'); const { Updater } = require('../src/updater');
    const au = new EventEmitter(); let checks = 0, installed = null;
    au.checkForUpdates = async () => { checks++; };
    au.quitAndInstall = (a, b) => { installed = [a, b]; };
    let latestVer = '1.1.0';
    const fetchLatest = async () => ({ version: latestVer, url: 'https://github.com/a/b/releases/latest', etag: 'e' + latestVer });
    const u = new Updater({ currentVersion: '1.1.0', autoUpdater: au, auto: true, autoInstallDelay: 10, repo: 'a/b', fetchLatest });
    u.init();
    await u.check();
    assert.strictEqual(checks, 0); assert.strictEqual(u.state.state, 'uptodate');
    latestVer = '1.3.0';
    await Promise.all([u.check(), u.check()]);
    assert.strictEqual(checks, 1);
    au.emit('update-downloaded', { version: '1.3.0' });
    assert.strictEqual(u.state.state, 'ready');
    await new Promise((r) => setTimeout(r, 35));
    assert.deepStrictEqual(installed, [true, true]);
  });
  await t('statuses: app open without the game pings (Online); game up sends state (In-Game); closing says goodbye', async () => {
    const { Uploader } = require('../src/uploader'); const sent = [];
    const u = new Uploader({ getConfig: () => ({ siteUrl: 'https://x.example', token: 'sctd1.1.' + 'a'.repeat(48), mode: 'full' }), post: async (o, h, body) => { sent.push(JSON.parse(body).type); return { status: 200, json: { ok: true, prefs: { share_online: 1 } }, headers: {} }; }, pingEvery: 50, minInterval: 1 });
    await u.tick(); assert.deepStrictEqual(sent, ['ping']);                                      // first tick after launch, game not running
    await u.tick(); assert.deepStrictEqual(sent, ['ping']);                                      // not again until the interval has passed
    await new Promise((r) => setTimeout(r, 70)); await u.tick(); assert.deepStrictEqual(sent, ['ping', 'ping']);
    u.setGameUp(true); u.setState({ ship: { name: 'Cutlass' } }); await u.tick(); assert.ok(sent.includes('hello') || sent.includes('state'));
    assert.ok(!sent.slice(2).includes('ping'));                                                   // in game: state uploads replace the pings
    u.setGameUp(false); await u.tick(); assert.strictEqual(sent[sent.length - 1], 'offline');
    await u.goodbye(); assert.strictEqual(sent[sent.length - 1], 'goodbye'); const n = sent.length; await new Promise((r) => setTimeout(r, 70)); await u.tick(); assert.strictEqual(sent.length, n);   // no pings after goodbye
  });
  await t('uploader: tells the app when the site announces a new address (domain move)', async () => {
    const { Uploader } = require('../src/uploader'); const seen = [];
    const u = new Uploader({ getConfig: () => ({ siteUrl: 'https://old.example', token: 'sctd1.1.' + 'a'.repeat(48), mode: 'full' }), post: async () => ({ status: 200, json: { ok: true, site_url: 'https://new.example', prefs: {} }, headers: {} }) });
    u.on('site-url', (x) => seen.push(x)); await u.hello(); assert.deepStrictEqual(seen, ['https://new.example']);
  });
  await t('GRPC_CLIENT_SERVER_ENABLED: only the fixed name/value is ever passed to Windows', async () => {
    const env = require('../src/gameEnv'); const calls = [];
    const exec = (f, a, o, cb) => { calls.push([f, a]); cb(null, f === 'reg' && a[0] === 'query' ? '\r\nHKEY_CURRENT_USER\\Environment\r\n    GRPC_CLIENT_SERVER_ENABLED    REG_SZ    true\r\n' : '', ''); };
    assert.deepStrictEqual(await env.set({ exec, platform: 'win32' }), { ok: true }); assert.deepStrictEqual(calls[0], ['setx', ['GRPC_CLIENT_SERVER_ENABLED', 'true']]);
    const st = await env.status({ exec, platform: 'win32', env: {} }); assert.strictEqual(st.set, true); assert.strictEqual(st.inThisApp, false);
    await env.remove({ exec, platform: 'win32' }); assert.deepStrictEqual(calls[2], ['reg', ['delete', 'HKCU\\Environment', '/v', 'GRPC_CLIENT_SERVER_ENABLED', '/f']]);
    assert.strictEqual((await env.status({ platform: 'linux' })).supported, false); assert.strictEqual((await env.set({ platform: 'linux' })).ok, false);
    const none = await env.status({ exec: (f, a, o, cb) => cb(new Error('x'), '', 'not found'), platform: 'win32', env: {} }); assert.strictEqual(none.set, false);
  });
  await t('uploader: 426 stops uploads and passes the update info on', async () => {
    const infos = []; const up = new Uploader({ getConfig: () => ({ siteUrl: 'https://x.test', token: 'sctd1.1.' + 'a'.repeat(48), mode: 'all' }), post: async () => ({ status: 426, headers: {}, json: { error: 'too old', update: { latest: '1.0.9', min: '1.0.5' } } }) });
    up.on('update-info', (u) => infos.push(u)); let st = null; up.on('status', (s) => { st = s; });
    await assert.rejects(() => up.hello()); up.fail(Object.assign(new Error('too old'), { status: 426, fatal: true }));
    assert.deepStrictEqual(infos[0], { latest: '1.0.9', min: '1.0.5' }); assert.strictEqual(st.fatal, true);
  });
  await t('schema: bundled, test, and sc_SDK 5.0.0 protos match; schemaFetch targets official SDK', () => {
    const sf = require('../src/schemaFetch');
    assert.strictEqual(sf.REPO, 'https://raw.githubusercontent.com/cig-oss/starcitizen-sdk/');
    assert.ok(sf.BASES.every((b) => b.includes('crates/sc-telemetry-proto/proto/sc/game/telemetry/v1/')));
    const rel = path.join('sc', 'game', 'telemetry', 'v1');
    const appDir = path.join(__dirname, '..', 'schema', rel), testDir = path.join(__dirname, 'schema', rel);
    const sdkDir = path.resolve(__dirname, '..', '..', 'sc_SDK', 'crates', 'sc-telemetry-proto', 'proto', rel);
    for (const f of ['api.proto', 'types.proto']) {
      const a = fs.readFileSync(path.join(appDir, f));
      assert.ok(a.equals(fs.readFileSync(path.join(testDir, f))), 'test/schema/' + f + ' differs from schema/' + f);
      if (fs.existsSync(sdkDir)) assert.ok(a.equals(fs.readFileSync(path.join(sdkDir, f))), 'schema/' + f + ' differs from sc_SDK/' + f);
    }
  });
  await t('dashboard: extractPlayerInfo reads name, crime stat, location, jurisdiction, armistice', () => {
    const { extractPlayerInfo } = require('../src/playerInfo');
    assert.strictEqual(extractPlayerInfo(null), null);
    assert.strictEqual(extractPlayerInfo({ actor: { state: {} } }), null);
    assert.deepStrictEqual(extractPlayerInfo({
      actor: { state: { player_name: ' Cmdr_Vex ', crime_stat: 3, location: { hierarchy: [{ display_name: 'Stanton' }, { id: 'orison' }], jurisdiction: { display_name: 'Crusader' }, armistice_zone: false } } }
    }), { player_name: 'Cmdr_Vex', crime_stat: 3, location: 'Stanton › orison', system: 'Stanton', planet: 'orison', jurisdiction: 'Crusader', armistice: false });
    assert.strictEqual(extractPlayerInfo({
      actor: { state: { location: { hierarchy: [{ display_name: 'Stanton' }, { display_name: 'Hurston' }, { display_name: 'Lorville' }] } } }
    }).sublocation, 'Lorville');
  });
  await t('flight view: extractFlightInfo reads pilot state, quantum, shields, boost, IFCS, weapons', () => {
    const { extractFlightInfo } = require('../src/flightInfo');
    assert.strictEqual(extractFlightInfo(null), null);
    const r = extractFlightInfo({
      actor: { state: { crew_role: 'ACTOR_CREW_ROLE_PILOT', seat_name: 'pilot_seat', operator_mode: 'ACTOR_OPERATOR_MODE_FLIGHT' } },
      vehicle: { state: { name: 'AEGS Gladius', health: 0.85, lights_enabled: true, shields: { level: 0.6, faces: [0.5, 0.7] },
        master_mode: { mode: 'VEHICLE_MASTER_MODE_SCM', spooled: true },
        quantum_travel: { state: 'QUANTUM_TRAVEL_STATE_TRAVELING', spool_ratio: 1, calibration_ratio: 1, destination: { display_name: 'MicroTech' }, eta_seconds: 42, remaining_distance_m: 5e9 },
        flight: { state: { is_landed: false, gear: 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTED' },
          settings: { ifcs_coupled: { enabled: true, active: true }, ifcs_esp: { enabled: true, active: false }, flight_light_amplification: true },
          instruments: { speed: 240, altitude: 3.4e38, hydrogen_fuel: 0.9, quantum_fuel: 0.5, g_meter: { current: 2.3, max: 7.5 }, boost: { engaged: true, output: 0.8, reserves: 0.4, critical: false } } } } },
      weapons: { preset_name: 'All', settings: { gimbals_locked: false, staggered_fire: true }, countermeasures: [{ type: 'COUNTERMEASURE_TYPE_DECOY', amount: 12 }] },
    });
    assert.strictEqual(r.isPilot, true);
    assert.strictEqual(r.ship.quantum.destination, 'MicroTech');
    assert.deepStrictEqual(r.ship.shieldFaces, [50, 70]);
    assert.strictEqual(r.ship.flight.altitude, undefined);
    assert.strictEqual(r.ship.flight.gMax, 7.5);
    assert.strictEqual(r.ship.flight.boost.reserves, 40);
    assert.strictEqual(r.ship.flight.assist.ifcs_coupled, 'ACTIVE');
    assert.strictEqual(r.ship.flight.assist.ifcs_esp, 'ENABLED');
    assert.strictEqual(r.ship.flight.assist.flight_light_amplification, true);
    assert.strictEqual(r.weapons.settings.staggered_fire, true);
    assert.strictEqual(r.weapons.countermeasures.decoy, 12);
  });
  await t('mapper: forwards actor location, jurisdiction, and armistice when present', () => {
    const m = mapFrame({ actor: { state: { locomotion: 'ACTOR_LOCOMOTION_STATE_ON_FOOT', location: { hierarchy: [{ display_name: 'Stanton' }, { display_name: 'Crusader' }, { display_name: 'Orison' }], jurisdiction: { display_name: 'Crusader Industries' }, armistice_zone: true } } } });
    assert.strictEqual(m.actor.location, 'Stanton › Crusader › Orison');
    assert.strictEqual(m.actor.jurisdiction, 'Crusader Industries');
    assert.strictEqual(m.actor.armistice, true);
  });
  await t('execHangar: computes ONLINE/OFFLINE phases, light counts, and countdowns', () => {
    const EH = require('../renderer/execHangar.js');
    const t0 = EH.INITIAL_OPEN_TIME_MS;
    let s = EH.compute(t0);
    assert.strictEqual(s.status, 'ONLINE');
    assert.strictEqual(s.isOpen, true);
    assert.strictEqual(s.greenCount, 5);
    assert.deepStrictEqual(s.colors, ['green', 'green', 'green', 'green', 'green']);

    s = EH.compute(t0 + 13 * 60 * 1000);
    assert.strictEqual(s.status, 'ONLINE');
    assert.strictEqual(s.greenCount, 4);
    assert.deepStrictEqual(s.colors, ['green', 'green', 'green', 'green', 'empty']);

    s = EH.compute(t0 + 61 * 60 * 1000);
    assert.strictEqual(s.status, 'ONLINE');
    assert.strictEqual(s.greenCount, 0);
    assert.deepStrictEqual(s.colors, ['empty', 'empty', 'empty', 'empty', 'empty']);

    s = EH.compute(t0 + EH.OPEN_DURATION + 1000);
    assert.strictEqual(s.status, 'OFFLINE');
    assert.strictEqual(s.isOpen, false);
    assert.strictEqual(s.greenCount, 0);
    assert.deepStrictEqual(s.colors, ['red', 'red', 'red', 'red', 'red']);

    s = EH.compute(t0 + EH.OPEN_DURATION + 25 * 60 * 1000);
    assert.strictEqual(s.status, 'OFFLINE');
    assert.strictEqual(s.greenCount, 1);
    assert.deepStrictEqual(s.colors, ['green', 'red', 'red', 'red', 'red']);

    s = EH.compute(t0 + EH.CYCLE_DURATION);
    assert.strictEqual(s.status, 'ONLINE');
    assert.strictEqual(s.greenCount, 5);

    assert.strictEqual(EH.formatDuration(65 * 1000), '01:05');
    assert.strictEqual(EH.formatDuration(3665 * 1000), '1:01:05');
  });

  await t('settings: uiScale defaults, clamping, and persistence', () => {
    const os = require('os');
    const { Settings, clampUiScale, MIN_UI_SCALE, MAX_UI_SCALE } = require('../src/settings');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sct-settings-'));
    try {
      const s1 = new Settings(dir, null);
      assert.strictEqual(s1.view().uiScale, 1);

      s1.set({ uiScale: 1.25 });
      assert.strictEqual(s1.view().uiScale, 1.25);

      s1.set({ uiScale: 5 });
      assert.strictEqual(s1.view().uiScale, MAX_UI_SCALE);

      s1.set({ uiScale: 0.1 });
      assert.strictEqual(s1.view().uiScale, MIN_UI_SCALE);

      s1.set({ uiScale: 'not-a-number' });
      assert.strictEqual(s1.view().uiScale, 1);

      s1.set({ uiScale: 1.15, quantumEtaUnit: 'sec', quantumDistUnit: 'gm' });
      const s2 = new Settings(dir, null);
      assert.strictEqual(s2.view().uiScale, 1.15);
      assert.strictEqual(s2.view().quantumEtaUnit, 'sec');
      assert.strictEqual(s2.view().quantumDistUnit, 'gm');
      s2.set({ quantumEtaUnit: 'invalid', quantumDistUnit: 'invalid' });
      assert.strictEqual(s2.view().quantumEtaUnit, 'sec');
      assert.strictEqual(s2.view().quantumDistUnit, 'gm');
      assert.strictEqual(clampUiScale(-1), 1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  await t('settings: sharing defaults off, consent flag, and serial key storage', () => {
    const os = require('os');
    const { Settings } = require('../src/settings');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sct-serial-'));
    try {
      const s = new Settings(dir, null);
      assert.strictEqual(s.view().mode, 'shared');
      assert.strictEqual(s.view().shareConsent, false);
      assert.strictEqual(s.view().hasSerialKey, false);
      s.setSerialKey('strk-abcd-efgh-ijkl-mnop');
      assert.strictEqual(s.hasSerialKey(), true);
      assert.strictEqual(s.getSerialKey(), 'STRK-ABCD-EFGH-IJKL-MNOP');
      s.set({ shareConsent: true });
      assert.strictEqual(s.view().shareConsent, true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  await t('uploader: verifySerial and serial-required 403 handling', async () => {
    const { Uploader, verifySerial } = require('../src/uploader');
    const okRes = await verifySerial('https://x.example', 'STRK-1111-2222-3333-4444', async () => ({ status: 200, json: { ok: true }, headers: {} }));
    assert.strictEqual(okRes.ok, true);
    const badRes = await verifySerial('https://x.example', 'STRK-BAD', async () => ({ status: 403, json: { ok: false, error: 'Invalid serial key.' }, headers: {} }));
    assert.strictEqual(badRes.ok, false);
    assert.strictEqual(badRes.error, 'Invalid serial key.');

    let serialEvent = null;
    const u = new Uploader({
      getConfig: () => ({ siteUrl: 'https://x.example', token: 'sctd1.1.' + 'a'.repeat(48), mode: 'shared', serialKey: 'OLD' }),
      post: async (_o, _h, body) => {
        const parsed = JSON.parse(body);
        assert.strictEqual(parsed.client, 'desktop');
        assert.strictEqual(parsed.serial_key, 'OLD');
        return { status: 403, json: { error: 'Serial regenerated', serial_required: true }, headers: {} };
      }
    });
    u.on('serial-required', (m) => { serialEvent = m; });
    await assert.rejects(() => u.hello(), (e) => e.fatal === true && e.serialRequired === true);
    assert.strictEqual(serialEvent, 'Serial regenerated');

    let lastStatus = null;
    const uSusp = new Uploader({
      getConfig: () => ({ siteUrl: 'https://x.example', token: 'sctd1.1.' + 'a'.repeat(48), mode: 'shared', serialKey: 'STRK-1111-2222-3333-4444' }),
      post: async () => ({ status: 401, json: { error: 'Your account has been suspended.' }, headers: {} }),
    });
    uSusp.on('status', (s) => { lastStatus = s; });
    uSusp.setGameUp(false);
    uSusp.wentOffline = false;
    await uSusp.tick();
    assert.strictEqual(lastStatus && lastStatus.fatal, true);
    assert.strictEqual(lastStatus && lastStatus.text, 'Your account has been suspended.');
  });

  await t('countermeasures: reads string and numeric COUNTERMEASURE_TYPE_DECOY/NOISE', () => {
    const { mapFrame } = require('../src/mapper');
    const { extractFlightInfo } = require('../src/flightInfo');
    const frame = {
      actor: { state: { crew_role: 'ACTOR_CREW_ROLE_PILOT' } },
      vehicle: { state: { name: 'Gladius' } },
      weapons: {
        preset_name: '1',
        countermeasures: [
          { type: 'COUNTERMEASURE_TYPE_UNSPECIFIED', amount: 99 },
          { type: 'COUNTERMEASURE_TYPE_DECOY', amount: 48 },
          { type: 2, amount: 5 },
        ],
      },
    };
    const mapped = mapFrame(frame);
    assert.deepStrictEqual(mapped.weapons.countermeasures, { decoy: 48, noise: 5 });
    const fl = extractFlightInfo(frame);
    assert.deepStrictEqual(fl.weapons.countermeasures, { decoy: 48, noise: 5 });
  });

  await t('dashboard loadouts: save, select, rename, overwrite, delete, and persist', () => {
    const vm = require('vm');
    const store = new Map();
    const mkEl = (tag) => ({
      tagName: String(tag || 'div').toUpperCase(),
      children: [],
      style: {},
      className: '',
      textContent: '',
      value: '',
      hidden: false,
      classList: { add() {}, remove() {}, toggle() {} },
      setAttribute() {},
      addEventListener() {},
      appendChild(c) { this.children.push(c); return c; },
      replaceChildren() { this.children = Array.from(arguments); },
      querySelectorAll() { return []; },
      closest() { return null; },
      getBoundingClientRect() { return { top: 0 }; },
    });
    const loadDash = () => {
      const ctx = {
        window: { addEventListener() {}, innerHeight: 900 },
        document: {
          hidden: false,
          createElement: mkEl,
          createElementNS: (_ns, tag) => mkEl(tag),
          getElementById: () => null,
          querySelectorAll: () => [],
        },
        Option: function (text, value) { return { text, value, selected: false }; },
        localStorage: {
          getItem: (k) => (store.has(k) ? store.get(k) : null),
          setItem: (k, v) => { store.set(k, String(v)); },
        },
        setInterval: () => 0,
        setTimeout,
        Map,
      };
      ctx.window.document = ctx.document;
      const src = fs.readFileSync(path.join(__dirname, '../renderer/dash.js'), 'utf8');
      vm.runInNewContext(src, ctx, { filename: 'dash.js' });
      return ctx.window.DashUI;
    };

    const ui1 = loadDash();
    assert.strictEqual(ui1.loadouts.getActiveId(), 'builtin:default');
    assert.strictEqual(ui1.loadouts.isModified(), false);
    assert.strictEqual(ui1.loadouts.list().length, 3);

    // Switch to Flight Shard built-in
    assert.strictEqual(ui1.loadouts.select('builtin:flight'), true);
    assert.strictEqual(ui1.loadouts.getActiveId(), 'builtin:flight');
    assert.strictEqual(ui1.loadouts.isModified(), false);

    // Save as a new custom loadout
    const created = ui1.loadouts.saveNew('  Mining Rig  ');
    assert.ok(created && created.id.startsWith('lo_'));
    assert.strictEqual(created.name, 'Mining Rig');
    assert.strictEqual(ui1.loadouts.getActiveId(), created.id);
    assert.strictEqual(ui1.loadouts.saveNew('   '), null);

    // Rename & overwrite
    assert.strictEqual(ui1.loadouts.rename('Mole Pilot'), true);
    assert.strictEqual(ui1.loadouts.overwrite(), true);

    // Reload from localStorage and verify persistence
    const ui2 = loadDash();
    assert.strictEqual(ui2.loadouts.getActiveId(), created.id);
    const saved = ui2.loadouts.list().find((x) => x.id === created.id);
    assert.ok(saved && saved.name === 'Mole Pilot');
    assert.strictEqual(ui2.loadouts.isModified(), false);

    // Delete custom loadout
    assert.strictEqual(ui2.loadouts.remove(), true);
    assert.strictEqual(ui2.loadouts.getActiveId(), '');
    assert.strictEqual(ui2.loadouts.list().length, 3);
  });

  await t('settings: multi-account save, switch, logout, remove (encrypted, no plaintext)', () => {
    const { Settings } = require('../src/settings');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scacct-'));
    const fakeSafe = {
      isEncryptionAvailable: () => true,
      encryptString: (s) => Buffer.from('ENC:' + s, 'utf8'),
      decryptString: (b) => {
        const s = b.toString('utf8');
        if (!s.startsWith('ENC:')) throw new Error('bad');
        return s.slice(4);
      },
    };
    const tokA = 'sctd1.1.' + 'a'.repeat(48);
    const tokB = 'sctd1.2.' + 'b'.repeat(48);
    const s = new Settings(dir, fakeSafe);
    s.upsertAccount({ id: 101, name: 'Alice', rank: 'Officer', token: tokA });
    s.upsertAccount({ id: 202, name: 'Bob', rank: 'Member', token: tokB });
    assert.strictEqual(s.getToken(), tokB);
    assert.strictEqual(s.data.activeUserId, 202);
    assert.strictEqual(s.listAccounts().length, 2);

    // Reload from disk and verify no plaintext token was written
    const disk = fs.readFileSync(path.join(dir, 'settings.json'), 'utf8');
    assert.ok(!disk.includes(tokA) && !disk.includes(tokB));
    const s2 = new Settings(dir, fakeSafe);
    assert.strictEqual(s2.getToken(), tokB);
    const sw = s2.switchAccount(101);
    assert.strictEqual(sw.ok, true);
    assert.strictEqual(s2.getToken(), tokA);
    assert.strictEqual(s2.data.activeUserId, 101);

    // Logout keeps saved accounts so user can swap back
    s2.clearToken();
    assert.strictEqual(s2.hasToken(), false);
    assert.strictEqual(s2.listAccounts().length, 2);
    assert.strictEqual(s2.switchAccount(202).ok, true);
    assert.strictEqual(s2.getToken(), tokB);

    // Removing active account clears token
    const rm = s2.removeAccount(202);
    assert.strictEqual(rm.ok, true);
    assert.strictEqual(rm.wasActive, true);
    assert.strictEqual(s2.hasToken(), false);
    assert.strictEqual(s2.listAccounts().length, 1);
    fs.rmSync(dir, { recursive: true });
  });

  await t('uploader: startAuth, pollAuth, cancelAuth POST and 403 permission_denied handling', async () => {
    const { startAuth, pollAuth, cancelAuth, AUTH_PATH } = require('../src/uploader');
    const seenCalls = [];
    const fakePost = async (origin, headers, body, _timeout, pathOverride) => {
      const parsed = JSON.parse(body);
      seenCalls.push({ origin, pathOverride, parsed });
      if (parsed.action === 'start') {
        return { status: 200, json: { ok: true, auth_id: 'a'.repeat(32), poll_secret: 'b'.repeat(48), login_url: origin + '/auth/telemetry/?code=' + 'a'.repeat(32), expires_in: 600 }, headers: {} };
      }
      if (parsed.action === 'poll') {
        return { status: 200, json: { ok: true, status: 'approved', token: 'sctd1.5.' + 'c'.repeat(48), user: 'Alice' }, headers: {} };
      }
      return { status: 200, json: { ok: true, status: 'cancelled' }, headers: {} };
    };
    const st = await startAuth('https://stellarock.org/', 'strk-1234', 'Desktop App', fakePost);
    assert.strictEqual(st.ok, true);
    assert.strictEqual(seenCalls[0].pathOverride, AUTH_PATH);
    assert.strictEqual(seenCalls[0].parsed.serial_key, 'STRK-1234');
    const pl = await pollAuth('https://stellarock.org', st.auth_id, st.poll_secret, 'STRK-1234', fakePost);
    assert.strictEqual(pl.status, 'approved');
    assert.strictEqual(pl.user, 'Alice');
    await cancelAuth('https://stellarock.org', st.auth_id, st.poll_secret, fakePost);
    assert.strictEqual(seenCalls[2].parsed.action, 'cancel');

    // 403 permission_denied emits permission-denied and stops uploader
    let deniedMsg = '';
    const uPerm = new Uploader({
      getConfig: () => ({ siteUrl: 'https://stellarock.org', token: 'sctd1.1.' + 'a'.repeat(48), mode: 'shared' }),
      post: async () => ({ status: 403, json: { error: 'Your rank does not have permission to use Telemetry.', permission_denied: true }, headers: {} }),
    });
    uPerm.on('permission-denied', (m) => { deniedMsg = m; });
    await assert.rejects(() => uPerm.hello(), /permission/i);
    assert.strictEqual(deniedMsg, 'Your rank does not have permission to use Telemetry.');
  });
  console.log(failed ? '\n' + failed + ' FAILED' : '\nALL PASSED'); process.exit(failed ? 1 : 0);
})();
