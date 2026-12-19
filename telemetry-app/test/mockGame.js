'use strict';
// Fake Star Citizen telemetry server (gRPC over cleartext HTTP/2) used by the tests and for trying the app without the game.
//   node test/mockGame.js      -> listens on 127.0.0.1:2942
const path = require('path');
const grpc = require('@grpc/grpc-js');
const protoLoader = require('@grpc/proto-loader');

const PASSPHRASE = 'test-pass-phrase';
/** opts: { passphrase } - like the real game, every call must send `authorization: Bearer <passphrase>`. */
function start(port = 2942, intervalMs = 50, opts = {}) {
  const pass = opts.passphrase === undefined ? PASSPHRASE : opts.passphrase;
  const seen = { triggers: [], auth: [] };
  const authed = (call) => { const v = call.metadata.get('authorization')[0]; seen.auth.push(v); return v === 'Bearer ' + pass; };
  const actions = [{ action_name: 'v_deploy_landing_system', category: 'Vehicle', holdable: false }, { action_name: 'v_invoke_ping', category: 'Vehicle', holdable: true }];
  const dir = path.join(__dirname, 'schema');
  const def = protoLoader.loadSync(['sc/game/telemetry/v1/api.proto'], { keepCase: true, longs: Number, enums: String, defaults: true, oneofs: true, includeDirs: [dir] });
  const svc = grpc.loadPackageDefinition(def).sc.game.telemetry.v1.GameTelemetryService.service;
  const server = new grpc.Server(); let t = 0;
  const denied = { code: grpc.status.UNAUTHENTICATED, details: 'bad passphrase' };
  server.addService(svc, {
    ListTriggerableActions(call, cb) { if (!authed(call)) return cb(denied); cb(null, { actions }); },
    TriggerGameAction(call, cb) {
      if (!authed(call)) return cb(denied);
      const r = call.request; seen.triggers.push({ name: r.action_name, hold_ms: r.hold_ms });
      const a = actions.find((x) => x.action_name === r.action_name);
      if (!a) return cb(null, { status: 'TRIGGER_GAME_ACTION_STATUS_UNKNOWN_ACTION', message: 'unknown' });
      if (r.hold_ms && !a.holdable) return cb(null, { status: 'TRIGGER_GAME_ACTION_STATUS_HOLD_NOT_ALLOWED', message: '' });
      cb(null, { status: 'TRIGGER_GAME_ACTION_STATUS_OK', message: '' });
    },
    TelemetryStream(call) {
      if (!authed(call)) return call.emit('error', denied);
      const timer = setInterval(() => {
        t++;
        const frame = {
          header: { sequence: t, game_time_unix_ms: 1700000000000 + t * 50 }, game: { state: 'GAME_STATE_IN_GAME', menu_open: false, game_mode: 'PU' },
          actor: { vitals: { health: { current: 91.5, max: 100 }, oxygen: { current: 98, max: 100 }, hunger: { current: 42, max: 100 }, thirst: { current: 37, max: 100 }, body_temperature: { current: 36.8, max: 45 }, heart_rate: 70 + (t % 5), gravity: 1.0, pressure: 1.0, intoxication_level: 0 },
            state: { locomotion: 'ACTOR_LOCOMOTION_STATE_SEATED', crew_role: 'ACTOR_CREW_ROLE_PILOT', seat_name: 'pilot_seat', uec_balance: 250000 + t, player_name: 'Tester', crime_stat: 0,
              location: { hierarchy: [{ id: 'stanton', display_name: 'Stanton' }, { id: 'crusader', display_name: 'Crusader' }, { id: 'orison', display_name: 'Orison' }], jurisdiction: { id: 'crusader', display_name: 'Crusader Industries' }, armistice_zone: true },
              tracked_contract: t === 1 ? { revision: 7, details: { contract_id: 'c1', title: 'Cargo run', giver_name: 'Eckhart', objectives_completed: 1, objectives_total: 3 } } : { revision: 7 } },
            environment: { external_temperature: 21, ambient_radiation_rate: 0.1, breathable_atmosphere: true } },
          vehicle: { state: { name: 'AEGS Gladius', class_name: 'AEGS_Gladius', manufacturer: 'Aegis Dynamics', type: 'VEHICLE_TYPE_SPACESHIP', lights_enabled: true, health: 1,
            doors: { open_state: 'DOOR_OPEN_STATE_CLOSED', lock_state: 'DOOR_LOCK_STATE_LOCKED' },
            annunciators: { pwr: 'ANNUNCIATOR_STATE_NOMINAL', wpn: 'ANNUNCIATOR_STATE_NOMINAL', qdrv: 'ANNUNCIATOR_STATE_MINOR_FLASHING', misl: 'ANNUNCIATOR_STATE_OFF' },
            power: { powerplants: true, engines: true, weapons: true, shield_generators: true, sensors: false },
            shields: { level: 0.75, faces: [0.7, 0.8] }, master_mode: { mode: 'VEHICLE_MASTER_MODE_SCM', spooled: false },
            quantum_travel: { state: 'QUANTUM_TRAVEL_STATE_ALIGNING', spool_ratio: 0.72, calibration_ratio: 0.48, destination: { id: 'mic_l1', display_name: 'MIC-L1 Shallow Frontier' }, eta_seconds: 94, remaining_distance_m: 12450000000 },
            flight: { state: { is_landed: false, gear: 'VEHICLE_COMPONENT_DEPLOYMENT_STATE_RETRACTED' },
              settings: { ifcs_coupled: { enabled: true, active: true }, ifcs_esp: { enabled: true, active: false }, ifcs_cruise_mode: { enabled: false, active: false }, ifcs_spacebreak_enables_boost: true, course_prediction: false },
              instruments: { speed: 5, hydrogen_fuel: 0.8, quantum_fuel: 0.66, g_meter: { current: 1.1, max: 9 }, boost: { engaged: false, output: 0, reserves: 1, critical: false }, altitude: 1500 + t, radar_altitude: 1400, vertical_speed_indicator: 0.5, atmospheric_density: 0.8, heading: 90 } } } },
          weapons: { settings: { gimbals_locked: false, staggered_fire: true, use_lag_pips: true, precision_lines: false }, preset_index: 1, preset_name: 'group1', weapons: [{ name: 'S3 Laser Repeater', is_powered: true, ready_to_fire: true }, { name: 'S2 Cannon', is_powered: true, ready_to_fire: false }],
            countermeasures: [{ type: 'COUNTERMEASURE_TYPE_DECOY', amount: 12 }, { type: 'COUNTERMEASURE_TYPE_NOISE', amount: 8 }] },
          turret: { light_amplification: false }, force_feedback: { angular: { x: { resistance: 0.4, damping: 0.2 } }, gunfire: 0, stick_shaker: 0 },
        };
        if (t === 5) frame.events = { events: [{ type: 'GAME_EVENT_TYPE_ACTOR_ENTER_SEAT' }] };
        call.write(frame);
      }, intervalMs);
      call.on('cancelled', () => clearInterval(timer)); call.on('error', () => clearInterval(timer)); call.on('close', () => clearInterval(timer));
    },
  });
  return new Promise((resolve, reject) => server.bindAsync('127.0.0.1:' + port, grpc.ServerCredentials.createInsecure(), (err, p) => err ? reject(err) : resolve({ server, port: p, seen })));
}
module.exports = { start, PASSPHRASE };
if (require.main === module) start().then(({ port }) => console.log('mock game telemetry on 127.0.0.1:' + port));
