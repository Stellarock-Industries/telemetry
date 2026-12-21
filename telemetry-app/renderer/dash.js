'use strict';
/**
 * GameGlass-style Customizable Dashboard.
 * Users can add/remove/reorder/resize telemetry widgets, org members widget, medical widget,
 * and custom telemetry action buttons with live indicator lights.
 * Pure DOM + CSSOM (no inline styles/scripts, strict CSP compliant).
 */
(function () {
  var el = function (tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  };
  var ok = function (v) { return typeof v === 'number' && isFinite(v); };
  var fmt = function (v, d) {
    return ok(v) ? v.toLocaleString(undefined, { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }) : '–';
  };

  var SVGNS = 'http://www.w3.org/2000/svg';
  var svg = function (tag, attrs, cls) {
    var e = document.createElementNS(SVGNS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (cls) e.setAttribute('class', cls);
    return e;
  };
  var STORAGE_KEY = 'sct.customDash.v2';
  var editMode = false;
  var selectedUid = null;
  var undoStack = [];
  var palFilter = '';
  var cachedActions = [];
  var shipVoiceBusy = false;
  var lastRenderArgs = { state: null, player: null, flight: null, events: [], orgRoster: null, hasOrgAccess: true };

  function pushUndo() {
    undoStack.push(JSON.stringify(layout));
    if (undoStack.length > 25) undoStack.shift();
  }
  function nextSlot() {
    var maxY = layout.reduce(function (m, it) { return Math.max(m, (it.y || 0) + (it.h || 180)); }, 0);
    return { x: 8, y: maxY ? maxY + 8 : 8 };
  }
  function flightShardLayout() {
    return [
      { uid: 'w1', kind: 'widget', widgetId: 'vehicle', x: 8, y: 8, w: 280, h: 240 },
      { uid: 'w2', kind: 'widget', widgetId: 'quantum', x: 296, y: 8, w: 280, h: 240 },
      { uid: 'w3', kind: 'widget', widgetId: 'instruments', x: 584, y: 8, w: 280, h: 240 },
      { uid: 'w4', kind: 'widget', widgetId: 'fuel', x: 872, y: 8, w: 280, h: 116 },
      { uid: 'w5', kind: 'widget', widgetId: 'boost', x: 872, y: 132, w: 280, h: 116 },
      { uid: 'b1', kind: 'button', label: 'All Power', action: 'v_power_toggle', tone: 'cyan', light: 'power_on', x: 8, y: 256, w: 180, h: 96 },
      { uid: 'b2', kind: 'button', label: 'Engines', action: 'v_power_toggle_thrusters', tone: 'cyan', light: 'engines_on', x: 196, y: 256, w: 180, h: 96 },
      { uid: 'b3', kind: 'button', label: 'Shields', action: 'v_power_toggle_shields', tone: 'cyan', light: 'shields_on', x: 384, y: 256, w: 180, h: 96 },
      { uid: 'b4', kind: 'button', label: 'Landing Gear', action: 'v_toggle_landing_system', tone: 'cyan', light: 'gear_deployed', x: 572, y: 256, w: 188, h: 96 },
      { uid: 'b5', kind: 'button', label: 'VTOL', action: 'v_vtol_toggle', tone: 'cyan', light: 'vtol_deployed', x: 768, y: 256, w: 188, h: 96 },
      { uid: 'b6', kind: 'button', label: 'All Doors', action: 'v_toggle_all_doors', tone: 'amber', light: 'doors_open', x: 964, y: 256, w: 188, h: 96 },
      { uid: 'w6', kind: 'widget', widgetId: 'ifcs', x: 8, y: 360, w: 568, h: 200 },
      { uid: 'w7', kind: 'widget', widgetId: 'annunciators', x: 584, y: 360, w: 568, h: 200 },
    ];
  }
  function onFootShardLayout() {
    return [
      { uid: 'w1', kind: 'widget', widgetId: 'vitals', x: 8, y: 8, w: 376, h: 250 },
      { uid: 'w2', kind: 'widget', widgetId: 'env', x: 392, y: 8, w: 376, h: 250 },
      { uid: 'w3', kind: 'widget', widgetId: 'player', x: 776, y: 8, w: 376, h: 250 },
      { uid: 'b1', kind: 'button', label: 'Mobiglas', action: 'mobiglas', tone: 'cyan', light: '', x: 8, y: 266, w: 184, h: 96 },
      { uid: 'b2', kind: 'button', label: 'Flashlight', action: 'toggle_flashlight', tone: 'amber', light: '', x: 200, y: 266, w: 184, h: 96 },
      { uid: 'b3', kind: 'button', label: 'Helmet', action: 'toggleEquipHelmet', tone: 'cyan', light: '', x: 392, y: 266, w: 184, h: 96 },
      { uid: 'b4', kind: 'button', label: 'Starmap', action: 'v_starmap', tone: 'cyan', light: '', x: 584, y: 266, w: 184, h: 96 },
      { uid: 'b5', kind: 'button', label: 'Visor Wipe', action: 'visor_wipe', tone: 'amber', light: '', x: 776, y: 266, w: 184, h: 96 },
      { uid: 'b6', kind: 'button', label: 'Inventory', action: 'pc_pit_inventory', tone: 'amber', light: '', x: 968, y: 266, w: 184, h: 96 },
      { uid: 'w4', kind: 'widget', widgetId: 'med', x: 8, y: 370, w: 376, h: 200 },
      { uid: 'w5', kind: 'widget', widgetId: 'server', x: 392, y: 370, w: 376, h: 200 },
      { uid: 'w6', kind: 'widget', widgetId: 'org', x: 776, y: 370, w: 376, h: 200 },
    ];
  }

  var TELEMETRY_ENDPOINTS = [
    ['Quantum: State', 'ship.quantum.state', '', 100, 'readout'],
    ['Quantum: Destination', 'ship.quantum.destination', '', 100, 'readout'],
    ['Quantum: Spool %', 'ship.quantum.spool', '%', 100, 'dial'],
    ['Quantum: Calibration %', 'ship.quantum.calibration', '%', 100, 'dial'],
    ['Quantum: ETA (sec)', 'ship.quantum.etaSeconds', 's', 120, 'readout'],
    ['Quantum: Distance (m)', 'ship.quantum.remainingDistanceM', 'm', 1000000, 'readout'],
    ['Ship: Hull %', 'ship.hull', '%', 100, 'dial'],
    ['Ship: Shields %', 'ship.shields', '%', 100, 'dial'],
    ['Ship: Speed (m/s)', 'ship.flight.speed', 'm/s', 1500, 'dial'],
    ['Ship: Altitude (m)', 'ship.flight.altitude', 'm', 50000, 'readout'],
    ['Ship: Radar Alt (m)', 'ship.flight.radarAltitude', 'm', 2000, 'readout'],
    ['Ship: H2 Fuel %', 'ship.flight.fuelH2', '%', 100, 'bar'],
    ['Ship: Quantum Fuel %', 'ship.flight.fuelQT', '%', 100, 'bar'],
    ['Ship: Boost Reserves %', 'ship.flight.boost.reserves', '%', 100, 'bar'],
    ['Ship: G-Force', 'ship.flight.gCurrent', 'G', 10, 'dial'],
    ['Ship: Heading', 'ship.flight.heading', '°', 360, 'readout'],
    ['Actor: Health %', 'actor.vitals.health', '%', 100, 'dial'],
    ['Actor: Oxygen %', 'actor.vitals.oxygen', '%', 100, 'dial'],
    ['Actor: Hunger %', 'actor.vitals.hunger', '%', 100, 'dial'],
    ['Actor: Thirst %', 'actor.vitals.thirst', '%', 100, 'dial'],
    ['Actor: Heart Rate', 'actor.vitals.heart_rate', 'BPM', 200, 'dial'],
    ['Actor: Body Temp', 'actor.vitals.body_temp', '°C', 45, 'readout'],
    ['Actor: Radiation', 'actor.vitals.radiation', 'R/s', 1.5, 'bar'],
    ['Actor: aUEC', 'actor.uec', 'aUEC', 1000000, 'readout'],
    ['Env: Gravity', 'actor.env.gravity', 'G', 3, 'readout'],
    ['Env: Pressure', 'actor.env.pressure', 'atm', 2, 'readout'],
    ['Env: Outside Temp', 'actor.env.outside_temp', '°C', 100, 'readout'],
    ['Player: Location', 'player.location', '', 100, 'readout'],
    ['Player: CrimeStat', 'player.crime_stat', '', 5, 'readout'],
    ['Server: FPS', 'player.server.fps', 'FPS', 30, 'dial'],
    ['Server: Shard', 'player.server.shard_name', '', 100, 'readout'],
    ['Contract: Title', 'player.contract.title', '', 100, 'readout'],
    ['Contract: Objective', 'player.contract.objective', '', 100, 'readout'],
  ];

  function resolveEndpoint(path, args) {
    if (!path) return undefined;
    var root = {
      actor: (args.state && args.state.actor) || {},
      ship: (args.flight && args.flight.ship) || (args.state && args.state.ship) || {},
      weapons: (args.state && args.state.weapons) || {},
      ff: (args.state && args.state.ff) || {},
      player: args.player || {},
      flight: args.flight || {},
    };
    var parts = String(path).split('.');
    var cur = root;
    for (var i = 0; i < parts.length; i++) {
      if (cur == null || typeof cur !== 'object') return undefined;
      cur = cur[parts[i]];
    }
    return cur;
  }

  function collectExposedPaths(args) {
    var root = {
      actor: (args.state && args.state.actor) || {},
      ship: (args.flight && args.flight.ship) || (args.state && args.state.ship) || {},
      weapons: (args.state && args.state.weapons) || {},
      ff: (args.state && args.state.ff) || {},
      player: args.player || {},
    };
    var out = [];
    function walk(obj, prefix, depth) {
      if (!obj || typeof obj !== 'object' || depth > 4) return;
      Object.keys(obj).forEach(function (k) {
        var v = obj[k], p = prefix ? prefix + '.' + k : k;
        if (v === null || v === undefined) return;
        if (typeof v === 'object' && !Array.isArray(v)) walk(v, p, depth + 1);
        else if (!Array.isArray(v)) out.push(p);
      });
    }
    walk(root, '', 0);
    return out;
  }

  var WIDGET_CATALOG = [
    { id: 'player', title: 'Player & Location', defaultSpan: 1 },
    { id: 'vitals', title: 'Actor Vitals', defaultSpan: 1 },
    { id: 'env', title: 'Environment', defaultSpan: 1 },
    { id: 'vehicle', title: 'Vehicle Info', defaultSpan: 1 },
    { id: 'boost', title: 'Thruster Boost', defaultSpan: 1 },
    { id: 'fuel', title: 'Vehicle Fuel', defaultSpan: 1 },
    { id: 'instruments', title: 'Flight Instruments', defaultSpan: 1 },
    { id: 'quantum', title: 'Quantum Travel', defaultSpan: 1 },
    { id: 'annunciators', title: 'Annunciators', defaultSpan: 1 },
    { id: 'ifcs', title: 'IFCS Toggles', defaultSpan: 2 },
    { id: 'power', title: 'Power Subsystems', defaultSpan: 1 },
    { id: 'force_feedback', title: 'Force Feedback', defaultSpan: 1 },
    { id: 'weapons', title: 'Weapons & Countermeasures', defaultSpan: 1 },
    { id: 'server', title: 'Server & Contract', defaultSpan: 1 },
    { id: 'org', title: 'Org Members (Live)', defaultSpan: 2 },
    { id: 'med', title: 'Medical Beacon', defaultSpan: 1 },
    { id: 'exec_hangar', title: 'Exec Hangar Timer', defaultSpan: 1 },
    { id: 'events', title: 'Recent Events', defaultSpan: 1 },
  ];

  var ACTION_PRESETS = [
    { label: 'Landing Gear', action: 'v_toggle_landing_system', tone: 'cyan', light: 'gear_deployed' },
    { label: 'VTOL', action: 'v_vtol_toggle', tone: 'cyan', light: 'vtol_deployed' },
    { label: 'Ship Lights', action: 'v_lights', tone: 'amber', light: 'lights_on' },
    { label: 'All Doors', action: 'v_toggle_all_doors', tone: 'amber', light: 'doors_open' },
    { label: 'Door Locks', action: 'v_toggle_all_doorlocks', tone: 'cyan', light: 'doors_locked' },
    { label: 'All Power', action: 'v_power_toggle', tone: 'cyan', light: 'power_on' },
    { label: 'Engines', action: 'v_power_toggle_thrusters', tone: 'cyan', light: 'engines_on' },
    { label: 'Weapons Pwr', action: 'v_power_toggle_weapons', tone: 'red', light: 'weapons_on' },
    { label: 'Shields Pwr', action: 'v_power_toggle_shields', tone: 'cyan', light: 'shields_on' },
    { label: 'Coupled', action: 'v_ifcs_vector_decoupling_toggle', tone: 'cyan', light: 'ifcs_coupled' },
    { label: 'Radar Ping', action: 'v_scanning_radar_ping', tone: 'cyan', light: '' },
    { label: 'Flashlight', action: 'toggle_flashlight', tone: 'amber', light: '' },
    { label: 'Mobiglas', action: 'mobiglas', tone: 'cyan', light: '' },
    { label: 'Helmet', action: 'toggleEquipHelmet', tone: 'cyan', light: '' },
    { label: 'Starmap', action: 'v_starmap', tone: 'cyan', light: '' },
    { label: 'Visor Wipe', action: 'visor_wipe', tone: 'amber', light: '' },
    { label: 'Inventory', action: 'pc_pit_inventory', tone: 'amber', light: '' },
  ];

  var KEY_PRESETS = [
    { label: 'Weapons +', keys: 'f5', tone: 'cyan' },
    { label: 'Engines +', keys: 'f6', tone: 'cyan' },
    { label: 'Shields +', keys: 'f7', tone: 'cyan' },
    { label: 'Reset Power', keys: 'f8', tone: 'amber' },
  ];

  var LIGHT_OPTIONS = [
    ['', 'No indicator light'],
    ['gear_deployed', 'Landing gear deployed'],
    ['vtol_deployed', 'VTOL deployed'],
    ['lights_on', 'Ship lights on'],
    ['doors_open', 'Doors open'],
    ['doors_locked', 'Doors locked'],
    ['power_on', 'Powerplants on'],
    ['engines_on', 'Engines on'],
    ['weapons_on', 'Weapons powered'],
    ['shields_on', 'Shields powered'],
    ['ifcs_coupled', 'IFCS Coupled active'],
  ];

  function defaultLayout() {
    return [
      { uid: 'w1', kind: 'widget', widgetId: 'player', x: 8, y: 8, w: 280, h: 250 },
      { uid: 'w2', kind: 'widget', widgetId: 'vitals', x: 296, y: 8, w: 280, h: 250 },
      { uid: 'w3', kind: 'widget', widgetId: 'vehicle', x: 584, y: 8, w: 280, h: 250 },
      { uid: 'w4', kind: 'widget', widgetId: 'env', x: 872, y: 8, w: 280, h: 250 },
      { uid: 'b1', kind: 'button', label: 'Landing Gear', action: 'v_toggle_landing_system', tone: 'cyan', light: 'gear_deployed', x: 8, y: 266, w: 280, h: 100 },
      { uid: 'b2', kind: 'button', label: 'VTOL', action: 'v_vtol_toggle', tone: 'cyan', light: 'vtol_deployed', x: 296, y: 266, w: 280, h: 100 },
      { uid: 'b3', kind: 'button', label: 'All Doors', action: 'v_toggle_all_doors', tone: 'amber', light: 'doors_open', x: 584, y: 266, w: 280, h: 100 },
      { uid: 'b4', kind: 'button', label: 'Ship Lights', action: 'v_lights', tone: 'amber', light: 'lights_on', x: 872, y: 266, w: 280, h: 100 },
      { uid: 'w5', kind: 'widget', widgetId: 'org', x: 8, y: 374, w: 568, h: 240 },
      { uid: 'w6', kind: 'widget', widgetId: 'med', x: 584, y: 374, w: 280, h: 240 },
      { uid: 'w7', kind: 'widget', widgetId: 'events', x: 872, y: 374, w: 280, h: 240 },
    ];
  }

  function normalizeItem(it, idx) {
    if (typeof it.x !== 'number') it.x = 8 + (idx % 4) * 288;
    if (typeof it.y !== 'number') it.y = 8 + Math.floor(idx / 4) * 230;
    if (typeof it.w !== 'number') it.w = (it.span || 1) * 280;
    if (typeof it.h !== 'number') it.h = it.customH || (it.kind === 'button' ? 100 : 220);
    return it;
  }

  function loadLayout() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (Array.isArray(raw) && raw.length) return raw.map(normalizeItem);
    } catch {}
    return defaultLayout();
  }

  var layout = loadLayout();
  function saveLayout() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(layout)); } catch {}
  }

  function trigger(action, btnEl) {
    if (editMode || !action || !window.sct || !window.sct.gameTrigger) return;
    if (btnEl) {
      btnEl.classList.add('pressed');
      setTimeout(function () { btnEl.classList.remove('pressed'); }, 150);
    }
    window.sct.gameTrigger(action, 0).catch(function () {});
  }

  function parseKeyChord(keysStr) {
    return String(keysStr || '').toLowerCase().split('+').map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 4);
  }

  function triggerKey(keysStr, btnEl) {
    if (editMode || !window.sct || !window.sct.keyPress) return;
    var chord = parseKeyChord(keysStr);
    if (!chord.length) return;
    if (btnEl) {
      btnEl.classList.add('pressed');
      setTimeout(function () { btnEl.classList.remove('pressed'); }, 150);
    }
    window.sct.keyPress(chord).catch(function () {});
  }

  var CODE_MAP = {
    Space: 'space', Enter: 'enter', Tab: 'tab', Escape: 'esc', Backspace: 'backspace', CapsLock: 'capslock',
    Insert: 'insert', Delete: 'delete', Home: 'home', End: 'end', PageUp: 'pageup', PageDown: 'pagedown',
    ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
    Minus: 'minus', Equal: 'equals', BracketLeft: 'lbracket', BracketRight: 'rbracket', Backslash: 'backslash',
    Semicolon: 'semicolon', Quote: 'quote', Backquote: 'grave', Comma: 'comma', Period: 'period', Slash: 'slash',
    NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummul', NumpadDivide: 'numdiv',
    NumpadEnter: 'numenter', NumpadDecimal: 'numdot', NumLock: 'numlock',
    ControlLeft: 'lctrl', ControlRight: 'rctrl', ShiftLeft: 'lshift', ShiftRight: 'rshift', AltLeft: 'lalt', AltRight: 'ralt',
  };
  function codeToKeyName(code) {
    if (!code) return '';
    if (CODE_MAP[code]) return CODE_MAP[code];
    if (/^Key([A-Z])$/.test(code)) return code.slice(3).toLowerCase();
    if (/^Digit([0-9])$/.test(code)) return code.slice(5);
    if (/^F([1-9]|1[0-2])$/.test(code)) return code.toLowerCase();
    if (/^Numpad([0-9])$/.test(code)) return 'num' + code.slice(6);
    return '';
  }
  function mapKeyEvent(e) {
    var mainKey = codeToKeyName(e.code);
    if (!mainKey) return '';
    var mods = [];
    if (e.ctrlKey && mainKey !== 'lctrl' && mainKey !== 'rctrl') mods.push('lctrl');
    if (e.altKey && mainKey !== 'lalt' && mainKey !== 'ralt') mods.push('lalt');
    if (e.shiftKey && mainKey !== 'lshift' && mainKey !== 'rshift') mods.push('lshift');
    mods.push(mainKey);
    return mods.slice(0, 4).join('+');
  }

  function evalLight(lightKey, state, flight) {
    if (!lightKey) return false;
    var sh = (flight && flight.ship) || {};
    var f = sh.flight || {};
    var pwr = sh.power || {};
    var assist = f.assist || {};
    if (lightKey === 'gear_deployed') return f.gear === 'DEPLOYED';
    if (lightKey === 'vtol_deployed') return f.vtol === 'DEPLOYED';
    if (lightKey === 'lights_on') return sh.lights === true;
    if (lightKey === 'doors_open') return sh.doorsOpen === 'OPENED';
    if (lightKey === 'doors_locked') return sh.doorsLock === 'LOCKED';
    if (lightKey === 'power_on') return !!pwr.powerplants;
    if (lightKey === 'engines_on') return !!pwr.engines;
    if (lightKey === 'weapons_on') return !!pwr.weapons;
    if (lightKey === 'shields_on') return !!pwr.shield_generators;
    if (lightKey === 'ifcs_coupled') return assist.ifcs_coupled === 'ACTIVE';
    return false;
  }

  function updateExecHangarTile(box) {
    if (!box || !window.ExecHangar) return;
    var st = window.ExecHangar.compute();
    var badge = box.querySelector('.exec-hangar-badge');
    var litEl = box.querySelector('.exec-hangar-lit');
    var lights = box.querySelectorAll('.exec-hangar-light');
    var cdLbl = box.querySelector('.exec-hangar-cd-lbl');
    var cdVal = box.querySelector('.exec-hangar-cd-val');
    var nextVal = box.querySelector('.exec-hangar-next-val');
    if (badge) {
      badge.textContent = st.status;
      badge.className = 'exec-hangar-badge ' + (st.isOpen ? 'online' : 'offline');
    }
    if (litEl) {
      litEl.textContent = st.greenCount + ' / ' + st.totalLights + ' LIT';
    }
    for (var i = 0; i < lights.length; i++) {
      var c = st.colors[i] || 'empty';
      lights[i].className = 'exec-hangar-light ' + c;
      lights[i].title = 'Light ' + (i + 1) + ': ' + (c === 'green' ? 'Lit (Green)' : c === 'red' ? 'Red' : 'Off');
    }
    if (cdLbl) cdLbl.textContent = st.isOpen ? 'CLOSES IN' : 'OPENS IN';
    if (cdVal) cdVal.textContent = window.ExecHangar.formatDuration(st.remainingMs);
    if (nextVal) nextVal.textContent = window.ExecHangar.formatDuration(st.nextLightMs);
  }

  function renderWidgetBody(widgetId, args) {
    var st = args.state || {}, pl = args.player || {}, fl = args.flight || {};
    var actor = st.actor || {}, vit = actor.vitals || {}, env = actor.env || {};
    var sh = fl.ship || {}, f = sh.flight || {};
    var box = el('div', 'cp-body');

    if (widgetId === 'player') {
      var rows = [
        ['PLAYER', pl.player_name || 'Unknown'],
        ['LOCOMOTION', actor.loco || '–'],
        ['SYSTEM', pl.system || '–'],
        ['PLANET / STAR', pl.planet || '–'],
        ['LOCATION', pl.sublocation || pl.location || '–'],
        ['ARMISTICE', typeof pl.armistice === 'boolean' ? (pl.armistice ? 'Armistice' : 'Open / Hostile') : '–'],
        ['CRIMESTAT', ok(pl.crime_stat) ? String(pl.crime_stat) : '0'],
        ['UEC', ok(actor.uec) ? fmt(actor.uec, 0) + ' aUEC' : '–'],
      ];
      rows.forEach(function (r) {
        var row = el('div', 'cp-wpn-row');
        row.appendChild(el('span', 'cp-env-k', r[0]));
        row.appendChild(el('span', 'cp-wpn-name', r[1]));
        box.appendChild(row);
      });
    } else if (widgetId === 'vitals') {
      [
        ['HEALTH', vit.health, '%'],
        ['OXYGEN', vit.oxygen, '%'],
        ['HUNGER', vit.hunger, '%'],
        ['THIRST', vit.thirst, '%'],
        ['HEART RATE', vit.heart_rate, ' BPM'],
        ['BODY TEMP', vit.body_temp, ' °C'],
      ].forEach(function (r) {
        var row = el('div', 'cp-wpn-row');
        row.appendChild(el('span', 'cp-env-k', r[0]));
        row.appendChild(el('span', 'cp-seg-val', ok(r[1]) ? fmt(r[1], r[0] === 'BODY TEMP' ? 1 : 0) + r[2] : '–'));
        box.appendChild(row);
      });
    } else if (widgetId === 'env') {
      [
        ['GRAVITY', ok(env.gravity) ? fmt(env.gravity, 2) + ' G' : '–'],
        ['PRESSURE', ok(env.pressure) ? fmt(env.pressure * 1013.25, 0) + ' hPa' : '–'],
        ['EXT. TEMP', ok(env.outside_temp) ? fmt(env.outside_temp, 1) + ' °C' : '–'],
        ['RADIATION', ok(vit.radiation) ? fmt(vit.radiation, 2) : '0.00'],
      ].forEach(function (r) {
        var row = el('div', 'cp-wpn-row');
        row.appendChild(el('span', 'cp-env-k', r[0]));
        row.appendChild(el('span', 'cp-wpn-name', r[1]));
        box.appendChild(row);
      });
      box.appendChild(el('div', 'cp-atmo-pill' + (env.breathable === false ? ' bad' : ''), env.breathable === undefined ? 'ATMO: UNKNOWN' : (env.breathable ? 'ATMO: BREATHABLE' : 'ATMO: HAZARDOUS')));
    } else if (widgetId === 'vehicle') {
      var scr = el('div', 'cp-ship-screen');
      scr.appendChild(el('div', 'cp-ship-title', sh.name || sh.class_name || 'NO VEHICLE'));
      scr.appendChild(el('div', 'cp-ship-sub', [ok(sh.hull) ? 'HULL ' + fmt(sh.hull, 0) + '%' : '', ok(sh.shields) ? 'SHLD ' + fmt(sh.shields, 0) + '%' : ''].filter(Boolean).join(' · ') || 'On foot / no ship'));
      box.appendChild(scr);
      [
        ['SPEED', ok(f.speed) ? fmt(f.speed, 0) + ' m/s' : '–'],
        ['H2 FUEL', ok(f.fuelH2) ? fmt(f.fuelH2, 0) + '%' : '–'],
        ['Q FUEL', ok(f.fuelQT) ? fmt(f.fuelQT, 0) + '%' : '–'],
      ].forEach(function (r) {
        var row = el('div', 'cp-wpn-row');
        row.appendChild(el('span', 'cp-env-k', r[0]));
        row.appendChild(el('span', 'cp-seg-val', r[1]));
        box.appendChild(row);
      });
      var vRoster = lastRenderArgs.orgRoster;
      var vShips = (vRoster && vRoster.ships) || [];
      var myShip = vShips.find(function (s) { return s.with_me; });
      if (myShip && Array.isArray(myShip.ids) && myShip.ids.length >= 2 && window.sct && window.sct.voiceAuto && window.VoiceTab) {
        var vBtn = el('button', 'btn small-btn ship-voice-btn', shipVoiceBusy ? 'Opening…' : ('Create ship voice (' + myShip.ids.length + ' crew)'));
        vBtn.type = 'button';
        vBtn.disabled = shipVoiceBusy;
        var openShipVoice = function () {
          if (shipVoiceBusy) return;
          shipVoiceBusy = true;
          vBtn.disabled = true;
          vBtn.textContent = 'Opening…';
          var sName = (myShip.ship && (myShip.ship.name || myShip.ship.class)) || sh.name || sh.class_name || 'Ship crew';
          window.sct.voiceAuto(myShip.key, sName).then(function (resp) {
            if (resp && resp.ok) return window.VoiceTab.openRoom(resp.room);
          }).catch(function () {}).finally(function () {
            shipVoiceBusy = false;
            draw(false);
          });
        };
        vBtn.addEventListener('mousedown', function (e) {
          if (e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          openShipVoice();
        });
        vBtn.addEventListener('click', function (e) {
          if (e.detail === 0) openShipVoice();
        });
        box.appendChild(vBtn);
      }
    } else if (widgetId === 'annunciators') {
      var aGrid = el('div', 'cp-ann-grid');
      var wm = sh.warnings || {};
      ['PWR', 'WPN', 'THR', 'SHLD', 'COOL', 'QDRV', 'RADR', 'PROX', 'HIT', 'MISL'].forEach(function (k) {
        var v = wm[k] || '';
        var cls = 'cp-ann' + (v === 'NOMINAL' || v === 'OK' ? ' ok' : v === 'MINOR_ON' || v === 'WARNING' ? ' warn' : v === 'MAJOR_ON' || v === 'CRITICAL' ? ' bad' : '');
        aGrid.appendChild(el('div', cls, k));
      });
      box.appendChild(aGrid);
    } else if (widgetId === 'ifcs') {
      var assist = f.assist || {};
      var iGrid = el('div', 'cp-tgl-grid');
      [
        ['Coupled', 'ifcs_coupled', 'v_ifcs_vector_decoupling_toggle'],
        ['ESP', 'ifcs_esp', 'v_ifcs_toggle_esp'],
        ['G-Safe', 'ifcs_g_safe', 'v_ifcs_toggle_gforce_safety'],
        ['Cruise', 'ifcs_cruise_mode', 'v_ifcs_throttle_swap_mode'],
        ['Speed Limit', 'ifcs_speed_limiter', 'v_ifcs_speed_limiter_toggle'],
        ['Stability', 'ifcs_stability', 'v_ifcs_stability_toggle'],
      ].forEach(function (it) {
        var stVal = assist[it[1]];
        var b = el('button', 'cp-tgl' + (stVal === 'ACTIVE' ? ' on' : stVal === 'ENABLED' ? ' armed' : ''));
        b.type = 'button';
        b.appendChild(el('span', 'cp-dot'));
        b.appendChild(el('span', '', it[0]));
        b.addEventListener('click', function () { trigger(it[2]); });
        iGrid.appendChild(b);
      });
      box.appendChild(iGrid);
    } else if (widgetId === 'power') {
      var pwr = sh.power || {};
      var pGrid = el('div', 'cp-tgl-grid');
      [
        ['Powerplants', 'powerplants', 'v_power_toggle'],
        ['Engines', 'engines', 'v_power_toggle_thrusters'],
        ['Weapons', 'weapons', 'v_power_toggle_weapons'],
        ['Shields', 'shield_generators', 'v_power_toggle_shields'],
      ].forEach(function (it) {
        var b = el('button', 'cp-tgl' + (pwr[it[1]] ? ' on' : ''));
        b.type = 'button';
        b.appendChild(el('span', 'cp-dot'));
        b.appendChild(el('span', '', it[0]));
        b.addEventListener('click', function () { trigger(it[2]); });
        pGrid.appendChild(b);
      });
      box.appendChild(pGrid);
    } else if (widgetId === 'org') {
      var rosterMembers = (args.orgRoster && args.orgRoster.members) || [];
      var rosterWeb = (args.orgRoster && args.orgRoster.web) || [];
      var isOnlineOnly = !!(args.orgRoster && args.orgRoster.online_only);
      if (!args.hasOrgAccess) {
        box.appendChild(el('div', 'muted small', 'Requires org.access permission.'));
      } else if (!rosterMembers.length && (!isOnlineOnly || !rosterWeb.length)) {
        box.appendChild(el('div', 'muted small', isOnlineOnly ? 'No active org members online right now.' : 'No active org members in-game right now.'));
      } else if (isOnlineOnly) {
        var shown = 0;
        rosterMembers.forEach(function (m) {
          if (shown >= 6) return;
          shown++;
          var row = el('div', 'cp-wpn-row');
          row.appendChild(el('span', 'cp-wpn-name', m.name));
          row.appendChild(el('span', 'cp-seg-val', 'In-Game'));
          box.appendChild(row);
        });
        rosterWeb.forEach(function (m) {
          if (shown >= 6) return;
          shown++;
          var row = el('div', 'cp-wpn-row');
          row.appendChild(el('span', 'cp-wpn-name', m.name));
          row.appendChild(el('span', 'cp-seg-val', 'Online'));
          box.appendChild(row);
        });
      } else {
        rosterMembers.slice(0, 6).forEach(function (m) {
          var v = m.view || {};
          var row = el('div', 'cp-wpn-row');
          var shipTxt = v.ship && (v.ship.name || v.ship.class) ? ' · ' + (v.ship.name || v.ship.class) : '';
          row.appendChild(el('span', 'cp-wpn-name', m.name + shipTxt));
          var hp = v.vitals && ok(v.vitals.health) ? fmt(v.vitals.health, 0) + '%' : 'Online';
          row.appendChild(el('span', 'cp-seg-val', hp));
          box.appendChild(row);
        });
      }
    } else if (widgetId === 'med') {
      var mine = args.medMine || null;
      var mBtn = el('button', 'btn ' + (mine ? '' : 'danger'), mine ? 'Active Request Open' : 'Request Medic');
      mBtn.type = 'button';
      mBtn.addEventListener('click', async function () {
        if (editMode || !window.sct) return;
        mBtn.disabled = true;
        try {
          var st = await window.sct.medStatus().catch(function () { return null; });
          var curMine = (st && st.ok && st.mine) ? st.mine : lastRenderArgs.medMine;
          if (curMine) {
            lastRenderArgs.medMine = curMine;
            var msg = curMine.status === 'claimed'
              ? 'You already have an active medical request (' + (curMine.claimed_by || 'A medic') + ' is responding).'
              : 'You already have an active medical request waiting for a medic.';
            if (window.Notify && window.Notify.toast) window.Notify.toast({ title: 'Active Request Exists', body: msg, timeoutMs: 5000 });
            draw();
            return;
          }
          var loc = pl.location ? pl.location + (pl.jurisdiction ? ' (' + pl.jurisdiction + ')' : '') : '';
          var r = await window.sct.medRequest('Quick beacon from Dashboard', loc);
          if (r && r.ok) {
            if (window.Notify && window.Notify.medDraw) window.Notify.medDraw(r);
            if (window.Notify && window.Notify.toast) window.Notify.toast({ title: 'Medical Beacon Sent', body: loc ? 'Sent with location: ' + loc : 'Medics have been notified.', timeoutMs: 5000 });
          } else if (r && r.error && window.Notify && window.Notify.toast) {
            window.Notify.toast({ title: 'Medical Request', body: r.error, timeoutMs: 5000 });
          }
        } finally {
          mBtn.disabled = false;
        }
      });
      var hintTxt = mine
        ? (mine.status === 'claimed' ? (mine.claimed_by || 'A medic') + ' is responding.' : 'Active request open · Waiting for a medic.')
        : (pl.location ? 'Location ready: ' + pl.location : 'Sends medical alert to org medics.');
      box.appendChild(el('div', 'muted small', hintTxt));
      box.appendChild(mBtn);
    } else if (widgetId === 'exec_hangar') {
      box.classList.add('exec-hangar-tile');
      var statusRow = el('div', 'cp-wpn-row exec-hangar-head');
      statusRow.appendChild(el('span', 'exec-hangar-badge'));
      statusRow.appendChild(el('span', 'cp-seg-val exec-hangar-lit'));
      box.appendChild(statusRow);

      var lightsRow = el('div', 'exec-hangar-lights');
      for (var li = 0; li < 5; li++) lightsRow.appendChild(el('span', 'exec-hangar-light'));
      box.appendChild(lightsRow);

      var mainRow = el('div', 'cp-wpn-row');
      mainRow.appendChild(el('span', 'cp-env-k exec-hangar-cd-lbl'));
      mainRow.appendChild(el('span', 'cp-seg-val exec-hangar-cd-val'));
      box.appendChild(mainRow);

      var nextRow = el('div', 'cp-wpn-row');
      nextRow.appendChild(el('span', 'cp-env-k', 'NEXT LIGHT'));
      nextRow.appendChild(el('span', 'muted small exec-hangar-next-val'));
      box.appendChild(nextRow);

      updateExecHangarTile(box);
    } else if (widgetId === 'events') {
      var evs = args.events || [];
      if (!evs.length) box.appendChild(el('div', 'muted small', 'No recent events.'));
      else evs.slice(0, 5).forEach(function (ev) {
        var row = el('div', 'cp-wpn-row');
        row.appendChild(el('span', 'cp-wpn-name', String(ev.kind || 'event').toUpperCase() + (ev.detail ? ': ' + ev.detail : '')));
        row.appendChild(el('span', 'muted small', ev.t ? new Date(ev.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''));
        box.appendChild(row);
      });
    } else if (widgetId === 'boost') {
      var b = f.boost || {};
      [['OUTPUT', ok(b.output) ? fmt(b.output, 0) + '%' : '–'], ['RESERVES', ok(b.reserves) ? fmt(b.reserves, 0) + '%' : '–'], ['ENGAGED', b.engaged ? 'YES' : 'NO'], ['CRITICAL', b.critical ? 'YES' : 'NO']].forEach(function (r) {
        var row = el('div', 'cp-wpn-row'); row.appendChild(el('span', 'cp-env-k', r[0])); row.appendChild(el('span', 'cp-seg-val', r[1])); box.appendChild(row);
      });
    } else if (widgetId === 'fuel') {
      [['H2 FUEL', ok(f.fuelH2) ? fmt(f.fuelH2, 0) + '%' : '–'], ['QUANTUM FUEL', ok(f.fuelQT) ? fmt(f.fuelQT, 0) + '%' : '–']].forEach(function (r) {
        var row = el('div', 'cp-wpn-row'); row.appendChild(el('span', 'cp-env-k', r[0])); row.appendChild(el('span', 'cp-seg-val', r[1])); box.appendChild(row);
      });
    } else if (widgetId === 'instruments') {
      [['HDG', ok(f.heading) ? fmt(f.heading, 1) + '°' : '–'], ['SPEED', ok(f.speed) ? fmt(f.speed, 0) + ' m/s' : '–'], ['ALT', ok(f.altitude) ? fmt(f.altitude, 0) + ' m' : '–'], ['R-ALT', ok(f.radarAltitude) ? fmt(f.radarAltitude, 0) + ' m' : '–'], ['VSI', ok(f.vspeed) ? fmt(f.vspeed, 1) + ' m/s' : '–'], ['G-FORCE', ok(f.gCurrent) ? fmt(f.gCurrent, 1) + ' G' : '–']].forEach(function (r) {
        var row = el('div', 'cp-wpn-row'); row.appendChild(el('span', 'cp-env-k', r[0])); row.appendChild(el('span', 'cp-seg-val', r[1])); box.appendChild(row);
      });
    } else if (widgetId === 'quantum') {
      var qt = sh.quantum || {};
      var qEta = window.sctDisplay && window.sctDisplay.fmtEta ? window.sctDisplay.fmtEta(qt.etaSeconds) : (ok(qt.etaSeconds) ? Math.floor(qt.etaSeconds / 60) + ':' + String(Math.ceil(qt.etaSeconds) % 60).padStart(2, '0') : '–');
      var qDist = window.sctDisplay && window.sctDisplay.fmtDist ? window.sctDisplay.fmtDist(qt.remainingDistanceM) : (ok(qt.remainingDistanceM) ? (qt.remainingDistanceM >= 1e9 ? fmt(qt.remainingDistanceM / 1e9, 2) + ' Mkm' : qt.remainingDistanceM >= 1000 ? fmt(qt.remainingDistanceM / 1000, 1) + ' km' : fmt(qt.remainingDistanceM, 0) + ' m') : '–');
      [['STATE', qt.state || 'OFF'], ['DESTINATION', qt.destination || '–'], ['SPOOL', ok(qt.spool) ? fmt(qt.spool, 0) + '%' : '–'], ['CALIBRATION', ok(qt.calibration) ? fmt(qt.calibration, 0) + '%' : '–'], ['DISTANCE', qDist], ['ETA', qEta]].forEach(function (r) {
        var row = el('div', 'cp-wpn-row'); row.appendChild(el('span', 'cp-env-k', r[0])); row.appendChild(el('span', 'cp-seg-val', r[1])); box.appendChild(row);
      });
    } else if (widgetId === 'force_feedback') {
      var ff = st.ff || {};
      [['Pitch Res', ff.ang_x_res], ['Roll Res', ff.ang_y_res], ['Yaw Res', ff.ang_z_res], ['Gunfire', ff.gunfire], ['Stick Shaker', ff.stick_shaker]].forEach(function (r) {
        var row = el('div', 'cp-wpn-row'); row.appendChild(el('span', 'cp-env-k', r[0])); row.appendChild(el('span', 'cp-seg-val', ok(r[1]) ? fmt(r[1], 2) : '0.00')); box.appendChild(row);
      });
    } else if (widgetId === 'weapons') {
      var wpn = st.weapons || {}, cm = sh.countermeasures || {};
      [['PRESET', wpn.preset !== undefined ? String(wpn.preset) : '0'], ['DECOY', ok(cm.decoys) ? fmt(cm.decoys, 0) : '–'], ['NOISE', ok(cm.noise) ? fmt(cm.noise, 0) : '–']].forEach(function (r) {
        var row = el('div', 'cp-wpn-row'); row.appendChild(el('span', 'cp-env-k', r[0])); row.appendChild(el('span', 'cp-seg-val', r[1])); box.appendChild(row);
      });
    } else if (widgetId === 'server') {
      var srv = pl.server || {}, ct = pl.contract || null;
      [['SERVER FPS', ok(srv.fps) ? fmt(srv.fps, 1) + ' FPS' : '–'], ['SHARD', srv.shard_name || srv.shard_id || '–'], ['CONTRACT', ct ? ct.title + ' (' + ct.completed + '/' + ct.total + ')' : 'None']].forEach(function (r) {
        var row = el('div', 'cp-wpn-row'); row.appendChild(el('span', 'cp-env-k', r[0])); row.appendChild(el('span', 'cp-wpn-name', r[1])); box.appendChild(row);
      });
    }
    return box;
  }

  function buildEditToolbar(root) {
    var bar = el('div', 'gg-toolbar');
    var left = el('div', 'row');
    left.appendChild(el('strong', 'gold', 'GAMEGLASS DESIGNER'));
    left.appendChild(el('span', 'muted small', 'Click palette items to add · Click any tile to inspect · Drag ⋮⋮ to snap (Alt = free) · Drag ↘ to resize.'));
    var right = el('div', 'row');
    [
      ['Default', function () { pushUndo(); layout = defaultLayout(); }],
      ['Flight Shard', function () { pushUndo(); layout = flightShardLayout(); }],
      ['On-Foot Shard', function () { pushUndo(); layout = onFootShardLayout(); }],
      ['Clear', function () { pushUndo(); layout = []; selectedUid = null; }],
    ].forEach(function (t) {
      var b = el('button', 'btn small-btn', t[0]); b.type = 'button';
      b.addEventListener('click', function () { t[1](); saveLayout(); draw(true); });
      right.appendChild(b);
    });
    var undoBtn = el('button', 'btn small-btn', 'Undo'); undoBtn.type = 'button'; undoBtn.disabled = !undoStack.length;
    undoBtn.addEventListener('click', function () {
      if (!undoStack.length) return;
      try { layout = JSON.parse(undoStack.pop()); saveLayout(); draw(true); } catch {}
    });
    var doneBtn = el('button', 'btn primary', 'Done'); doneBtn.type = 'button';
    doneBtn.addEventListener('click', function () { toggleEdit(false); });
    right.appendChild(undoBtn); right.appendChild(doneBtn);
    bar.appendChild(left); bar.appendChild(right);
    root.appendChild(bar);
  }

  function buildPalette(host) {
    host.textContent = '';
    var search = el('input'); search.type = 'search'; search.placeholder = 'Search widgets, buttons, endpoints…'; search.value = palFilter;
    search.addEventListener('input', function () { palFilter = search.value.trim().toLowerCase(); fillList(); });
    host.appendChild(search);
    var listWrap = el('div', 'gg-pal-sec');
    host.appendChild(listWrap);

    function addItem(it) {
      pushUndo();
      var pos = nextSlot();
      it.x = pos.x; it.y = pos.y;
      layout.push(it);
      selectedUid = it.uid;
      saveLayout();
      draw(true);
    }

    function fillList() {
      listWrap.textContent = '';
      var q = palFilter;

      var addSec = function (title, items, makeFn) {
        var matched = items.filter(function (x) { return !q || JSON.stringify(x).toLowerCase().indexOf(q) !== -1; });
        if (!matched.length) return;
        listWrap.appendChild(el('div', 'gg-pal-head', title));
        matched.forEach(function (x) { listWrap.appendChild(makeFn(x)); });
      };

      var customItems = [
        { title: 'Custom Key / MFD Button', tag: 'KEY', make: function () { return { uid: 'b_' + Date.now(), kind: 'button', inputType: 'key', label: 'MFD / Key', keys: 'f5', tone: 'cyan', light: '', w: 160, h: 96 }; } },
        { title: 'Custom Game Action', tag: 'ACT', make: function () { return { uid: 'b_' + Date.now(), kind: 'button', inputType: 'action', label: 'Custom Action', action: '', tone: 'cyan', light: '', w: 180, h: 96 }; } },
      ];
      addSec('Custom Input', customItems, function (c) {
        var b = el('button', 'gg-pal-btn'); b.type = 'button';
        b.appendChild(el('span', '', c.title)); b.appendChild(el('span', 'gg-pal-tag', c.tag));
        b.addEventListener('click', function () { addItem(c.make()); });
        return b;
      });

      addSec('Power & MFD (Key Input)', KEY_PRESETS, function (p) {
        var b = el('button', 'gg-pal-btn'); b.type = 'button';
        b.appendChild(el('span', '', p.label + ' (' + p.keys.toUpperCase() + ')')); b.appendChild(el('span', 'gg-pal-tag', 'KEY'));
        b.addEventListener('click', function () { addItem({ uid: 'b_' + Date.now(), kind: 'button', inputType: 'key', label: p.label, keys: p.keys, tone: p.tone, light: '', w: 160, h: 96 }); });
        return b;
      });

      addSec('Action Buttons', ACTION_PRESETS, function (p) {
        var b = el('button', 'gg-pal-btn'); b.type = 'button';
        b.appendChild(el('span', '', p.label)); b.appendChild(el('span', 'gg-pal-tag', 'BTN'));
        b.addEventListener('click', function () { addItem({ uid: 'b_' + Date.now(), kind: 'button', label: p.label, action: p.action, tone: p.tone, light: p.light || '', w: 200, h: 96 }); });
        return b;
      });

      addSec('Dials & Readouts', TELEMETRY_ENDPOINTS, function (ep) {
        var b = el('button', 'gg-pal-btn'); b.type = 'button';
        b.appendChild(el('span', '', ep[0])); b.appendChild(el('span', 'gg-pal-tag', ep[4]));
        b.addEventListener('click', function () { addItem({ uid: 'r_' + Date.now(), kind: 'readout', label: ep[0].replace(/^[^:]+:\s*/, ''), path: ep[1], unit: ep[2], max: ep[3], style: ep[4], tone: 'cyan', w: 220, h: ep[4] === 'dial' ? 160 : 104 }); });
        return b;
      });

      addSec('Telemetry Widgets', WIDGET_CATALOG, function (w) {
        var b = el('button', 'gg-pal-btn'); b.type = 'button';
        b.appendChild(el('span', '', w.title)); b.appendChild(el('span', 'gg-pal-tag', 'PANEL'));
        b.addEventListener('click', function () { addItem({ uid: 'w_' + Date.now(), kind: 'widget', widgetId: w.id, w: (w.defaultSpan || 1) * 280, h: 220 }); });
        return b;
      });

      var livePaths = collectExposedPaths(lastRenderArgs);
      if (q && livePaths.length) {
        addSec('Live Endpoints', livePaths, function (p) {
          var b = el('button', 'gg-pal-btn'); b.type = 'button';
          b.appendChild(el('span', '', p)); b.appendChild(el('span', 'gg-pal-tag', 'LIVE'));
          b.addEventListener('click', function () { addItem({ uid: 'r_' + Date.now(), kind: 'readout', label: p.split('.').slice(-1)[0].toUpperCase(), path: p, unit: '', max: 100, style: 'readout', tone: 'cyan', w: 220, h: 104 }); });
          return b;
        });
      }

      if (cachedActions.length) {
        addSec('Game Actions (' + cachedActions.length + ')', cachedActions.slice(0, q ? 40 : 15), function (a) {
          var id = typeof a === 'string' ? a : (a.action_name || a.name || a.id || '');
          var b = el('button', 'gg-pal-btn'); b.type = 'button';
          b.appendChild(el('span', '', id)); b.appendChild(el('span', 'gg-pal-tag', a.category || 'ACT'));
          b.addEventListener('click', function () { addItem({ uid: 'b_' + Date.now(), kind: 'button', label: id.replace(/^v_/, '').replace(/_/g, ' ').slice(0, 24), action: id, tone: 'cyan', light: '', w: 200, h: 96 }); });
          return b;
        });
      }
    }
    fillList();
  }

  function buildInspector(host) {
    host.textContent = '';
    host.appendChild(el('div', 'gg-pal-head', 'Inspector'));
    var item = layout.find(function (it) { return it.uid === selectedUid; });
    if (!item) {
      host.appendChild(el('div', 'muted small', 'Click any tile on the canvas to edit its label, color, endpoint, action, or exact size.'));
      return;
    }

    function field(lbl, inp) {
      var f = el('div', 'gg-insp-field');
      f.appendChild(el('label', '', lbl));
      f.appendChild(inp);
      host.appendChild(f);
      return inp;
    }
    function textInp(val, onCh) {
      var i = el('input'); i.type = 'text'; i.value = val || '';
      i.addEventListener('input', function () { onCh(i.value); saveLayout(); draw(false); });
      return i;
    }
    function selInp(opts, val, onCh) {
      var s = el('select');
      opts.forEach(function (o) { s.appendChild(new Option(o[1], o[0])); });
      s.value = val || opts[0][0];
      s.addEventListener('change', function () { onCh(s.value); saveLayout(); draw(false); });
      return s;
    }

    if (item.kind === 'button') {
      field('Button Label', textInp(item.label, function (v) { item.label = v; }));
      var typeSel = selInp([['action', 'Game Action'], ['key', 'Keyboard Key / Chord']], item.inputType || 'action', function (v) {
        item.inputType = v;
        if (v === 'key' && !item.keys) item.keys = 'f5';
        buildInspector(host);
      });
      field('Input Type', typeSel);
      if (item.inputType === 'key') {
        var keyWrap = el('div', 'gg-key-row');
        var keyInp = textInp(item.keys, function (v) { item.keys = v; });
        keyInp.placeholder = 'f5 or lctrl+f5';
        var recBtn = el('button', 'btn small-btn gg-key-rec', 'Record'); recBtn.type = 'button';
        var recHandler = null;
        var stopRec = function () {
          if (recHandler) { window.removeEventListener('keydown', recHandler, true); recHandler = null; }
          recBtn.classList.remove('recording');
          recBtn.textContent = 'Record';
        };
        recBtn.addEventListener('click', function () {
          if (recHandler) { stopRec(); return; }
          recBtn.classList.add('recording');
          recBtn.textContent = 'Press key…';
          recHandler = function (e) {
            if (!document.body.contains(recBtn)) { stopRec(); return; }
            e.preventDefault(); e.stopPropagation();
            if (e.key === 'Control' || e.key === 'Shift' || e.key === 'Alt' || e.key === 'Meta') return;
            var mapped = mapKeyEvent(e);
            if (mapped) {
              item.keys = mapped;
              keyInp.value = mapped;
              saveLayout(); draw(false);
            }
            stopRec();
          };
          window.addEventListener('keydown', recHandler, true);
        });
        keyWrap.appendChild(keyInp); keyWrap.appendChild(recBtn);
        field('Key / Chord (e.g. f5, lctrl+1)', keyWrap);
      } else {
        field('Game Action ID', textInp(item.action, function (v) { item.action = v; }));
      }
      field('Color Tone', selInp([['cyan', 'Cyan'], ['amber', 'Amber'], ['red', 'Red']], item.tone, function (v) { item.tone = v; }));
      field('Indicator Light', selInp(LIGHT_OPTIONS, item.light, function (v) { item.light = v; }));
    } else if (item.kind === 'readout') {
      field('Label', textInp(item.label, function (v) { item.label = v; }));
      field('Endpoint Path', textInp(item.path, function (v) { item.path = v; }));
      field('Display Style', selInp([['dial', 'Arc Dial'], ['bar', 'Segmented Bar'], ['readout', 'Digital Readout']], item.style, function (v) { item.style = v; }));
      field('Unit', textInp(item.unit, function (v) { item.unit = v; }));
      var maxI = el('input'); maxI.type = 'number'; maxI.value = String(item.max || 100);
      maxI.addEventListener('input', function () { item.max = Number(maxI.value) || 100; saveLayout(); draw(false); });
      field('Max Value', maxI);
      field('Color Tone', selInp([['cyan', 'Cyan'], ['amber', 'Amber'], ['red', 'Red'], ['cool', 'Blue']], item.tone, function (v) { item.tone = v; }));
    } else {
      field('Widget', selInp(WIDGET_CATALOG.map(function (w) { return [w.id, w.title]; }), item.widgetId, function (v) { item.widgetId = v; }));
    }

    var geo = el('div', 'gg-insp-2col');
    [['X', 'x', 0], ['Y', 'y', 0], ['W', 'w', 110], ['H', 'h', 76]].forEach(function (g) {
      var f = el('div', 'gg-insp-field'); f.appendChild(el('label', '', g[0]));
      var ni = el('input'); ni.type = 'number'; ni.value = String(item[g[1]]);
      ni.addEventListener('input', function () { item[g[1]] = Math.max(g[2], Number(ni.value) || g[2]); saveLayout(); draw(false); });
      f.appendChild(ni); geo.appendChild(f);
    });
    host.appendChild(geo);

    var actRow = el('div', 'row');
    var dupBtn = el('button', 'btn small-btn', 'Duplicate'); dupBtn.type = 'button';
    dupBtn.addEventListener('click', function () {
      pushUndo();
      var copy = JSON.parse(JSON.stringify(item));
      copy.uid = item.kind[0] + '_' + Date.now();
      copy.x += 16; copy.y += 16;
      layout.push(copy); selectedUid = copy.uid; saveLayout(); draw(true);
    });
    var delBtn = el('button', 'btn danger small-btn', 'Delete'); delBtn.type = 'button';
    delBtn.addEventListener('click', function () {
      pushUndo();
      layout = layout.filter(function (x) { return x.uid !== item.uid; });
      selectedUid = null; saveLayout(); draw(true);
    });
    actRow.appendChild(dupBtn); actRow.appendChild(delBtn);
    host.appendChild(actRow);
  }

  var moving = false;
  var resizing = false;
  var editHost = null, studioHost = null, paletteHost = null, gridHost = null, inspectorHost = null;

  function ensureHosts(root) {
    if (!editHost || editHost.parentNode !== root) {
      root.textContent = '';
      editHost = el('div', 'gg-edit-host');
      studioHost = el('div', 'gg-studio no-edit');
      paletteHost = el('aside', 'gg-palette'); paletteHost.hidden = true;
      gridHost = el('div', 'gg-grid-host');
      inspectorHost = el('aside', 'gg-inspector'); inspectorHost.hidden = true;
      studioHost.appendChild(paletteHost);
      studioHost.appendChild(gridHost);
      studioHost.appendChild(inspectorHost);
      root.appendChild(editHost);
      root.appendChild(studioHost);
      if (typeof ResizeObserver !== 'undefined') {
        var ro = new ResizeObserver(function () {
          if (!moving && !resizing && gridHost.clientWidth > 0) draw(false);
        });
        ro.observe(gridHost);
      }
    }
  }

  function snap(v) { return Math.round(v / 8) * 8; }

  function draw(rebuildToolbar) {
    var root = document.getElementById('dash-root');
    if (!root) return;
    ensureHosts(root);

    if (rebuildToolbar) {
      editHost.textContent = '';
      studioHost.className = 'gg-studio' + (editMode ? '' : ' no-edit');
      paletteHost.hidden = !editMode;
      inspectorHost.hidden = !editMode;
      if (editMode) {
        buildEditToolbar(editHost);
        buildPalette(paletteHost);
        buildInspector(inspectorHost);
      }
    }

    if (moving || resizing) return;
    var scroller = root.closest('.view-scroll');
    var prevScroll = scroller ? scroller.scrollTop : 0;

    var canvas = el('div', 'gg-canvas' + (editMode ? ' editing' : ''));
    var availW = gridHost.clientWidth || root.clientWidth;
    if (!availW) return;
    var DESIGN_W = 1160;
    var scaleX = availW > 120 ? (availW / DESIGN_W) : 1;
    var contentH = 0;
    layout.forEach(function (item, idx) {
      normalizeItem(item, idx);
      contentH = Math.max(contentH, item.y + item.h + 16);
    });
    var hostTop = gridHost.getBoundingClientRect().top || 0;
    var availH = Math.max(0, window.innerHeight - hostTop - 16);
    var scaleY = (!editMode && contentH > 0 && availH > contentH) ? Math.min(1.85, availH / contentH) : 1;
    var maxBottom = Math.max(400, Math.round(contentH * scaleY));
    layout.forEach(function (item, idx) {
      var wrap = el('div', 'gg-item' + (editMode && item.uid === selectedUid ? ' selected' : ''));
      wrap.style.left = Math.round(item.x * scaleX) + 'px';
      wrap.style.top = Math.round(item.y * scaleY) + 'px';
      wrap.style.width = Math.max(80, Math.round(item.w * scaleX)) + 'px';
      wrap.style.height = Math.round(item.h * scaleY) + 'px';

      if (editMode) {
        wrap.addEventListener('mousedown', function () {
          if (selectedUid !== item.uid) {
            selectedUid = item.uid;
            buildInspector(inspectorHost);
            canvas.querySelectorAll('.gg-item.selected').forEach(function (n) { n.classList.remove('selected'); });
            wrap.classList.add('selected');
          }
        });
        var bar = el('div', 'gg-edit-overlay');
        bar.appendChild(el('span', 'muted', '⋮⋮ ' + (item.label || item.widgetId || item.kind).toUpperCase() + ' (' + item.w + '×' + item.h + ')'));
        var btns = el('div', 'gg-edit-btns');
        var del = el('button', 'gg-mini-btn danger', '✕'); del.type = 'button';
        var deleted = false;
        var doDelete = function () {
          if (deleted) return;
          deleted = true;
          pushUndo();
          layout.splice(idx, 1);
          if (selectedUid === item.uid) selectedUid = null;
          saveLayout();
          draw(true);
        };
        del.addEventListener('mousedown', function (e) {
          if (e.button !== 0) return;
          e.preventDefault();
          e.stopPropagation();
          doDelete();
        });
        del.addEventListener('click', function (e) {
          e.stopPropagation();
          if (e.detail === 0) doDelete();
        });
        btns.appendChild(del);
        bar.appendChild(btns);

        // Free-drag anywhere on canvas (magnetic panel snap, hold Alt to free move)
        bar.addEventListener('mousedown', function (e) {
          if (e.button !== 0) return;
          e.preventDefault();
          moving = true;
          wrap.classList.add('dragging');
          var startX = e.clientX, startY = e.clientY;
          var origX = item.x, origY = item.y;
          var guideX = el('div', 'gg-guide-x'), guideY = el('div', 'gg-guide-y');
          guideX.hidden = true; guideY.hidden = true;
          canvas.appendChild(guideX); canvas.appendChild(guideY);

          function snapToPanels(rawX, rawY) {
            var bestX = snap(rawX), bestY = snap(rawY), gx = null, gy = null;
            var distX = 14, distY = 14;
            for (var i = 0; i < layout.length; i++) {
              if (i === idx) continue;
              var o = layout[i];
              var xCands = [
                [o.x, o.x],
                [o.x + o.w, o.x + o.w],             // flush right side-by-side (0px)
                [o.x + o.w + 8, o.x + o.w + 8],     // 8px gap right
                [o.x - item.w, o.x],                // flush left side-by-side (0px)
                [o.x - 8 - item.w, o.x - 8],        // 8px gap left
                [o.x + o.w - item.w, o.x + o.w],    // align right edges
              ];
              for (var xi = 0; xi < xCands.length; xi++) {
                var dx = Math.abs(rawX - xCands[xi][0]);
                if (dx < distX) { distX = dx; bestX = xCands[xi][0]; gx = xCands[xi][1]; }
              }
              var yCands = [
                [o.y, o.y],
                [o.y + o.h, o.y + o.h],             // flush below (0px)
                [o.y + o.h + 8, o.y + o.h + 8],     // 8px gap below
                [o.y - item.h, o.y],                // flush above (0px)
                [o.y - 8 - item.h, o.y - 8],        // 8px gap above
                [o.y + o.h - item.h, o.y + o.h],    // align bottom edges
              ];
              for (var yi = 0; yi < yCands.length; yi++) {
                var dy = Math.abs(rawY - yCands[yi][0]);
                if (dy < distY) { distY = dy; bestY = yCands[yi][0]; gy = yCands[yi][1]; }
              }
            }
            return { x: Math.max(0, bestX), y: Math.max(0, bestY), gx: gx, gy: gy };
          }

          function onMove(ev) {
            var rawX = Math.max(0, origX + (ev.clientX - startX) / scaleX);
            var rawY = Math.max(0, origY + (ev.clientY - startY));
            if (ev.altKey) {
              item.x = Math.round(rawX);
              item.y = Math.round(rawY);
              guideX.hidden = true; guideY.hidden = true;
            } else {
              var s = snapToPanels(rawX, rawY);
              item.x = s.x; item.y = s.y;
              if (s.gx !== null) { guideX.hidden = false; guideX.style.left = Math.round(s.gx * scaleX) + 'px'; } else guideX.hidden = true;
              if (s.gy !== null) { guideY.hidden = false; guideY.style.top = s.gy + 'px'; } else guideY.hidden = true;
            }
            wrap.style.left = Math.round(item.x * scaleX) + 'px';
            wrap.style.top = item.y + 'px';
            canvas.style.minHeight = Math.max(maxBottom, item.y + item.h + 24) + 'px';
          }
          function onUp() {
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
            guideX.remove(); guideY.remove();
            moving = false;
            wrap.classList.remove('dragging');
            saveLayout();
            buildInspector(inspectorHost);
            draw(false);
          }
          window.addEventListener('mousemove', onMove);
          window.addEventListener('mouseup', onUp);
        });
        wrap.appendChild(bar);
      }

      if (item.kind === 'button') {
        var lit = evalLight(item.light, lastRenderArgs.state, lastRenderArgs.flight);
        var btn = el('button', 'gg-action-btn tone-' + (item.tone || 'cyan') + (lit ? ' lit' : ''));
        btn.type = 'button';
        btn.appendChild(el('span', 'gg-action-led'));
        btn.appendChild(el('span', 'gg-action-lbl', item.label || 'Action'));
        if (item.inputType === 'key' && item.keys) {
          btn.appendChild(el('span', 'gg-action-sub', String(item.keys).toUpperCase()));
        }
        btn.addEventListener('mousedown', function (e) {
          if (e.button !== 0) return;
          if (item.inputType === 'key') triggerKey(item.keys, btn);
          else trigger(item.action, btn);
        });
        wrap.appendChild(btn);
      } else if (item.kind === 'readout') {
        var rawVal = resolveEndpoint(item.path, lastRenderArgs);
        var numVal = typeof rawVal === 'number' && isFinite(rawVal) ? rawVal : null;
        var toneCol = item.tone === 'amber' ? '#e2a43b' : item.tone === 'red' ? '#ff4d5e' : item.tone === 'cool' ? '#4da6ff' : '#00e5a8';
        var rCard = el('section', 'cp-card');
        var rHead = el('div', 'cp-head');
        rHead.appendChild(el('span', 'cp-title', item.label || item.path));
        rCard.appendChild(rHead);
        var rBody = el('div', 'cp-body');
        if (item.style === 'dial') {
          var maxV = item.max || 100;
          var ratio = numVal !== null ? Math.max(0, Math.min(1, numVal / maxV)) : 0;
          var polar = function (deg) { var r = deg * Math.PI / 180; return [50 + 34 * Math.cos(r), 50 + 34 * Math.sin(r)]; };
          var arc = function (fDeg, tDeg) { var a = polar(fDeg), b = polar(tDeg); return 'M' + a[0].toFixed(2) + ' ' + a[1].toFixed(2) + ' A34 34 0 ' + (tDeg - fDeg > 180 ? 1 : 0) + ' 1 ' + b[0].toFixed(2) + ' ' + b[1].toFixed(2); };
          var arcLen = 2 * Math.PI * 34 * (270 / 360);
          var s = svg('svg', { viewBox: '0 0 100 84' }, 'sc-dial-svg');
          s.appendChild(svg('path', { d: arc(135, 405), fill: 'none', stroke: '#1e2938', 'stroke-width': 8, 'stroke-linecap': 'round' }));
          if (ratio > 0.005) s.appendChild(svg('path', { d: arc(135, 405), fill: 'none', stroke: toneCol, 'stroke-width': 8, 'stroke-linecap': 'round', 'stroke-dasharray': arcLen.toFixed(2), 'stroke-dashoffset': (arcLen * (1 - ratio)).toFixed(2) }));
          var valTxt = svg('text', { x: 50, y: 54, 'text-anchor': 'middle', fill: '#ffffff', 'font-size': '16', 'font-weight': '700', 'font-family': 'monospace' });
          valTxt.textContent = numVal !== null ? fmt(numVal, numVal % 1 ? 1 : 0) : (rawVal !== undefined ? String(rawVal).slice(0, 8) : '–');
          s.appendChild(valTxt);
          rBody.appendChild(s);
          if (item.unit) rBody.appendChild(el('div', 'cp-stat-k', item.unit));
        } else if (item.style === 'bar') {
          var maxB = item.max || 100;
          var pctB = numVal !== null ? Math.max(0, Math.min(100, (numVal / maxB) * 100)) : 0;
          var topR = el('div', 'cp-seg-top');
          topR.appendChild(el('span', 'cp-seg-lbl', item.unit || ''));
          topR.appendChild(el('span', 'cp-seg-val', numVal !== null ? fmt(numVal, numVal % 1 ? 1 : 0) + (item.unit ? ' ' + item.unit : '') : '–'));
          var segs = el('div', 'cp-segs');
          var filled = Math.round(pctB / 5);
          for (var si = 0; si < 20; si++) segs.appendChild(el('div', 'cp-seg' + (si < filled ? (item.tone === 'red' ? ' red' : item.tone === 'amber' ? ' gold' : ' on') : '')));
          rBody.appendChild(topR); rBody.appendChild(segs);
        } else {
          var dBox = el('div', 'cp-stat-box');
          var dVal;
          if (item.path === 'ship.quantum.etaSeconds' && window.sctDisplay && window.sctDisplay.fmtEta) dVal = window.sctDisplay.fmtEta(numVal);
          else if (item.path === 'ship.quantum.remainingDistanceM' && window.sctDisplay && window.sctDisplay.fmtDist) dVal = window.sctDisplay.fmtDist(numVal);
          else dVal = numVal !== null ? fmt(numVal, numVal % 1 ? 1 : 0) + (item.unit ? ' ' + item.unit : '') : (rawVal !== undefined && rawVal !== '' ? String(rawVal) : '–');
          dBox.appendChild(el('div', 'cp-stat-v', dVal));
          rBody.appendChild(dBox);
        }
        rCard.appendChild(rBody);
        wrap.appendChild(rCard);
      } else {
        var meta = WIDGET_CATALOG.find(function (w) { return w.id === item.widgetId; }) || { title: item.widgetId };
        var card = el('section', 'cp-card');
        var head = el('div', 'cp-head');
        head.appendChild(el('span', 'cp-title', meta.title));
        card.appendChild(head);
        card.appendChild(renderWidgetBody(item.widgetId, lastRenderArgs));
        wrap.appendChild(card);
      }

      if (editMode) {
        var rHandle = el('div', 'gg-resize-handle');
        rHandle.title = 'Drag to freely resize width & height';
        rHandle.addEventListener('mousedown', function (e) {
          e.preventDefault();
          e.stopPropagation();
          resizing = true;
          var startX = e.clientX, startY = e.clientY;
          var startW = item.w, startH = item.h;
          function onMove(ev) {
            var rawW = Math.max(110, startW + (ev.clientX - startX) / scaleX);
            var rawH = Math.max(76, startH + (ev.clientY - startY));
            if (ev.altKey) {
              item.w = Math.round(rawW);
              item.h = Math.round(rawH);
            } else {
              var bestW = snap(rawW), bestH = snap(rawH), dw = 14, dh = 14;
              var right = item.x + rawW, bottom = item.y + rawH;
              for (var i = 0; i < layout.length; i++) {
                if (i === idx) continue;
                var o = layout[i];
                [o.x, o.x - 8, o.x + o.w].forEach(function (tx) {
                  var d = Math.abs(right - tx);
                  if (d < dw && tx - item.x >= 110) { dw = d; bestW = tx - item.x; }
                });
                [o.y, o.y - 8, o.y + o.h].forEach(function (ty) {
                  var d = Math.abs(bottom - ty);
                  if (d < dh && ty - item.y >= 76) { dh = d; bestH = ty - item.y; }
                });
              }
              item.w = Math.max(110, bestW);
              item.h = Math.max(76, bestH);
            }
            wrap.style.width = Math.max(80, Math.round(item.w * scaleX)) + 'px';
            wrap.style.height = item.h + 'px';
            canvas.style.minHeight = Math.max(maxBottom, item.y + item.h + 24) + 'px';
          }
          function onUp() {
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
            resizing = false;
            saveLayout();
            buildInspector(inspectorHost);
            draw(false);
          }
          window.addEventListener('mousemove', onMove);
          window.addEventListener('mouseup', onUp);
        });
        wrap.appendChild(rHandle);
      }
      canvas.appendChild(wrap);
    });
    canvas.style.minHeight = maxBottom + 'px';
    gridHost.replaceChildren(canvas);
    if (scroller && prevScroll) scroller.scrollTop = prevScroll;
  }

  function toggleEdit(force) {
    editMode = typeof force === 'boolean' ? force : !editMode;
    if (editMode && window.sct && window.sct.gameActions && !cachedActions.length) {
      window.sct.gameActions().then(function (r) {
        if (r && r.ok && Array.isArray(r.actions)) { cachedActions = r.actions; if (editMode) draw(true); }
      }).catch(function () {});
    }
    var btn = document.getElementById('dash-custom');
    if (btn) {
      btn.classList.toggle('active', editMode);
      btn.setAttribute('aria-expanded', String(editMode));
      btn.textContent = editMode ? 'DONE' : 'EDIT';
    }
    draw(true);
  }

  var editBtn = document.getElementById('dash-custom');
  if (editBtn) editBtn.addEventListener('click', function () { toggleEdit(); });
  window.addEventListener('resize', function () { draw(false); });
  setInterval(function () {
    if (document.hidden) return;
    var tiles = document.querySelectorAll('.exec-hangar-tile');
    for (var i = 0; i < tiles.length; i++) updateExecHangarTile(tiles[i]);
  }, 1000);

  window.DashUI = {
    render: function (args) {
      if (args) {
        if (args.state !== undefined) lastRenderArgs.state = args.state;
        if (args.player !== undefined) lastRenderArgs.player = args.player;
        if (args.flight !== undefined) lastRenderArgs.flight = args.flight;
        if (args.events !== undefined) lastRenderArgs.events = args.events;
        if (args.orgRoster !== undefined) lastRenderArgs.orgRoster = args.orgRoster;
        if (args.hasOrgAccess !== undefined) lastRenderArgs.hasOrgAccess = args.hasOrgAccess;
      }
      draw();
    },
    setOrgRoster: function (r, hasAccess) {
      lastRenderArgs.orgRoster = r;
      lastRenderArgs.hasOrgAccess = hasAccess;
      draw();
    },
    setMedState: function (mine) {
      lastRenderArgs.medMine = mine || null;
      draw();
    },
  };
})();
