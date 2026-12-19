'use strict';
/**
 * Pilot Flight View (sc.game.telemetry.v1, Star Citizen 5.0.0).
 * Every toggle/action button calls window.sct.gameTrigger(actionName) ONCE per user click
 * (never automated), using the official action IDs from sc-field-catalog/fields.toml.
 * Pure DOM/SVG + CSSOM so it complies with the strict CSP (style-src 'self').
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
  var fmtDist = function (m) {
    if (!ok(m)) return '–';
    if (m >= 1e9) return fmt(m / 1e9, 2) + ' Mkm';
    if (m >= 1000) return fmt(m / 1000, m >= 100000 ? 0 : 1) + ' km';
    return fmt(m, 0) + ' m';
  };
  var fmtEta = function (sec) {
    if (!ok(sec) || sec < 0) return '–';
    var s = Math.ceil(sec), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return (h > 0 ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(r).padStart(2, '0');
  };
  var prettyEnum = function (s) {
    if (!s) return '–';
    return String(s).toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
  };

  var AUTO_KEY = 'sc_flight_autoswitch';
  var autoSwitch = false;
  try { autoSwitch = localStorage.getItem(AUTO_KEY) === '1'; } catch { autoSwitch = false; }

  var ui = null;
  var lastIsPilot = false;
  var lastConnected = false;
  var busyAction = false;
  var feedbackTimer = null;

  var SYSTEMS = [
    { label: 'Landing gear', action: 'v_toggle_landing_system', read: function (s) { return stateFromDeploy(s.flight && s.flight.gear); } },
    { label: 'VTOL', action: 'v_vtol_toggle', read: function (s) { return stateFromDeploy(s.flight && s.flight.vtol); } },
    { label: 'Lights', action: 'v_lights', read: function (s) { return stateFromBool(s.lights, 'On', 'Off'); } },
    { label: 'Night vision', action: 'v_light_amplification_toggle', read: function (s) { return stateFromBool(s.flight && s.flight.assist && s.flight.assist.flight_light_amplification, 'On', 'Off'); } },
    { label: 'Doors', action: 'v_toggle_all_doors', read: function (s) {
      var d = s.doorsOpen;
      if (!d) return ['dim', '–'];
      return d === 'OPENED' ? ['warn', 'Open'] : ['ok', 'Closed'];
    } },
    { label: 'Door locks', action: 'v_toggle_all_doorlocks', read: function (s) {
      var d = s.doorsLock;
      if (!d) return ['dim', '–'];
      return d === 'LOCKED' ? ['ok', 'Locked'] : ['warn', 'Unlocked'];
    } },
    { label: 'All power', action: 'v_power_toggle', read: function (s) { return stateFromBool(s.power && s.power.powerplants, 'On', 'Off'); } },
    { label: 'Engines', action: 'v_power_toggle_thrusters', read: function (s) { return stateFromBool(s.power && s.power.engines, 'On', 'Off'); } },
    { label: 'Weapons pwr', action: 'v_power_toggle_weapons', read: function (s) { return stateFromBool(s.power && s.power.weapons, 'On', 'Off'); } },
    { label: 'Shields pwr', action: 'v_power_toggle_shields', read: function (s) { return stateFromBool(s.power && s.power.shield_generators, 'On', 'Off'); } },
  ];

  var IFCS = [
    { label: 'Coupled', key: 'ifcs_coupled', action: 'v_ifcs_vector_decoupling_toggle' },
    { label: 'ESP', key: 'ifcs_esp', action: 'v_ifcs_toggle_esp' },
    { label: 'Gravity comp', key: 'ifcs_gravity_compensation', action: 'v_ifcs_gravity_compensation_toggle' },
    { label: 'G-Safe', key: 'ifcs_g_safe', action: 'v_ifcs_toggle_gforce_safety' },
    { label: 'Cruise', key: 'ifcs_cruise_mode', action: 'v_ifcs_throttle_swap_mode' },
    { label: 'Speed limit', key: 'ifcs_speed_limiter', action: 'v_ifcs_speed_limiter_toggle' },
    { label: 'Prox assist', key: 'ifcs_proximity_assist', action: 'v_ifcs_proximity_assist_toggle' },
    { label: 'Stability', key: 'ifcs_stability', action: 'v_ifcs_stability_toggle' },
    { label: 'IFCS core', key: 'ifcs_core', action: 'v_ifcs_core_toggle' },
    { label: 'Wind comp', key: 'ifcs_wind_compensation', action: 'v_ifcs_wind_compensation_toggle' },
    { label: 'Command', key: 'ifcs_command_behaviour', action: 'v_ifcs_command_toggle' },
  ];

  var WPN_TOGGLES = [
    { label: 'Gimbals locked', key: 'gimbals_locked', action: 'v_weapon_gimbals_state_toggle' },
    { label: 'Staggered fire', key: 'staggered_fire', action: 'v_weapon_staggered_fire_toggle' },
    { label: 'Lag pips', key: 'use_lag_pips', action: 'v_weapon_pip_toggle_lead_lag' },
    { label: 'Single pip', key: 'use_single_pips', action: 'v_weapon_pip_combination_type_toggle' },
    { label: 'Fading pips', key: 'use_fading_pips', action: 'v_weapon_pip_fade_toggle' },
    { label: 'Prec. lines', key: 'precision_lines', action: 'v_weapon_pip_prec_line_toggle' },
    { label: 'Mag UI', key: 'magnified_ui', action: 'v_weapon_ui_scale_toggle' },
  ];

  var ANN_KEYS = ['PWR', 'WPN', 'THR', 'SHLD', 'COOL', 'QDRV', 'RADR', 'PROX', 'HIT', 'MISL'];

  function stateFromBool(v, onTxt, offTxt) {
    if (typeof v !== 'boolean') return ['dim', '–'];
    return v ? ['ok', onTxt || 'On'] : ['dim', offTxt || 'Off'];
  }
  function stateFromDeploy(v) {
    if (!v) return ['dim', '–'];
    if (v === 'DEPLOYED') return ['ok', 'Deployed'];
    if (v === 'DEPLOYING' || v === 'RETRACTING') return ['warn', prettyEnum(v)];
    if (v === 'RETRACTED') return ['dim', 'Retracted'];
    return ['dim', prettyEnum(v)];
  }
  function stateFromAvail(v) {
    if (v === 'ACTIVE') return ['ok', 'Active'];
    if (v === 'ENABLED') return ['gold', 'Armed'];
    if (v === 'OFF') return ['dim', 'Off'];
    return ['dim', '–'];
  }

  function showFeedback(text, tone) {
    if (!ui) return;
    clearTimeout(feedbackTimer);
    ui.feedback.textContent = text;
    ui.feedback.className = 'fl-feedback tone-' + (tone || 'dim');
    ui.feedback.hidden = !text;
    if (text) {
      feedbackTimer = setTimeout(function () { if (ui) ui.feedback.hidden = true; }, 3500);
    }
  }

  async function fire(action, label, btn) {
    if (!lastConnected) return showFeedback('Not connected to Star Citizen.', 'bad');
    if (busyAction) return;
    busyAction = true;
    if (btn) btn.classList.add('fl-sending');
    showFeedback('Sending ' + label + '…', 'dim');
    try {
      const r = await window.sct.gameTrigger(action, 0);
      if (r && r.ok) showFeedback('✓ ' + label, 'ok');
      else if (r && r.status === 'rate_limited') showFeedback('Wait a moment before pressing again.', 'warn');
      else if (r && r.status === 'filtered') showFeedback(label + ' blocked by game (menu/cutscene).', 'warn');
      else if (r && (r.code === 'PERMISSION_DENIED' || r.code === 'UNIMPLEMENTED')) showFeedback('Enable “Game Telemetry Actions” in Controls tab.', 'bad');
      else showFeedback((r && (r.message || r.status)) || 'Action failed.', 'bad');
    } catch {
      showFeedback('Action failed.', 'bad');
    } finally {
      busyAction = false;
      if (btn) btn.classList.remove('fl-sending');
    }
  }

  function makeToggleBtn(def) {
    var b = el('button', 'fl-tgl tone-dim');
    b.type = 'button';
    b.title = def.label + ' (' + def.action + ')';
    var top = el('span', 'fl-tgl-top');
    top.appendChild(el('span', 'fl-led'));
    var st = el('span', 'fl-tgl-st', '–');
    top.appendChild(st);
    var nm = el('span', 'fl-tgl-nm', def.label);
    b.appendChild(top); b.appendChild(nm);
    b.addEventListener('click', function () { fire(def.action, def.label, b); });
    return { btn: b, st: st, def: def };
  }

  function makeActionBtn(label, action, extraCls) {
    var b = el('button', 'btn fl-act ' + (extraCls || ''), label);
    b.type = 'button';
    b.title = action;
    b.addEventListener('click', function () { fire(action, label, b); });
    return b;
  }

  function makeBar(label, tone) {
    var root = el('div', 'tg-bar tone-' + (tone || 'gold'));
    var head = el('div', 'tg-bar-head');
    head.appendChild(el('span', 'tg-bar-label', label));
    var val = el('span', 'tg-bar-val', '–');
    head.appendChild(val);
    var track = el('div', 'tg-bar-track');
    var fill = el('div', 'tg-bar-fill');
    track.appendChild(fill);
    root.appendChild(head); root.appendChild(track);
    return {
      root: root,
      update: function (text, pct, nextTone) {
        if (nextTone) root.className = 'tg-bar tone-' + nextTone;
        val.textContent = text;
        fill.style.width = Math.max(0, Math.min(100, pct || 0)).toFixed(1) + '%';
      }
    };
  }

  function makeInst(label, unit) {
    var root = el('div', 'fl-inst');
    root.appendChild(el('div', 'fl-inst-l', label));
    var row = el('div', 'fl-inst-v');
    var num = el('span', 'fl-inst-num', '–');
    row.appendChild(num);
    if (unit) row.appendChild(el('span', 'fl-inst-u', unit));
    root.appendChild(row);
    return { root: root, num: num };
  }

  function build(host) {
    var wrap = el('div', 'fl-wrap');

    // Empty / non-pilot notice
    var note = el('div', 'notice fl-note', '');
    note.hidden = true;
    wrap.appendChild(note);

    // Header bar
    var head = el('section', 'card fl-head');
    var hLeft = el('div', 'fl-ship-id');
    var maker = el('div', 'tg-eyebrow', 'Flight Deck');
    var shipName = el('div', 'fl-ship-name', 'No vehicle controlled');
    var shipMeta = el('div', 'fl-ship-meta');
    var modeBadge = el('span', 'tg-badge tone-dim', 'Mode: –');
    var seatBadge = el('span', 'tg-badge tone-dim', '');
    seatBadge.hidden = true;
    var landBadge = el('span', 'tg-badge tone-dim', '');
    landBadge.hidden = true;
    shipMeta.appendChild(modeBadge); shipMeta.appendChild(seatBadge); shipMeta.appendChild(landBadge);
    hLeft.appendChild(maker); hLeft.appendChild(shipName); hLeft.appendChild(shipMeta);

    var hRight = el('div', 'fl-head-actions');
    var quick = el('div', 'fl-quick');
    quick.appendChild(makeActionBtn('SCM', 'v_master_mode_set_scm'));
    quick.appendChild(makeActionBtn('Stealth', 'v_master_mode_set_stealth'));
    quick.appendChild(makeActionBtn('Ping', 'v_invoke_ping', 'fl-act-gold'));
    quick.appendChild(makeActionBtn('Reset G-Max', 'v_ifcs_reset_gmeter_max'));
    var autoLbl = el('label', 'check small fl-auto');
    var autoChk = el('input');
    autoChk.type = 'checkbox';
    autoChk.checked = autoSwitch;
    autoChk.addEventListener('change', function () {
      autoSwitch = autoChk.checked;
      try { localStorage.setItem(AUTO_KEY, autoSwitch ? '1' : '0'); } catch { /* ignore */ }
    });
    autoLbl.appendChild(autoChk);
    autoLbl.appendChild(document.createTextNode('Auto-open in pilot seat'));
    var feedback = el('span', 'fl-feedback tone-dim');
    feedback.hidden = true;
    hRight.appendChild(quick); hRight.appendChild(autoLbl); hRight.appendChild(feedback);
    head.appendChild(hLeft); head.appendChild(hRight);
    wrap.appendChild(head);

    // Annunciators strip
    var annCard = el('div', 'fl-anns');
    var anns = {};
    ANN_KEYS.forEach(function (k) {
      var a = el('div', 'fl-ann tone-dim');
      a.appendChild(el('i', 'fl-ann-led'));
      a.appendChild(el('b', '', k));
      anns[k] = a;
      annCard.appendChild(a);
    });
    wrap.appendChild(annCard);

    // Instruments + Quantum/Shields Row
    var topGrid = el('div', 'fl-top-grid');

    // Instruments Card
    var instCard = el('section', 'card fl-card');
    instCard.appendChild(el('h3', 'fl-sec', 'Flight instruments'));
    var heroRow = el('div', 'fl-hero-row');
    var spdBox = el('div', 'fl-hero');
    spdBox.appendChild(el('div', 'fl-inst-l', 'Speed'));
    var spdVal = el('div', 'fl-hero-v', '–');
    spdVal.appendChild(el('small', '', 'm/s'));
    var spdNum = spdVal.firstChild;
    spdBox.appendChild(spdVal);

    var hdgBox = el('div', 'fl-hero');
    hdgBox.appendChild(el('div', 'fl-inst-l', 'Heading'));
    var hdgNum = el('div', 'fl-hero-v', '–');
    var compass = el('div', 'fl-compass');
    var compassMarker = el('span', 'fl-compass-pin');
    compass.appendChild(compassMarker);
    hdgBox.appendChild(hdgNum); hdgBox.appendChild(compass);

    var gBox = el('div', 'fl-hero');
    gBox.appendChild(el('div', 'fl-inst-l', 'G-Force'));
    var gNum = el('div', 'fl-hero-v', '–');
    var gMaxEl = el('div', 'fl-sub-num', 'Peak: –');
    gBox.appendChild(gNum); gBox.appendChild(gMaxEl);
    heroRow.appendChild(spdBox); heroRow.appendChild(hdgBox); heroRow.appendChild(gBox);

    var instRow = el('div', 'fl-inst-row');
    var iAlt = makeInst('Altitude', '');
    var iRAlt = makeInst('Radar alt', '');
    var iVsi = makeInst('Vertical', 'm/s');
    var iAir = makeInst('Air density', 'kg/m³');
    instRow.appendChild(iAlt.root); instRow.appendChild(iRAlt.root); instRow.appendChild(iVsi.root); instRow.appendChild(iAir.root);

    var fuelRow = el('div', 'fl-fuel-row');
    var bH2 = makeBar('Hydrogen fuel', 'gold');
    var bQT = makeBar('Quantum fuel', 'cool');
    var bBoost = makeBar('Boost reserves', 'ok');
    fuelRow.appendChild(bH2.root); fuelRow.appendChild(bQT.root); fuelRow.appendChild(bBoost.root);

    instCard.appendChild(heroRow); instCard.appendChild(instRow); instCard.appendChild(fuelRow);

    // Quantum & Shields Card
    var qsCard = el('section', 'card fl-card');
    qsCard.appendChild(el('h3', 'fl-sec', 'Quantum & shields'));
    var qtBox = el('div', 'fl-qt');
    var qtHead = el('div', 'fl-qt-head');
    var qtState = el('span', 'tg-badge tone-dim', 'QT: –');
    var qtDest = el('span', 'fl-qt-dest', 'No destination');
    qtHead.appendChild(qtState); qtHead.appendChild(qtDest);
    var qtMeta = el('div', 'fl-qt-meta');
    var qtEta = el('span', '', 'ETA: –');
    var qtDist = el('span', '', 'Dist: –');
    qtMeta.appendChild(qtEta); qtMeta.appendChild(qtDist);
    var qtBars = el('div', 'fl-qt-bars');
    var bSpool = makeBar('Spool', 'gold');
    var bCalib = makeBar('Calibration', 'cool');
    qtBars.appendChild(bSpool.root); qtBars.appendChild(bCalib.root);
    qtBox.appendChild(qtHead); qtBox.appendChild(qtMeta); qtBox.appendChild(qtBars);

    var hullBar = makeBar('Hull integrity', 'ok');
    var shldBar = makeBar('Shields overall', 'cool');
    var facesWrap = el('div', 'fl-faces');
    var faceNames = ['Front', 'Back', 'Left', 'Right'];
    var faces = faceNames.map(function (nm) {
      var d = el('div', 'fl-face tone-dim');
      d.appendChild(el('span', 'fl-face-l', nm));
      var v = el('span', 'fl-face-v', '–');
      d.appendChild(v);
      facesWrap.appendChild(d);
      return { root: d, val: v };
    });
    qsCard.appendChild(qtBox); qsCard.appendChild(hullBar.root); qsCard.appendChild(shldBar.root); qsCard.appendChild(facesWrap);

    topGrid.appendChild(instCard); topGrid.appendChild(qsCard);
    wrap.appendChild(topGrid);

    // Controls Grid: Systems & Power + IFCS
    var ctrlGrid = el('div', 'fl-ctrl-grid');

    var sysCard = el('section', 'card fl-card');
    var sysHead = el('div', 'tg-head');
    sysHead.appendChild(el('h3', 'fl-sec', 'Systems & power'));
    var xformBtns = el('div', 'fl-xform');
    xformBtns.appendChild(makeActionBtn('Deploy', 'v_transform_deploy', 'small-btn'));
    xformBtns.appendChild(makeActionBtn('Retract', 'v_transform_retract', 'small-btn'));
    sysHead.appendChild(xformBtns);
    var sysGrid = el('div', 'fl-tgl-grid');
    var sysToggles = SYSTEMS.map(function (d) { var t = makeToggleBtn(d); sysGrid.appendChild(t.btn); return t; });
    sysCard.appendChild(sysHead); sysCard.appendChild(sysGrid);

    var ifcsCard = el('section', 'card fl-card');
    ifcsCard.appendChild(el('h3', 'fl-sec', 'IFCS flight assist'));
    var ifcsGrid = el('div', 'fl-tgl-grid');
    var ifcsToggles = IFCS.map(function (d) { var t = makeToggleBtn(d); ifcsGrid.appendChild(t.btn); return t; });
    ifcsCard.appendChild(ifcsGrid);

    ctrlGrid.appendChild(sysCard); ctrlGrid.appendChild(ifcsCard);
    wrap.appendChild(ctrlGrid);

    // Weapons Controls Card
    var wpnCard = el('section', 'card fl-card');
    var wpnHead = el('div', 'tg-head');
    wpnHead.appendChild(el('h3', 'fl-sec', 'Weapons & countermeasures'));
    var cmRow = el('div', 'fl-cm-row');
    var presetChip = el('span', 'tg-chip', '');
    presetChip.hidden = true;
    var decoyChip = el('span', 'tg-badge tone-gold', 'Decoy: –');
    var noiseChip = el('span', 'tg-badge tone-cool', 'Noise: –');
    cmRow.appendChild(presetChip); cmRow.appendChild(decoyChip); cmRow.appendChild(noiseChip);
    wpnHead.appendChild(cmRow);
    var wpnGrid = el('div', 'fl-tgl-grid fl-tgl-wpn');
    var wpnToggles = WPN_TOGGLES.map(function (d) { var t = makeToggleBtn(d); wpnGrid.appendChild(t.btn); return t; });
    var wpnList = el('div', 'fl-wpn-list');
    wpnCard.appendChild(wpnHead); wpnCard.appendChild(wpnGrid); wpnCard.appendChild(wpnList);
    wrap.appendChild(wpnCard);

    host.textContent = '';
    host.appendChild(wrap);

    return {
      root: wrap, note: note, maker: maker, shipName: shipName,
      modeBadge: modeBadge, seatBadge: seatBadge, landBadge: landBadge, feedback: feedback,
      anns: anns, spdNum: spdNum, hdgNum: hdgNum, compassMarker: compassMarker, gNum: gNum, gMaxEl: gMaxEl,
      iAlt: iAlt, iRAlt: iRAlt, iVsi: iVsi, iAir: iAir,
      bH2: bH2, bQT: bQT, bBoost: bBoost,
      qtState: qtState, qtDest: qtDest, qtEta: qtEta, qtDist: qtDist, bSpool: bSpool, bCalib: bCalib,
      hullBar: hullBar, shldBar: shldBar, faces: faces,
      sysToggles: sysToggles, ifcsToggles: ifcsToggles, wpnToggles: wpnToggles,
      presetChip: presetChip, decoyChip: decoyChip, noiseChip: noiseChip, wpnList: wpnList
    };
  }

  function render(host, flight, connected) {
    lastConnected = !!connected;
    if (!host) return;
    if (!ui || ui.root.parentNode !== host) ui = build(host);

    var tabDot = document.getElementById('flightDot');
    var isPilot = !!(connected && flight && flight.isPilot);
    if (tabDot) tabDot.hidden = !isPilot;

    // Optional auto-switch ONLY on rising edge of entering a pilot seat
    if (autoSwitch && isPilot && !lastIsPilot) {
      var btn = document.querySelector('.tab[data-tab=flight]');
      if (btn && !btn.classList.contains('active')) btn.click();
    }
    lastIsPilot = isPilot;

    var s = flight && flight.ship;
    if (!connected) {
      ui.note.hidden = false;
      ui.note.textContent = 'Waiting for Star Citizen. Connect to enable live flight instruments and cockpit toggle buttons (one click sends one action).';
    } else if (!s) {
      ui.note.hidden = false;
      ui.note.textContent = 'You are not controlling a vehicle right now. Sit in a pilot seat to light up live instruments and controls.';
    } else if (!isPilot) {
      ui.note.hidden = false;
      ui.note.textContent = 'You are seated as ' + prettyEnum(flight.crewRole || 'crew') + ' (not pilot). Some ship controls may be unavailable.';
    } else {
      ui.note.hidden = true;
    }

    // Header
    ui.maker.textContent = (s && s.manufacturer) || 'Flight Deck';
    ui.shipName.textContent = (s && s.name) || 'No vehicle controlled';
    if (s && s.masterMode) {
      var mmTone = s.masterMode === 'SCM' ? 'warn' : s.masterMode === 'STEALTH' ? 'cool' : 'ok';
      ui.modeBadge.className = 'tg-badge tone-' + mmTone;
      ui.modeBadge.textContent = s.masterMode + (s.masterSpooled === false ? ' · Spooling' : '');
    } else {
      ui.modeBadge.className = 'tg-badge tone-dim';
      ui.modeBadge.textContent = 'Mode: –';
    }
    if (flight && flight.seatName) {
      ui.seatBadge.hidden = false;
      ui.seatBadge.className = 'tg-badge tone-' + (isPilot ? 'gold' : 'dim');
      ui.seatBadge.textContent = prettyEnum(flight.seatName);
    } else ui.seatBadge.hidden = true;

    var fl = (s && s.flight) || {};
    if (typeof fl.isLanded === 'boolean') {
      ui.landBadge.hidden = false;
      ui.landBadge.className = 'tg-badge tone-' + (fl.isLanded ? 'ok' : 'cool');
      ui.landBadge.textContent = fl.isLanded ? 'Landed' : 'Airborne';
    } else ui.landBadge.hidden = true;

    // Annunciators
    var warn = (s && s.warnings) || {};
    ANN_KEYS.forEach(function (k) {
      var st = warn[k], a = ui.anns[k];
      var cls = 'fl-ann tone-dim';
      if (st) {
        if (/^MAJOR/.test(st)) cls = 'fl-ann tone-bad';
        else if (/^MINOR/.test(st)) cls = 'fl-ann tone-warn';
        else if (st === 'NOMINAL') cls = 'fl-ann tone-ok';
        if (/FLASHING/.test(st)) cls += ' fl-blink';
      }
      a.className = cls;
      a.title = k + ': ' + prettyEnum(st || 'UNSPECIFIED');
    });

    // Instruments
    ui.spdNum.textContent = ok(fl.speed) ? fmt(fl.speed, 0) : '–';
    if (ok(fl.heading)) {
      var h = ((fl.heading % 360) + 360) % 360;
      ui.hdgNum.textContent = fmt(h, 0) + '°';
      ui.compassMarker.style.left = ((h / 360) * 100).toFixed(1) + '%';
      ui.compassMarker.hidden = false;
    } else {
      ui.hdgNum.textContent = '–';
      ui.compassMarker.hidden = true;
    }
    ui.gNum.textContent = ok(fl.gCurrent) ? fmt(fl.gCurrent, 1) + ' G' : '–';
    ui.gMaxEl.textContent = 'Peak: ' + (ok(fl.gMax) ? fmt(fl.gMax, 1) + ' G' : '–');

    ui.iAlt.num.textContent = fmtDist(fl.altitude);
    ui.iRAlt.num.textContent = fmtDist(fl.radarAltitude);
    ui.iVsi.num.textContent = ok(fl.vspeed) ? (fl.vspeed > 0 ? '+' : '') + fmt(fl.vspeed, 1) : '–';
    ui.iAir.num.textContent = ok(fl.airDensity) ? fmt(fl.airDensity, 2) : '–';

    ui.bH2.update(ok(fl.fuelH2) ? fmt(fl.fuelH2, 0) + '%' : '–', fl.fuelH2 || 0, ok(fl.fuelH2) && fl.fuelH2 < 20 ? 'bad' : 'gold');
    ui.bQT.update(ok(fl.fuelQT) ? fmt(fl.fuelQT, 0) + '%' : '–', fl.fuelQT || 0, ok(fl.fuelQT) && fl.fuelQT < 20 ? 'bad' : 'cool');
    if (fl.boost) {
      var bt = fl.boost.critical ? 'bad' : fl.boost.engaged ? 'warn' : 'ok';
      var bTxt = (ok(fl.boost.reserves) ? fmt(fl.boost.reserves, 0) + '%' : '–') + (fl.boost.engaged ? ' · Active' : fl.boost.critical ? ' · Critical' : '');
      ui.bBoost.update(bTxt, fl.boost.reserves || 0, bt);
    } else ui.bBoost.update('–', 0, 'dim');

    // Quantum & Shields
    var qt = s && s.quantum;
    if (qt) {
      var qTone = qt.state === 'TRAVELING' ? 'ok' : qt.state === 'ALIGNING' ? 'warn' : qt.state === 'COOLDOWN' ? 'warn' : qt.state === 'IDLE' ? 'cool' : 'dim';
      ui.qtState.className = 'tg-badge tone-' + qTone;
      ui.qtState.textContent = 'QT: ' + prettyEnum(qt.state || 'OFF');
      ui.qtDest.textContent = qt.destination || 'No destination';
      ui.qtEta.textContent = 'ETA: ' + fmtEta(qt.etaSeconds);
      ui.qtDist.textContent = 'Dist: ' + fmtDist(qt.remainingDistanceM);
      ui.bSpool.update(ok(qt.spool) ? fmt(qt.spool, 0) + '%' : '–', qt.spool || 0, 'gold');
      ui.bCalib.update(ok(qt.calibration) ? fmt(qt.calibration, 0) + '%' : '–', qt.calibration || 0, 'cool');
    } else {
      ui.qtState.className = 'tg-badge tone-dim'; ui.qtState.textContent = 'QT: –';
      ui.qtDest.textContent = 'No quantum drive';
      ui.qtEta.textContent = 'ETA: –'; ui.qtDist.textContent = 'Dist: –';
      ui.bSpool.update('–', 0, 'dim'); ui.bCalib.update('–', 0, 'dim');
    }

    var hull = s && s.hull;
    ui.hullBar.update(ok(hull) ? fmt(hull, 0) + '%' : '–', hull || 0, ok(hull) ? (hull < 30 ? 'bad' : hull < 60 ? 'warn' : 'ok') : 'dim');
    var shld = s && s.shields;
    ui.shldBar.update(ok(shld) ? fmt(shld, 0) + '%' : '–', shld || 0, ok(shld) ? (shld < 25 ? 'bad' : shld < 55 ? 'warn' : 'cool') : 'dim');

    var sf = (s && s.shieldFaces) || [];
    ui.faces.forEach(function (f, i) {
      var val = sf[i];
      if (!ok(val)) { f.root.className = 'fl-face tone-dim'; f.val.textContent = '–'; return; }
      f.root.className = 'fl-face tone-' + (val < 25 ? 'bad' : val < 55 ? 'warn' : 'cool');
      f.val.textContent = fmt(val, 0) + '%';
    });

    // Systems toggles
    ui.sysToggles.forEach(function (t) {
      var r = s ? t.def.read(s) : ['dim', '–'];
      t.btn.className = 'fl-tgl tone-' + r[0];
      t.st.textContent = r[1];
      t.btn.disabled = !connected;
    });

    // IFCS toggles
    var ast = (fl && fl.assist) || {};
    ui.ifcsToggles.forEach(function (t) {
      var r = s ? stateFromAvail(ast[t.def.key]) : ['dim', '–'];
      t.btn.className = 'fl-tgl tone-' + r[0];
      t.st.textContent = r[1];
      t.btn.disabled = !connected;
    });

    // Weapons
    var wp = flight && flight.weapons;
    var wset = (wp && wp.settings) || {};
    ui.wpnToggles.forEach(function (t) {
      var r = wp ? stateFromBool(wset[t.def.key], 'On', 'Off') : ['dim', '–'];
      t.btn.className = 'fl-tgl tone-' + r[0];
      t.st.textContent = r[1];
      t.btn.disabled = !connected;
    });
    if (wp && wp.presetName) {
      ui.presetChip.hidden = false;
      ui.presetChip.textContent = 'Preset: ' + wp.presetName;
    } else ui.presetChip.hidden = true;
    var cm = (wp && wp.countermeasures) || {};
    ui.decoyChip.textContent = 'Decoy: ' + (ok(cm.decoy) ? fmt(cm.decoy, 0) : '–');
    ui.noiseChip.textContent = 'Noise: ' + (ok(cm.noise) ? fmt(cm.noise, 0) : '–');

    ui.wpnList.textContent = '';
    if (wp && wp.items && wp.items.length) {
      wp.items.forEach(function (it) {
        var tone = it.ready ? 'ok' : it.powered ? 'gold' : 'dim';
        var chip = el('span', 'tg-badge tone-' + tone);
        chip.textContent = (window.TelUI && window.TelUI.weaponName ? window.TelUI.weaponName(it.name) : it.name) + ' · ' + (it.ready ? 'Ready' : it.powered ? 'Pwr' : 'Off');
        ui.wpnList.appendChild(chip);
      });
    }
  }

  window.FlightUI = { render: render };
})();
