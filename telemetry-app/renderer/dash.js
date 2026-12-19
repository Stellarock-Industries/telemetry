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

  var STORAGE_KEY = 'sct.customDash.v2';
  var editMode = false;
  var showAddBtnModal = false;
  var cachedActions = [];
  var lastRenderArgs = { state: null, player: null, flight: null, events: [], orgRoster: null, hasOrgAccess: true };
  var busyTrigger = false;

  var WIDGET_CATALOG = [
    { id: 'player', title: 'Player & Location', defaultSpan: 1 },
    { id: 'vitals', title: 'Actor Vitals', defaultSpan: 1 },
    { id: 'env', title: 'Environment', defaultSpan: 1 },
    { id: 'vehicle', title: 'Vehicle Info', defaultSpan: 1 },
    { id: 'boost', title: 'Thruster Boost', defaultSpan: 1 },
    { id: 'fuel', title: 'Vehicle Fuel', defaultSpan: 1 },
    { id: 'instruments', title: 'Flight Instruments', defaultSpan: 1 },
    { id: 'annunciators', title: 'Annunciators', defaultSpan: 1 },
    { id: 'ifcs', title: 'IFCS Toggles', defaultSpan: 2 },
    { id: 'power', title: 'Power Subsystems', defaultSpan: 1 },
    { id: 'force_feedback', title: 'Force Feedback', defaultSpan: 1 },
    { id: 'weapons', title: 'Weapons & Countermeasures', defaultSpan: 1 },
    { id: 'server', title: 'Server & Contract', defaultSpan: 1 },
    { id: 'org', title: 'Org Members (Live)', defaultSpan: 2 },
    { id: 'med', title: 'Medical Beacon', defaultSpan: 1 },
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
      if (!args.hasOrgAccess) {
        box.appendChild(el('div', 'muted small', 'Requires org.access permission.'));
      } else if (!args.orgRoster || !args.orgRoster.members || !args.orgRoster.members.length) {
        box.appendChild(el('div', 'muted small', 'No active org members in-game right now.'));
      } else {
        args.orgRoster.members.slice(0, 6).forEach(function (m) {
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
      var mBtn = el('button', 'btn danger', 'Request Medic');
      mBtn.type = 'button';
      mBtn.addEventListener('click', function () {
        if (editMode || !window.sct) return;
        mBtn.disabled = true;
        var loc = pl.location ? pl.location + (pl.jurisdiction ? ' (' + pl.jurisdiction + ')' : '') : '';
        window.sct.medRequest('Quick beacon from Dashboard', loc).finally(function () { mBtn.disabled = false; });
      });
      box.appendChild(el('div', 'muted small', pl.location ? 'Location ready: ' + pl.location : 'Sends medical alert to org medics.'));
      box.appendChild(mBtn);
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
    left.appendChild(el('strong', 'gold', 'EDIT MODE'));
    left.appendChild(el('span', 'muted small', 'Drag ⋮⋮ to snap to panels (hold Alt for free move) · Drag ↘ to resize.'));
    var right = el('div', 'row');
    var addBtn = el('button', 'btn primary', '+ Add Action Button');
    addBtn.type = 'button';
    addBtn.addEventListener('click', function () {
      showAddBtnModal = !showAddBtnModal;
      if (showAddBtnModal && window.sct && window.sct.gameActions && !cachedActions.length) {
        window.sct.gameActions().then(function (r) {
          if (r && r.ok && Array.isArray(r.actions)) { cachedActions = r.actions; draw(true); }
        }).catch(function () {});
      }
      draw(true);
    });
    var resetBtn = el('button', 'btn', 'Reset Default');
    resetBtn.type = 'button';
    resetBtn.addEventListener('click', function () {
      layout = defaultLayout();
      saveLayout();
      draw(true);
    });
    var doneBtn = el('button', 'btn', 'Done Editing');
    doneBtn.type = 'button';
    doneBtn.addEventListener('click', function () { toggleEdit(false); });
    right.appendChild(addBtn); right.appendChild(resetBtn); right.appendChild(doneBtn);
    bar.appendChild(left); bar.appendChild(right);
    root.appendChild(bar);

    // Widget Adder Catalog
    var catWrap = el('div', 'gg-modal');
    catWrap.appendChild(el('div', 'cp-title', 'Add Widget from Telemetry App'));
    var cat = el('div', 'gg-catalog');
    WIDGET_CATALOG.forEach(function (w) {
      var b = el('button', 'btn small-btn', '+ ' + w.title);
      b.type = 'button';
      b.addEventListener('click', function () {
        var maxY = layout.reduce(function (m, it) { return Math.max(m, (it.y || 0) + (it.h || 200)); }, 0);
        layout.push({ uid: 'w_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), kind: 'widget', widgetId: w.id, x: 8, y: maxY + 12, w: (w.defaultSpan || 1) * 280, h: 220 });
        saveLayout();
        draw(false);
      });
      cat.appendChild(b);
    });
    catWrap.appendChild(cat);
    root.appendChild(catWrap);

    if (showAddBtnModal) {
      var mod = el('form', 'gg-modal');
      mod.appendChild(el('div', 'cp-title', 'Create Custom Telemetry Button'));
      var row1 = el('div', 'row');
      var presetSel = el('select', 'btn');
      presetSel.appendChild(new Option('Quick preset (optional)…', ''));
      ACTION_PRESETS.forEach(function (p, i) { presetSel.appendChild(new Option(p.label + ' (' + p.action + ')', String(i))); });
      var gameActSel = el('select', 'btn');
      gameActSel.appendChild(new Option(cachedActions.length ? 'All game actions (' + cachedActions.length + ')…' : 'All game actions (connect game to load)…', ''));
      cachedActions.forEach(function (a) {
        var id = typeof a === 'string' ? a : (a.name || a.id || '');
        var lbl = (a && a.display_name) || id;
        if (id) gameActSel.appendChild(new Option(lbl + ' [' + id + ']', id));
      });
      var lblInp = el('input'); lblInp.type = 'text'; lblInp.placeholder = 'Button Label (e.g. Landing Gear)'; lblInp.required = true; lblInp.maxLength = 30;
      var actInp = el('input'); actInp.type = 'text'; actInp.placeholder = 'Game Action ID (e.g. v_toggle_landing_system)'; actInp.required = true; actInp.maxLength = 80;
      row1.appendChild(presetSel); row1.appendChild(gameActSel); row1.appendChild(lblInp); row1.appendChild(actInp);

      gameActSel.addEventListener('change', function () {
        if (!gameActSel.value) return;
        actInp.value = gameActSel.value;
        if (!lblInp.value.trim()) lblInp.value = gameActSel.options[gameActSel.selectedIndex].text.replace(/\s*\[.*\]$/, '').slice(0, 28);
      });

      var row2 = el('div', 'row');
      var toneSel = el('select', 'btn');
      [['cyan', 'Cyan'], ['amber', 'Amber'], ['red', 'Red']].forEach(function (t) { toneSel.appendChild(new Option('Color: ' + t[1], t[0])); });
      var lightSel = el('select', 'btn');
      LIGHT_OPTIONS.forEach(function (l) { lightSel.appendChild(new Option('Light: ' + l[1], l[0])); });
      var spanSel = el('select', 'btn');
      spanSel.appendChild(new Option('Size: 1x', '1'));
      spanSel.appendChild(new Option('Size: 2x', '2'));
      var subBtn = el('button', 'btn primary', 'Add Button'); subBtn.type = 'submit';
      var cancelBtn = el('button', 'btn', 'Cancel'); cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', function () { showAddBtnModal = false; draw(true); });
      row2.appendChild(toneSel); row2.appendChild(lightSel); row2.appendChild(spanSel); row2.appendChild(subBtn); row2.appendChild(cancelBtn);

      presetSel.addEventListener('change', function () {
        if (presetSel.value === '') return;
        var p = ACTION_PRESETS[Number(presetSel.value)];
        if (!p) return;
        lblInp.value = p.label; actInp.value = p.action; toneSel.value = p.tone; lightSel.value = p.light || '';
      });

      mod.addEventListener('submit', function (e) {
        e.preventDefault();
        if (!lblInp.value.trim() || !actInp.value.trim()) return;
        var maxY = layout.reduce(function (m, it) { return Math.max(m, (it.y || 0) + (it.h || 200)); }, 0);
        layout.push({
          uid: 'b_' + Date.now(),
          kind: 'button',
          label: lblInp.value.trim(),
          action: actInp.value.trim(),
          tone: toneSel.value || 'cyan',
          light: lightSel.value || '',
          x: 8,
          y: maxY + 12,
          w: (Number(spanSel.value) || 1) * 260,
          h: 100,
        });
        showAddBtnModal = false;
        saveLayout();
        draw(true);
      });
      mod.appendChild(row1); mod.appendChild(row2);
      root.appendChild(mod);
    }
  }

  var moving = false;
  var resizing = false;
  var editHost = null, gridHost = null;

  function ensureHosts(root) {
    if (!editHost || editHost.parentNode !== root) {
      root.textContent = '';
      editHost = el('div', 'gg-edit-host');
      gridHost = el('div', 'gg-grid-host');
      root.appendChild(editHost);
      root.appendChild(gridHost);
    }
  }

  function snap(v) { return Math.round(v / 8) * 8; }

  function draw(rebuildToolbar) {
    var root = document.getElementById('dash-root');
    if (!root) return;
    ensureHosts(root);

    if (rebuildToolbar) {
      editHost.textContent = '';
      if (editMode) buildEditToolbar(editHost);
    }

    if (moving || resizing) return;
    gridHost.textContent = '';

    var canvas = el('div', 'gg-canvas' + (editMode ? ' editing' : ''));
    var maxBottom = 700;
    layout.forEach(function (item, idx) {
      normalizeItem(item, idx);
      maxBottom = Math.max(maxBottom, item.y + item.h + 40);
      var wrap = el('div', 'gg-item');
      wrap.style.left = item.x + 'px';
      wrap.style.top = item.y + 'px';
      wrap.style.width = item.w + 'px';
      wrap.style.height = item.h + 'px';

      if (editMode) {
        var bar = el('div', 'gg-edit-overlay');
        bar.appendChild(el('span', 'muted', '⋮⋮ ' + (item.kind === 'button' ? 'BUTTON' : 'WIDGET') + ' (' + item.w + '×' + item.h + ')'));
        var btns = el('div', 'gg-edit-btns');
        var del = el('button', 'gg-mini-btn danger', '✕'); del.type = 'button';
        del.addEventListener('mousedown', function (e) { e.stopPropagation(); });
        del.addEventListener('click', function () { layout.splice(idx, 1); saveLayout(); draw(false); });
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
            var distX = 12, distY = 12, GAP = 8;
            for (var i = 0; i < layout.length; i++) {
              if (i === idx) continue;
              var o = layout[i];
              var xCands = [
                [o.x, o.x],
                [o.x + o.w + GAP, o.x + o.w + GAP],
                [o.x - GAP - item.w, o.x - GAP],
                [o.x + o.w - item.w, o.x + o.w],
              ];
              for (var xi = 0; xi < xCands.length; xi++) {
                var dx = Math.abs(rawX - xCands[xi][0]);
                if (dx < distX) { distX = dx; bestX = xCands[xi][0]; gx = xCands[xi][1]; }
              }
              var yCands = [
                [o.y, o.y],
                [o.y + o.h + GAP, o.y + o.h + GAP],
                [o.y - GAP - item.h, o.y - GAP],
                [o.y + o.h - item.h, o.y + o.h],
              ];
              for (var yi = 0; yi < yCands.length; yi++) {
                var dy = Math.abs(rawY - yCands[yi][0]);
                if (dy < distY) { distY = dy; bestY = yCands[yi][0]; gy = yCands[yi][1]; }
              }
            }
            return { x: Math.max(0, bestX), y: Math.max(0, bestY), gx: gx, gy: gy };
          }

          function onMove(ev) {
            var rawX = Math.max(0, origX + (ev.clientX - startX));
            var rawY = Math.max(0, origY + (ev.clientY - startY));
            if (ev.altKey) {
              item.x = Math.round(rawX);
              item.y = Math.round(rawY);
              guideX.hidden = true; guideY.hidden = true;
            } else {
              var s = snapToPanels(rawX, rawY);
              item.x = s.x; item.y = s.y;
              if (s.gx !== null) { guideX.hidden = false; guideX.style.left = s.gx + 'px'; } else guideX.hidden = true;
              if (s.gy !== null) { guideY.hidden = false; guideY.style.top = s.gy + 'px'; } else guideY.hidden = true;
            }
            wrap.style.left = item.x + 'px';
            wrap.style.top = item.y + 'px';
            canvas.style.minHeight = Math.max(maxBottom, item.y + item.h + 40) + 'px';
          }
          function onUp() {
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
            guideX.remove(); guideY.remove();
            moving = false;
            wrap.classList.remove('dragging');
            saveLayout();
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
        btn.addEventListener('mousedown', function (e) { if (e.button === 0) trigger(item.action, btn); });
        wrap.appendChild(btn);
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
            item.w = Math.max(110, snap(startW + (ev.clientX - startX)));
            item.h = Math.max(76, snap(startH + (ev.clientY - startY)));
            wrap.style.width = item.w + 'px';
            wrap.style.height = item.h + 'px';
            canvas.style.minHeight = Math.max(maxBottom, item.y + item.h + 40) + 'px';
          }
          function onUp() {
            window.removeEventListener('mousemove', onMove);
            window.removeEventListener('mouseup', onUp);
            resizing = false;
            saveLayout();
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
    gridHost.appendChild(canvas);
  }

  function toggleEdit(force) {
    editMode = typeof force === 'boolean' ? force : !editMode;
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
  };
})();
