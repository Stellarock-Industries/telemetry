'use strict';
/**
 * Panels: data side. Pure functions only (no DOM), so it also loads in Node for the tests.
 *  - CATALOG: every telemetry field a widget can show, with sensible units / ranges.
 *  - get / number / pretty / stateColor: read a value out of a raw frame safely.
 *  - TEMPLATES: the built-in pages (Flight, Combat, Survival, Blank).
 * A "source" is a dotted path into the raw telemetry frame, e.g. vehicle.state.flight.instruments.speed.
 * Selectors: name[last] picks the last array item, name[type=DECOY] the item whose `type` ends with DECOY.
 */
(function (root) {
  var P = {};
  var INS = 'vehicle.state.flight.instruments.', FS = 'vehicle.state.flight.settings.', AN = 'vehicle.state.annunciators.', PW = 'vehicle.state.power.', QT = 'vehicle.state.quantum_travel.';
  var V = 'actor.vitals.', ST = 'actor.state.', EN = 'actor.environment.';
  function c(path, label, group, kind, o) { var e = { path: path, label: label, group: group, kind: kind }; for (var k in (o || {})) e[k] = o[k]; return e; }
  var pct = { unit: '%', scale: 100, min: 0, max: 100, dec: 0 };
  var gaugePct = { unit: '%', asPct: true, dec: 0 };
  var CATALOG = [
    c(INS + 'speed', 'Speed', 'Flight', 'num', { unit: 'm/s', min: 0, max: 1400, dec: 0 }),
    c(INS + 'altitude', 'Altitude', 'Flight', 'num', { unit: 'm', min: 0, max: 100000, dec: 0 }),
    c(INS + 'radar_altitude', 'Radar altitude', 'Flight', 'num', { unit: 'm', min: 0, max: 10000, dec: 0 }),
    c(INS + 'vertical_speed_indicator', 'Vertical speed', 'Flight', 'num', { unit: 'm/s', min: -200, max: 200, dec: 1 }),
    c(INS + 'heading', 'Heading', 'Flight', 'num', { unit: '°', min: 0, max: 360, dec: 0 }),
    c(INS + 'g_meter', 'G-force', 'Flight', 'num', { unit: 'G', dec: 1 }),
    c(INS + 'atmospheric_density', 'Atmospheric density', 'Flight', 'num', { min: 0, max: 2, dec: 2 }),
    c(INS + 'hydrogen_fuel', 'Hydrogen fuel', 'Flight', 'num', pct),
    c(INS + 'quantum_fuel', 'Quantum fuel', 'Flight', 'num', pct),
    c(INS + 'boost.output', 'Boost output', 'Flight', 'num', pct),
    c(INS + 'boost.reserves', 'Boost reserves', 'Flight', 'num', pct),
    c(INS + 'boost.engaged', 'Boost engaged', 'Flight', 'bool'),
    c(INS + 'boost.critical', 'Boost critical', 'Flight', 'bool', { invert: true }),
    c('vehicle.state.flight.state.is_landed', 'Landed', 'Flight', 'bool'),
    c('vehicle.state.flight.state.gear', 'Landing gear', 'Flight', 'enum'),
    c('vehicle.state.flight.state.vtol', 'VTOL', 'Flight', 'enum'),
    c('vehicle.state.flight.state.transformation', 'Transformation', 'Flight', 'enum'),
    c('vehicle.state.master_mode.mode', 'Master mode', 'Flight', 'enum'),
    c('vehicle.state.master_mode.spooled', 'Master mode spooled', 'Flight', 'bool'),
    c('vehicle.state.lights_enabled', 'Lights', 'Flight', 'bool'),

    c('vehicle.state.health', 'Hull', 'Ship', 'num', { unit: '%', scale: 100, min: 0, max: 100, dec: 0, warnLow: 25 }),
    c('vehicle.state.shields.level', 'Shields', 'Ship', 'num', { unit: '%', scale: 100, min: 0, max: 100, dec: 0, warnLow: 20 }),
    c('vehicle.state.shields.faces.0', 'Shield face 1 (Front)', 'Ship', 'num', { unit: '%', scale: 100, min: 0, max: 100, dec: 0 }),
    c('vehicle.state.shields.faces.1', 'Shield face 2 (Back)', 'Ship', 'num', { unit: '%', scale: 100, min: 0, max: 100, dec: 0 }),
    c('vehicle.state.shields.faces.2', 'Shield face 3 (Left)', 'Ship', 'num', { unit: '%', scale: 100, min: 0, max: 100, dec: 0 }),
    c('vehicle.state.shields.faces.3', 'Shield face 4 (Right)', 'Ship', 'num', { unit: '%', scale: 100, min: 0, max: 100, dec: 0 }),
    c('vehicle.state.name', 'Ship name', 'Ship', 'text'),
    c('vehicle.state.class_name', 'Ship class', 'Ship', 'text'),
    c('vehicle.state.manufacturer', 'Manufacturer', 'Ship', 'text'),
    c('vehicle.state.type', 'Vehicle type', 'Ship', 'enum'),
    c('vehicle.state.doors.open_state', 'Doors open state', 'Ship', 'enum'),
    c('vehicle.state.doors.lock_state', 'Doors lock state', 'Ship', 'enum'),
  ];
  [['pwr', 'PWR'], ['wpn', 'WPN'], ['thr', 'THR'], ['shld', 'SHLD'], ['cool', 'COOL'], ['qdrv', 'QDRV'], ['radr', 'RADR'], ['prox', 'PROX'], ['hit', 'HIT'], ['misl', 'MISL']].forEach(function (a) { CATALOG.push(c(AN + a[0], 'Annunciator ' + a[1], 'Warnings', 'enum')); });
  [['powerplants', 'Powerplants'], ['engines', 'Engines'], ['weapons', 'Weapons'], ['coolers', 'Coolers'], ['life_support', 'Life support'], ['gravity_generators', 'Gravity generators'], ['sensors', 'Sensors'], ['shield_generators', 'Shield generators'], ['shield_emitters', 'Shield emitters']].forEach(function (a) { CATALOG.push(c(PW + a[0], 'Power: ' + a[1], 'Power', 'bool')); });
  [['ifcs_coupled', 'Coupled'], ['ifcs_esp', 'ESP'], ['ifcs_gravity_compensation', 'Gravity compensation'], ['ifcs_g_safe', 'G-safe'], ['ifcs_cruise_mode', 'Cruise mode'], ['ifcs_speed_limiter', 'Speed limiter'], ['ifcs_proximity_assist', 'Proximity assist'], ['ifcs_proximity_assist_landing', 'Proximity assist (landing)'], ['ifcs_stability', 'Stability'], ['ifcs_core', 'Core'], ['ifcs_wind_compensation', 'Wind compensation'], ['ifcs_command_behaviour', 'Command behaviour']].forEach(function (a) { CATALOG.push(c(FS + a[0], 'IFCS ' + a[1], 'Flight assist', 'enum')); });
  [['ifcs_spacebreak_enables_boost', 'Spacebrake enables boost'], ['course_prediction', 'Course prediction'], ['advanced_hud_enabled_scm', 'Advanced HUD (SCM)'], ['advanced_hud_enabled_nav', 'Advanced HUD (NAV)'], ['flight_light_amplification', 'Light amplification']].forEach(function (a) { CATALOG.push(c(FS + a[0], a[1], 'Flight assist', 'bool')); });
  CATALOG.push(
    c(QT + 'state', 'Quantum state', 'Quantum', 'enum'),
    c(QT + 'spool_ratio', 'Quantum spool', 'Quantum', 'num', pct),
    c(QT + 'calibration_ratio', 'Quantum calibration', 'Quantum', 'num', pct),
    c(QT + 'destination.display_name', 'Quantum destination', 'Quantum', 'text'),
    c(QT + 'eta_seconds', 'Quantum ETA', 'Quantum', 'num', { unit: 's', min: 0, max: 600, dec: 0 }),
    c(QT + 'remaining_distance_m', 'Quantum distance left', 'Quantum', 'num', { unit: 'km', scale: 0.001, min: 0, max: 100000, dec: 0 }),

    c(V + 'health', 'Health', 'Vitals', 'num', gaugePct),
    c(V + 'oxygen', 'Oxygen', 'Vitals', 'num', gaugePct),
    c(V + 'hunger', 'Hunger', 'Vitals', 'num', gaugePct),
    c(V + 'thirst', 'Thirst', 'Vitals', 'num', gaugePct),
    c(V + 'body_temperature', 'Body temperature', 'Vitals', 'num', { unit: '°C', min: 30, max: 45, dec: 1 }),
    c(V + 'heart_rate', 'Heart rate', 'Vitals', 'num', { unit: 'bpm', min: 40, max: 200, dec: 0 }),
    c(V + 'gravity', 'Gravity', 'Vitals', 'num', { unit: 'G', min: 0, max: 3, dec: 2 }),
    c(V + 'pressure', 'Pressure', 'Vitals', 'num', { unit: 'atm', min: 0, max: 2, dec: 2 }),
    c(V + 'intoxication_level', 'Intoxication', 'Vitals', 'num', { min: 0, max: 3, dec: 0 }),
    c(EN + 'external_temperature', 'Outside temperature', 'Environment', 'num', { unit: '°C', min: -100, max: 100, dec: 0 }),
    c(EN + 'ambient_radiation_rate', 'Radiation', 'Environment', 'num', { min: 0, max: 10, dec: 2 }),
    c(EN + 'breathable_atmosphere', 'Breathable atmosphere', 'Environment', 'bool'),

    c(ST + 'player_name', 'Player name', 'Player', 'text'),
    c(ST + 'locomotion', 'Stance', 'Player', 'enum'),
    c(ST + 'crew_role', 'Crew role', 'Player', 'enum'),
    c(ST + 'seat_name', 'Seat', 'Player', 'text'),
    c(ST + 'operator_mode', 'Operator mode', 'Player', 'enum'),
    c(ST + 'uec_balance', 'aUEC balance', 'Player', 'num', { unit: 'aUEC', dec: 0, min: 0, max: 1000000 }),
    c(ST + 'crime_stat', 'Crime stat', 'Player', 'num', { min: 0, max: 5, dec: 0, invert: true }),
    c(ST + 'location.hierarchy[last].display_name', 'Location', 'Player', 'text'),
    c(ST + 'location.jurisdiction.display_name', 'Jurisdiction', 'Player', 'text'),
    c(ST + 'location.armistice_zone', 'Armistice zone', 'Player', 'bool'),
    c(ST + 'tracked_contract.details.title', 'Contract title', 'Contract', 'text'),
    c(ST + 'tracked_contract.details.current_objective.text', 'Contract objective', 'Contract', 'text'),
    c(ST + 'tracked_contract.details.objectives_completed', 'Objectives done', 'Contract', 'num', { min: 0, max: 10, dec: 0 }),
    c(ST + 'tracked_contract.details.objectives_total', 'Objectives total', 'Contract', 'num', { min: 0, max: 10, dec: 0 }),

    c('weapons.preset_name', 'Weapon preset', 'Weapons', 'text'),
    c('weapons.countermeasures[type=DECOY].amount', 'Decoys', 'Weapons', 'num', { min: 0, max: 20, dec: 0 }),
    c('weapons.countermeasures[type=NOISE].amount', 'Noise', 'Weapons', 'num', { min: 0, max: 20, dec: 0 }),
    c('weapons.settings.gimbals_locked', 'Gimbals locked', 'Weapons', 'bool'),
    c('weapons.settings.staggered_fire', 'Staggered fire', 'Weapons', 'bool'),
    c('turret.light_amplification', 'Turret light amplification', 'Weapons', 'bool'),

    c('game.state', 'Game state', 'Game', 'enum'),
    c('game.game_mode', 'Game mode', 'Game', 'text'),
    c('game.menu_open', 'Menu open', 'Game', 'bool', { invert: true }),
    c('game.debug.fps', 'FPS (needs debug option)', 'Game', 'num', { unit: 'fps', min: 0, max: 200, dec: 0 }),
    c('game.debug.network.ping_ms', 'Ping (needs debug option)', 'Game', 'num', { unit: 'ms', min: 0, max: 500, dec: 0 }),
    c('header.sequence', 'Frame sequence', 'Game', 'num', { dec: 0, min: 0, max: 1e9 })
  );
  var BY_PATH = {}; CATALOG.forEach(function (e) { BY_PATH[e.path] = e; });

  /* ---------------------------------------------------------------- reading values */
  var PART = /^([A-Za-z0-9_]+)(?:\[([A-Za-z0-9_]+)(?:=([A-Za-z0-9_\-]+))?\])?$/;
  /** The raw value at `path` in a frame, or undefined. Never throws. */
  function get(frame, path) {
    var cur = frame; var parts = String(path || '').split('.');
    if (!path) return undefined;
    for (var i = 0; i < parts.length; i++) {
      if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
      var m = PART.exec(parts[i]); if (!m) return undefined;
      if (m[1] === '__proto__' || m[1] === 'constructor' || m[1] === 'prototype') return undefined;
      cur = cur[m[1]];
      if (m[2]) {
        if (!Array.isArray(cur)) return undefined;
        if (m[2] === 'last') cur = cur[cur.length - 1];
        else cur = cur.find(function (x) { return x && x[m[2]] !== undefined && String(x[m[2]]).slice(-String(m[3]).length) === String(m[3]); });
      }
    }
    if (typeof cur === 'number' && Math.abs(cur) >= 1e30) return null;     // the game's "no value" marker
    if (cur && typeof cur === 'object' && typeof cur.enabled === 'boolean' && typeof cur.active === 'boolean') return cur.active ? 'ACTIVE' : cur.enabled ? 'ENABLED' : 'OFF';   // Availability
    return cur;
  }
  /**
   * The number a bar / gauge / value / graph shows for widget `w`:  { n, min, max } with n === null when there is no value.
   * Handles plain numbers and {current,max} gauges (as raw or as percent), applies opts.scale and the min/max range.
   */
  function number(frame, w) {
    var o = w.opts || {}, raw = get(frame, w.src), n = null, gmax = null, scale = typeof o.scale === 'number' ? o.scale : 1;
    if (typeof raw === 'number') n = raw * scale;
    else if (raw && typeof raw === 'object' && typeof raw.current === 'number') {
      if (o.asPct) n = raw.max > 0 ? raw.current / raw.max * 100 : null; else { n = raw.current * scale; gmax = raw.max * scale; }
    }
    var min = typeof o.min === 'number' ? o.min : 0, max = typeof o.max === 'number' ? o.max : (gmax !== null ? gmax : (o.asPct ? 100 : 100));
    if (max === min) max = min + 1;
    return { n: n === null || !isFinite(n) ? null : n, min: min, max: max };
  }
  var PREFIXES = /^(VEHICLE_COMPONENT_DEPLOYMENT_STATE_|VEHICLE_MASTER_MODE_|VEHICLE_TYPE_|ACTOR_LOCOMOTION_STATE_|ACTOR_CREW_ROLE_|ACTOR_OPERATOR_MODE_|QUANTUM_TRAVEL_STATE_|GAME_STATE_|ANNUNCIATOR_STATE_|DOOR_OPEN_STATE_|DOOR_LOCK_STATE_|COUNTERMEASURE_TYPE_)/;
  /** "VEHICLE_COMPONENT_DEPLOYMENT_STATE_DEPLOYED" -> "Deployed"; booleans -> On / Off; numbers rounded. */
  function pretty(v, o) {
    if (v === null || v === undefined) return '–';
    if (typeof v === 'boolean') return v ? 'On' : 'Off';
    if (typeof v === 'number') return fmt(v, o && o.dec !== undefined ? o.dec : 1);
    if (typeof v === 'object') return '–';
    var s = String(v).replace(PREFIXES, ''); if (s === 'UNSPECIFIED' || s === '') return '–';
    return /^[A-Z0-9_]+$/.test(s) ? s.charAt(0) + s.slice(1).toLowerCase().replace(/_(\w)/g, function (_, ch) { return ' ' + ch.toUpperCase(); }) : s;
  }
  function fmt(n, dec) { if (typeof n !== 'number' || !isFinite(n)) return '–'; var d = Math.max(0, Math.min(4, dec === undefined ? 1 : dec)); return n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: d }); }
  /**
   * Status colour for a light: 'green' | 'amber' | 'red' | 'blue' | 'dim' | 'white', plus whether it should blink.
   * `invert` swaps good and bad for booleans (e.g. "boost critical" is bad when true).
   */
  function stateColor(v, invert) {
    var blink = false, col;
    if (v === null || v === undefined) return { color: 'dim', blink: false };
    if (typeof v === 'boolean') col = invert ? (v ? 'red' : 'green') : (v ? 'green' : 'dim');
    else if (typeof v === 'number') col = v > 0 ? (invert ? 'red' : 'green') : 'dim';
    else {
      var s = String(v).replace(PREFIXES, '').toUpperCase(); blink = /FLASHING/.test(s);
      if (/MAJOR|CRITICAL/.test(s)) col = 'red'; else if (/MINOR|DEPLOYING|RETRACTING|ALIGNING|COOLDOWN/.test(s)) col = 'amber';
      else if (/^(NOMINAL|ACTIVE|DEPLOYED|UNLOCKED|OPENED|IN_GAME|TRAVELING|IN_FLIGHT)$/.test(s)) col = 'green';
      else if (s === 'ENABLED' || s === 'IDLE' || s === 'SCM' || s === 'NAVIGATION') col = 'blue';
      else if (/^(OFF|RETRACTED|CLOSED|UNSPECIFIED|)$/.test(s)) col = 'dim'; else col = 'white';
    }
    return { color: col, blink: blink };
  }

  /* ---------------------------------------------------------------- templates */
  var seq = 0; function wid() { seq += 1; return 'w' + Date.now().toString(36) + seq; }
  function W(type, x, y, w, h, title, src, opts) { return { id: wid(), type: type, x: x, y: y, w: w, h: h, title: title || '', src: src || '', opts: opts || {} }; }
  /** The catalog defaults (unit, scale, range...) for a source, as widget opts. */
  function defaultsFor(src) {
    var e = BY_PATH[src], o = {}; if (!e) return o;
    ['unit', 'scale', 'min', 'max', 'dec', 'warnLow', 'warnHigh', 'asPct', 'invert'].forEach(function (k) { if (e[k] !== undefined) o[k] = e[k]; });
    return o;
  }
  function S(type, x, y, w, h, src, title, extra) { var o = defaultsFor(src); for (var k in (extra || {})) o[k] = extra[k]; return W(type, x, y, w, h, title || (BY_PATH[src] && BY_PATH[src].label) || '', src, o); }
  function page(name, accent, widgets) { return { id: 'p' + Date.now().toString(36) + (seq++), name: name, accent: accent || '#d4a73a', scale: 1, widgets: widgets }; }

  var TEMPLATES = {
    flight: { name: 'Flight', build: function () {
      var w = [];
      w.push(S('value', 0, 0, 3, 2, INS + 'speed', 'Speed', { big: true }), S('graph', 3, 0, 5, 2, INS + 'speed', 'Speed history', { win: 60, group: 'graphs' }),
        S('gauge', 8, 0, 2, 2, INS + 'g_meter', 'G-force', { min: 0, max: 12 }), S('gauge', 10, 0, 2, 2, INS + 'heading', 'Heading'));
      w.push(S('value', 0, 2, 3, 2, INS + 'altitude', 'Altitude'), S('value', 3, 2, 3, 2, INS + 'radar_altitude', 'Radar altitude'), S('value', 6, 2, 2, 2, INS + 'vertical_speed_indicator', 'Vertical speed'),
        S('text', 8, 2, 2, 2, 'vehicle.state.master_mode.mode', 'Master mode'), S('light', 10, 2, 2, 2, 'vehicle.state.flight.state.gear', 'Landing gear'));
      w.push(S('bar', 0, 4, 3, 1, 'vehicle.state.health', 'Hull'), S('bar', 3, 4, 3, 1, 'vehicle.state.shields.level', 'Shields'), S('bar', 6, 4, 3, 1, INS + 'hydrogen_fuel', 'Hydrogen', { warnLow: 15 }), S('bar', 9, 4, 3, 1, INS + 'quantum_fuel', 'Quantum fuel', { warnLow: 15 }));
      ['pwr', 'wpn', 'thr', 'shld', 'cool', 'qdrv', 'radr', 'prox', 'hit', 'misl'].forEach(function (k, i) { w.push(S('light', i, 5, 1, 1, AN + k, k.toUpperCase())); });
      w.push(S('light', 10, 5, 1, 1, 'vehicle.state.lights_enabled', 'LIGHTS'), S('light', 11, 5, 1, 1, 'vehicle.state.flight.state.is_landed', 'LANDED'));
      w.push(S('light', 0, 6, 2, 1, FS + 'ifcs_coupled', 'Coupled'), S('light', 2, 6, 2, 1, FS + 'ifcs_esp', 'ESP'), S('light', 4, 6, 2, 1, FS + 'ifcs_cruise_mode', 'Cruise'), S('light', 6, 6, 2, 1, FS + 'ifcs_g_safe', 'G-safe'), S('light', 8, 6, 2, 1, FS + 'ifcs_gravity_compensation', 'Gravity comp'), S('light', 10, 6, 2, 1, FS + 'ifcs_proximity_assist', 'Prox assist'));
      w.push(S('text', 0, 7, 3, 2, QT + 'state', 'Quantum drive'), S('text', 3, 7, 4, 2, QT + 'destination.display_name', 'Destination'), S('value', 7, 7, 2, 2, QT + 'eta_seconds', 'ETA'), S('value', 9, 7, 3, 2, QT + 'remaining_distance_m', 'Distance left'));
      w.push(W('button', 0, 9, 3, 1, 'Landing gear', '', { mode: 'action', action: 'v_deploy_landing_system', state: 'vehicle.state.flight.state.gear' }), W('button', 3, 9, 3, 1, 'Ping', '', { mode: 'action', action: 'v_invoke_ping' }),
        W('button', 6, 9, 3, 1, 'Graphs', '', { mode: 'group', target: 'graphs' }));
      return page('Flight', '#d4a73a', w);
    } },
    combat: { name: 'Combat', build: function () {
      var w = [];
      w.push(S('bar', 0, 0, 4, 1, 'vehicle.state.shields.level', 'Shields'), S('bar', 4, 0, 4, 1, 'vehicle.state.health', 'Hull'), S('text', 8, 0, 2, 1, 'vehicle.state.master_mode.mode', 'Master mode'), S('bar', 10, 0, 2, 1, INS + 'boost.reserves', 'Boost'));
      [0, 1, 2, 3].forEach(function (i) { w.push(S('bar', i * 3, 1, 3, 1, 'vehicle.state.shields.faces.' + i, 'Shield face ' + (i + 1))); });
      w.push(W('weapons', 0, 2, 5, 4, 'Weapons', '', {}), W('countermeasures', 5, 2, 3, 2, 'Countermeasures', '', {}), S('value', 8, 2, 4, 2, INS + 'speed', 'Speed'));
      ['pwr', 'wpn', 'thr', 'shld', 'cool', 'qdrv', 'radr', 'prox', 'hit', 'misl'].forEach(function (k, i) { w.push(S('light', i, 6, 1, 1, AN + k, k.toUpperCase())); });
      w.push(S('light', 10, 6, 2, 1, 'weapons.settings.gimbals_locked', 'Gimbals locked'));
      w.push(S('graph', 5, 4, 7, 2, 'vehicle.state.shields.level', 'Shields history', { win: 60 }));
      w.push(W('button', 0, 7, 3, 1, 'Ping', '', { mode: 'action', action: 'v_invoke_ping' }));
      return page('Combat', '#ff6a5a', w);
    } },
    survival: { name: 'Survival', build: function () {
      var w = [];
      w.push(S('bar', 0, 0, 3, 1, V + 'health', 'Health', { warnLow: 25 }), S('bar', 3, 0, 3, 1, V + 'oxygen', 'Oxygen', { warnLow: 25 }), S('bar', 6, 0, 3, 1, V + 'hunger', 'Hunger'), S('bar', 9, 0, 3, 1, V + 'thirst', 'Thirst'));
      w.push(S('value', 0, 1, 3, 2, V + 'body_temperature', 'Body temp'), S('value', 3, 1, 3, 2, V + 'heart_rate', 'Heart rate'), S('value', 6, 1, 3, 2, EN + 'external_temperature', 'Outside temp'), S('value', 9, 1, 3, 2, V + 'gravity', 'Gravity'));
      w.push(S('light', 0, 3, 3, 1, EN + 'breathable_atmosphere', 'Breathable'), S('light', 3, 3, 3, 1, 'actor.state.location.armistice_zone', 'Armistice zone'), S('value', 6, 3, 3, 1, EN + 'ambient_radiation_rate', 'Radiation'), S('value', 9, 3, 3, 1, ST + 'crime_stat', 'Crime stat'));
      w.push(S('text', 0, 4, 4, 2, ST + 'location.hierarchy[last].display_name', 'Location'), S('text', 4, 4, 4, 2, ST + 'location.jurisdiction.display_name', 'Jurisdiction'), S('value', 8, 4, 4, 2, ST + 'uec_balance', 'aUEC'));
      w.push(S('text', 0, 6, 6, 2, ST + 'tracked_contract.details.title', 'Contract'), S('text', 6, 6, 6, 2, ST + 'tracked_contract.details.current_objective.text', 'Objective'));
      return page('Survival', '#3ddc84', w);
    } },
    blank: { name: 'Blank', build: function () { return page('New page', '#d4a73a', []); } },
  };
  function defaultLayout() { var pages = ['flight', 'combat', 'survival'].map(function (k) { return TEMPLATES[k].build(); }); return { v: 1, active: pages[0].id, pages: pages }; }

  P.CATALOG = CATALOG; P.BY_PATH = BY_PATH; P.TEMPLATES = TEMPLATES; P.get = get; P.number = number; P.pretty = pretty; P.fmt = fmt; P.stateColor = stateColor; P.defaultsFor = defaultsFor; P.defaultLayout = defaultLayout; P.newId = wid;
  P.COLS = 12; P.TYPES = ['bar', 'gauge', 'value', 'text', 'light', 'weapons', 'countermeasures', 'graph', 'button', 'label'];
  if (typeof module !== 'undefined' && module.exports) module.exports = P; else root.Panels = P;
})(typeof window !== 'undefined' ? window : this);
