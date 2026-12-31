'use strict';
/**
 * Live Telemetry View (sc.game.telemetry.v1, Star Citizen 5.0.0).
 * Auto-swaps between Flight (4-column cockpit HUD) and On-Foot (tactical bio/env HUD).
 * Fits within the viewport without scrolling on desktop sizes.
 * Pure DOM/SVG/Canvas + CSSOM (strict CSP compliant).
 */
(function () {
  var SVGNS = 'http://www.w3.org/2000/svg';
  var el = function (tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  };
  var svg = function (tag, attrs, cls) {
    var e = document.createElementNS(SVGNS, tag);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (cls) e.setAttribute('class', cls);
    return e;
  };
  var ok = function (v) { return typeof v === 'number' && isFinite(v); };
  var fmt = function (v, d) {
    return ok(v) ? v.toLocaleString(undefined, { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }) : '–';
  };
  var fmtDist = function (m) {
    if (window.sctDisplay && window.sctDisplay.fmtDist) return window.sctDisplay.fmtDist(m);
    if (!ok(m)) return '–';
    if (m >= 1e9) return fmt(m / 1e9, 2) + ' Mkm';
    if (m >= 1000) return fmt(m / 1000, m >= 100000 ? 0 : 1) + ' km';
    return fmt(m, 0) + ' m';
  };
  var fmtEta = function (sec) {
    if (window.sctDisplay && window.sctDisplay.fmtEta) return window.sctDisplay.fmtEta(sec);
    if (!ok(sec) || sec < 0) return '–';
    var s = Math.ceil(sec), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return (h > 0 ? h + ':' + String(m).padStart(2, '0') : String(m)) + ':' + String(r).padStart(2, '0');
  };
  var prettyEnum = function (s) {
    if (!s) return '–';
    return String(s).toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); });
  };

  var MODE_KEY = 'sct.live.mode';
  var modePref = 'auto';
  try {
    var savedMode = localStorage.getItem(MODE_KEY);
    if (savedMode === 'flight' || savedMode === 'foot' || savedMode === 'auto') modePref = savedMode;
  } catch { /* ignore */ }

  var gHistory = [];
  var MAX_GHIST = 48;
  var lastPayload = null;
  var busyAction = false;
  var shipVoiceBusy = false;

  // Persistent scrolling ECG state so the trace never resets on 250ms updates
  var ecgCanvas = el('canvas', 'cp-ecg-canvas');
  ecgCanvas.width = 260;
  ecgCanvas.height = 40;
  var ecgState = { bpm: 0, color: '#00e5a8', phase: 0, buf: new Array(130).fill(0), timer: null, lastTs: 0 };

  function ecgSample(p) {
    // Realistic P-QRS-T cardiac waveform over phase [0, 1)
    if (p > 0.10 && p < 0.18) return 0.16 * Math.sin(((p - 0.10) / 0.08) * Math.PI);
    if (p >= 0.22 && p < 0.24) return -0.18 * ((p - 0.22) / 0.02);
    if (p >= 0.24 && p < 0.27) return -0.18 + 1.18 * ((p - 0.24) / 0.03);
    if (p >= 0.27 && p < 0.30) return 1.0 - 1.30 * ((p - 0.27) / 0.03);
    if (p >= 0.30 && p < 0.33) return -0.30 * (1 - (p - 0.30) / 0.03);
    if (p >= 0.42 && p < 0.56) return 0.24 * Math.sin(((p - 0.42) / 0.14) * Math.PI);
    return 0;
  }

  function stepEcg(ts) {
    if (!ecgCanvas.isConnected || document.hidden || ecgCanvas.offsetParent === null) {
      ecgState.timer = null;
      ecgState.lastTs = 0;
      return;
    }
    if (!ecgState.lastTs) ecgState.lastTs = ts;
    var dt = Math.min(0.1, (ts - ecgState.lastTs) / 1000);
    ecgState.lastTs = ts;
    var bpm = ecgState.bpm;
    if (ok(bpm) && bpm > 0) {
      ecgState.phase = (ecgState.phase + dt * (bpm / 60)) % 1;
      ecgState.buf.push(ecgSample(ecgState.phase));
    } else {
      ecgState.buf.push(0);
    }
    if (ecgState.buf.length > 130) ecgState.buf.shift();

    var ctx = ecgCanvas.getContext('2d');
    if (ctx) {
      var w = ecgCanvas.width, h = ecgCanvas.height, mid = h * 0.58;
      ctx.clearRect(0, 0, w, h);
      // subtle medical grid
      ctx.strokeStyle = 'rgba(28, 42, 58, 0.55)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, mid); ctx.lineTo(w, mid);
      ctx.stroke();

      ctx.strokeStyle = ecgState.color;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (var i = 0; i < ecgState.buf.length; i++) {
        var x = (i / (ecgState.buf.length - 1)) * w;
        var y = mid - ecgState.buf[i] * (h * 0.42);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ecgState.timer = requestAnimationFrame(stepEcg);
  }
  function ensureEcgLoop() {
    if (!ecgState.timer) ecgState.timer = requestAnimationFrame(stepEcg);
  }

  function trigger(action, btnEl) {
    if (!action || !window.sct || !window.sct.gameTrigger) return;
    if (btnEl) {
      btnEl.classList.add('pressed');
      setTimeout(function () { btnEl.classList.remove('pressed'); }, 150);
    }
    window.sct.gameTrigger(action, 0).catch(function () {});
  }
  function bindAction(btnEl, action) {
    if (!action) return;
    btnEl.classList.add('clickable');
    btnEl.addEventListener('mousedown', function (e) { if (e.button === 0) trigger(action, btnEl); });
    btnEl.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); trigger(action, btnEl); } });
  }

  function makeCard(title, id) {
    var card = el('section', 'cp-card');
    var head = el('div', 'cp-head');
    head.appendChild(el('span', 'cp-title', title));
    var caret = el('span', 'cp-caret', '▾');
    head.appendChild(caret);
    var body = el('div', 'cp-body');
    var colKey = 'sct.cp.col.' + id;
    try { if (localStorage.getItem(colKey) === '1') { card.classList.add('collapsed'); caret.textContent = '▸'; } } catch {}
    head.addEventListener('click', function () {
      var c = card.classList.toggle('collapsed');
      caret.textContent = c ? '▸' : '▾';
      try { localStorage.setItem(colKey, c ? '1' : '0'); } catch {}
    });
    card.appendChild(head);
    card.appendChild(body);
    return { card: card, body: body };
  }

  function makeSegBar(label, pctVal, tone, rightText) {
    var row = el('div', 'cp-seg-row');
    var top = el('div', 'cp-seg-top');
    top.appendChild(el('span', 'cp-seg-lbl', label));
    var val = el('span', 'cp-seg-val' + (tone === 'red' ? ' bad' : ''), rightText || (ok(pctVal) ? fmt(pctVal, 0) + '%' : '–'));
    top.appendChild(val);
    var segs = el('div', 'cp-segs');
    var filled = ok(pctVal) ? Math.round(Math.max(0, Math.min(100, pctVal)) / 5) : 0;
    for (var i = 0; i < 20; i++) {
      var s = el('div', 'cp-seg' + (i < filled ? ' ' + (tone || 'on') : ''));
      segs.appendChild(s);
    }
    row.appendChild(top);
    row.appendChild(segs);
    return row;
  }

  function polar(deg) { var r = deg * Math.PI / 180; return [50 + 34 * Math.cos(r), 50 + 34 * Math.sin(r)]; }
  function arc(from, to) {
    var a = polar(from), b = polar(to);
    return 'M' + a[0].toFixed(2) + ' ' + a[1].toFixed(2) + ' A34 34 0 ' + (to - from > 180 ? 1 : 0) + ' 1 ' + b[0].toFixed(2) + ' ' + b[1].toFixed(2);
  }
  var ARC_LEN = 2 * Math.PI * 34 * (270 / 360);

  function addDialIcon(s, iconType, color) {
    if (iconType === 'health') {
      s.appendChild(svg('path', { d: 'M46 39h8v7h7v8h-7v7h-8v-7h-7v-8h7z', fill: '#ffffff' }));
    } else if (iconType === 'oxygen') {
      var t = svg('text', { x: 47, y: 55, 'text-anchor': 'middle', fill: '#ffffff', 'font-size': '18', 'font-weight': '700' });
      t.textContent = 'O';
      var t2 = svg('text', { x: 58, y: 60, 'text-anchor': 'middle', fill: '#ffffff', 'font-size': '11', 'font-weight': '700' });
      t2.textContent = '2';
      s.appendChild(t); s.appendChild(t2);
    } else if (iconType === 'thirst') {
      s.appendChild(svg('path', { d: 'M50 35 C50 35 60 47 60 54 A10 10 0 0 1 40 54 C40 47 50 35 50 35 Z', fill: '#ffffff' }));
    } else if (iconType === 'hunger') {
      s.appendChild(svg('path', { d: 'M42 36v10c0 2.5 1.8 4 3.5 4v12h3V50c1.7 0 3.5-1.5 3.5-4V36h-2v8h-1.5v-8h-2v8H44v-8h-2zm14 0c-2 0-3.5 2-3.5 6v8h2.5v12h3V36h-2z', fill: '#ffffff' }));
    } else if (iconType === 'intox') {
      s.appendChild(svg('rect', { x: 41, y: 45, width: 18, height: 10, rx: 5, fill: '#ffffff', transform: 'rotate(-35 50 50)' }));
    } else if (iconType === 'radiation') {
      s.appendChild(svg('circle', { cx: 50, cy: 50, r: 3.5, fill: '#ffffff' }));
      s.appendChild(svg('path', { d: 'M50 44 L43 35 A14 14 0 0 1 57 35 Z M44.5 52 L36 58 A14 14 0 0 1 40 45 Z M55.5 52 L60 45 A14 14 0 0 1 64 58 Z', fill: '#ffffff' }));
    } else if (iconType === 'pressure') {
      s.appendChild(svg('path', { d: 'M50 36v9m0 0l-3-3m3 3l3-3M50 64v-9m0 0l-3 3m3-3l3 3M36 50h9m0 0l-3-3m3 3l-3 3M64 50h-9m0 0l3-3m-3 3l3 3', stroke: '#ffffff', 'stroke-width': 2.2, 'stroke-linecap': 'round', fill: 'none' }));
    } else if (iconType === 'thermo') {
      s.appendChild(svg('rect', { x: 47, y: 36, width: 6, height: 19, rx: 3, fill: 'none', stroke: '#ffffff', 'stroke-width': 2 }));
      s.appendChild(svg('circle', { cx: 50, cy: 58, r: 5, fill: '#ffffff' }));
      s.appendChild(svg('rect', { x: 49, y: 45, width: 2, height: 11, fill: color || '#00e5a8' }));
    }
  }

  function makeIconDialTile(label, val, maxVal, unit, iconType, color, toneClass) {
    var tile = el('div', 'sc-tile ' + (toneClass || ''));
    var head = el('div', 'sc-tile-head');
    head.textContent = label;
    tile.appendChild(head);

    var s = svg('svg', { viewBox: '0 0 100 88', role: 'img', 'aria-label': label }, 'sc-dial-svg');
    s.appendChild(svg('path', { d: arc(135, 405), fill: 'none', stroke: '#1e2938', 'stroke-width': 8, 'stroke-linecap': 'round' }));
    var pctRatio = ok(val) ? Math.max(0, Math.min(1, val / (maxVal || 100))) : 0;
    if (pctRatio > 0.005) {
      s.appendChild(svg('path', {
        d: arc(135, 405), fill: 'none', stroke: color || '#00e5a8', 'stroke-width': 8, 'stroke-linecap': 'round',
        'stroke-dasharray': ARC_LEN.toFixed(2), 'stroke-dashoffset': (ARC_LEN * (1 - pctRatio)).toFixed(2),
      }));
    }
    addDialIcon(s, iconType, color);
    tile.appendChild(s);

    var valRow = el('div', 'sc-dial-val');
    valRow.appendChild(document.createTextNode(ok(val) ? fmt(val, iconType === 'radiation' ? 2 : 0) : '–'));
    if (unit) valRow.appendChild(el('span', 'sc-dial-unit', unit));
    tile.appendChild(valRow);
    return tile;
  }

  function makeGauge(label, val, unit, toneClass) {
    var icon = /health/i.test(label) ? 'health' : /oxygen/i.test(label) ? 'oxygen' : /thirst|hydrat/i.test(label) ? 'thirst' : 'hunger';
    var col = !ok(val) ? '#56657a' : val < 30 ? '#ff4d5e' : val < 55 ? '#e2a43b' : '#00e5a8';
    if (icon === 'oxygen' && ok(val) && val >= 55) col = '#38bdf8';
    if (icon === 'thirst' && ok(val) && val >= 55) col = '#38bdf8';
    if (icon === 'hunger' && ok(val) && val >= 55) col = '#e2a43b';
    if (icon === 'hunger' && ok(val) && val >= 30 && val < 55) col = '#f59e0b';

    var tone = toneClass || (ok(val) ? (val < 30 ? 'tone-bad' : val < 55 ? 'tone-warn' : '') : '');
    if (typeof window.sctVitalFillSvg === 'function') {
      var tile = el('div', 'sc-tile ' + tone);
      var head = el('div', 'sc-tile-head');
      head.textContent = label;
      tile.appendChild(head);
      tile.appendChild(window.sctVitalFillSvg(icon, val, 100, col));
      var valRow = el('div', 'sc-dial-val');
      valRow.appendChild(document.createTextNode(ok(val) ? fmt(val, 0) : '–'));
      valRow.appendChild(el('span', 'sc-dial-unit', unit || '%'));
      tile.appendChild(valRow);
      return tile;
    }
    return makeIconDialTile(label, val, 100, unit || '%', icon, col, tone);
  }

  function makeGravityTile(grav) {
    var tile = el('div', 'sc-tile tone-cool');
    var head = el('div', 'sc-tile-head'); head.textContent = 'GRAVITY'; tile.appendChild(head);
    var s = svg('svg', { viewBox: '0 0 64 56' }, 'sc-dial-svg');
    s.appendChild(svg('path', { d: 'M32 10v24m0 0l-9-9m9 9l9-9M16 42h32', fill: 'none', stroke: '#4da6ff', 'stroke-width': 3.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    tile.appendChild(s);
    var valRow = el('div', 'sc-dial-val');
    valRow.appendChild(document.createTextNode(ok(grav) ? fmt(grav, 2) : '–'));
    valRow.appendChild(el('span', 'sc-dial-unit', 'G'));
    tile.appendChild(valRow);
    return tile;
  }

  function makeBodyTempTile(tempC) {
    var col = !ok(tempC) ? '#4da6ff' : tempC > 38.5 ? '#ff4d5e' : tempC < 35 ? '#4da6ff' : '#38bdf8';
    var tile = el('div', 'sc-tile tone-cool');
    var head = el('div', 'sc-tile-head'); head.textContent = 'BODY TEMP'; tile.appendChild(head);
    var wrap = el('div', 'sc-thermo-wrap');
    var s = svg('svg', { viewBox: '0 0 56 64' }, 'sc-thermo-svg');
    // Small person icon next to thermometer
    s.appendChild(svg('circle', { cx: 14, cy: 26, r: 4, fill: '#94a3b8' }));
    s.appendChild(svg('path', { d: 'M8 38c0-4 3-6 6-6s6 2 6 6v2H8v-2z', fill: '#94a3b8' }));
    // Thermometer tube
    s.appendChild(svg('rect', { x: 31, y: 6, width: 10, height: 42, rx: 5, fill: '#121a24', stroke: '#3b495e', 'stroke-width': 1.5 }));
    s.appendChild(svg('circle', { cx: 36, cy: 51, r: 8, fill: col }));
    var ratio = ok(tempC) ? Math.max(0.15, Math.min(1, (tempC - 32) / 10)) : 0.45;
    var fillH = 34 * ratio;
    s.appendChild(svg('rect', { x: 34, y: 46 - fillH, width: 4, height: fillH + 4, rx: 2, fill: col }));
    wrap.appendChild(s);
    tile.appendChild(wrap);
    var valRow = el('div', 'sc-dial-val');
    valRow.appendChild(document.createTextNode(ok(tempC) ? fmt(tempC, 1) : '–'));
    valRow.appendChild(el('span', 'sc-dial-unit', '°C'));
    tile.appendChild(valRow);
    return tile;
  }

  function makeAtmoTile(breathable) {
    var okAir = breathable === true;
    var badAir = breathable === false;
    var col = badAir ? '#ff4d5e' : okAir ? '#00e5a8' : '#56657a';
    var tile = el('div', 'sc-tile ' + (badAir ? 'tone-bad' : ''));
    var head = el('div', 'sc-tile-head'); head.textContent = 'ATMOSPHERE'; tile.appendChild(head);
    var s = svg('svg', { viewBox: '0 0 64 52' }, 'sc-atmo-ico');
    // Lungs icon
    s.appendChild(svg('path', { d: 'M32 8v16M32 20l-6 5M32 20l6 5', stroke: col, 'stroke-width': 2.5, 'stroke-linecap': 'round' }));
    s.appendChild(svg('path', { d: 'M27 20c-8 0-15 8-15 18 0 5 3 8 7 8 4 0 8-3 8-8V20z M37 20c8 0 15 8 15 18 0 5-3 8-7 8-4 0-8-3-8-8V20z', fill: col, 'fill-opacity': '0.85' }));
    tile.appendChild(s);
    var lbl = el('div', 'sc-dial-val', breathable === undefined ? 'Unknown' : (okAir ? 'Breathable' : 'Hazardous'));
    lbl.style.color = col;
    tile.appendChild(lbl);
    return tile;
  }

  /** Advocacy CrimeStat shield badge matching Star Citizen's in-game HUD emblem. */
  function makeCrimeStatBadge(csVal) {
    var cs = ok(csVal) ? Math.max(0, Math.min(5, Math.round(csVal))) : null;
    var cls = cs === null ? 'cs-0' : cs === 0 ? 'cs-0' : cs <= 2 ? 'cs-low' : 'cs-high';
    var col = cs === null || cs === 0 ? '#00e5a8' : cs <= 2 ? '#e2a43b' : '#ff4d5e';
    var box = el('div', 'cp-crimestat ' + cls);
    var s = svg('svg', { viewBox: '0 0 64 64', role: 'img', 'aria-label': 'CrimeStat ' + (cs !== null ? cs : '0') });
    // Shield outer crest
    s.appendChild(svg('path', { d: 'M10 14 Q32 4 54 14 L50 38 Q32 58 32 58 Q32 58 14 38 Z', fill: 'none', stroke: col, 'stroke-width': 2.5 }));
    // Advocacy arc text
    var arcId = 'advArc';
    var defs = svg('defs', {});
    defs.appendChild(svg('path', { id: arcId, d: 'M13 18 Q32 8 51 18' }));
    s.appendChild(defs);
    var t = svg('text', { fill: col, 'font-size': '6.5', 'font-weight': '700', 'letter-spacing': '1.2' });
    var tp = svg('textPath', { href: '#' + arcId, startOffset: '50%', 'text-anchor': 'middle' });
    tp.textContent = 'ADVOCACY';
    t.appendChild(tp);
    s.appendChild(t);
    // Inner circle & number
    s.appendChild(svg('circle', { cx: 32, cy: 35, r: 14, fill: col, 'fill-opacity': '0.22', stroke: col, 'stroke-width': 2 }));
    var num = svg('text', { x: 32, y: 41, 'text-anchor': 'middle', fill: '#ffffff', 'font-size': '17', 'font-weight': '800', 'font-family': 'monospace' });
    num.textContent = cs !== null ? String(cs) : '0';
    s.appendChild(num);
    box.appendChild(s);
    box.appendChild(el('div', 'cp-crimestat-lbl', 'CRIMESTAT'));
    return box;
  }

  /** Visual Seated / On-Foot / EVA locomotion indicator. */
  function makeLocoDisplay(loco, crewRole, operatorMode) {
    var k = String(loco || '').toUpperCase();
    var isSeated = k === 'SEATED';
    var card = el('div', 'cp-loco-card');
    var ico = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, 'cp-loco-ico' + (isSeated ? '' : ' foot'));
    if (isSeated) {
      // Seated pilot silhouette in cockpit seat
      ico.appendChild(svg('circle', { cx: 10, cy: 5.5, r: 2.3, fill: 'currentColor' }));
      ico.appendChild(svg('path', { d: 'M7 9.5h5.5l2 4.5H18v2h-4.5l-1.5-3.2V17H7V9.5zm-2 2v7h8v2H3v-9h2z', fill: 'currentColor' }));
    } else {
      // Standing / on-foot silhouette
      ico.appendChild(svg('circle', { cx: 12, cy: 4.5, r: 2.3, fill: 'currentColor' }));
      ico.appendChild(svg('path', { d: 'M9 8.5h6l1.5 5-1.8.6-1-3.1V21h-2.1v-5h-1.2v5H8.3V11l-1 3.1-1.8-.6L9 8.5z', fill: 'currentColor' }));
    }
    card.appendChild(ico);
    var meta = el('div', 'cp-loco-meta');
    meta.appendChild(el('div', 'cp-loco-state', isSeated ? 'SEATED' : (k === 'EVA' ? 'EVA' : 'ON FOOT')));
    meta.appendChild(el('div', 'cp-loco-sub', [crewRole, operatorMode ? prettyEnum(operatorMode) : ''].filter(Boolean).join(' · ') || (isSeated ? 'In Seat' : 'Infantry')));
    card.appendChild(meta);
    return card;
  }

  /** Structured Location Grid: System, Planet/Star, Location, Armistice. */
  function makeLocationBlock(pl) {
    var grid = el('div', 'cp-loc-grid');
    var sys = pl.system || '–';
    var planet = pl.planet || '–';
    var loc = pl.sublocation || (!pl.system && pl.location ? pl.location : '–');
    var arm = typeof pl.armistice === 'boolean' ? (pl.armistice ? 'Armistice' : 'Open / Hostile') : '–';
    [
      ['SYSTEM', sys, ''],
      ['PLANET / STAR', planet, ''],
      ['LOCATION', loc, ''],
      ['ARMISTICE', arm, typeof pl.armistice === 'boolean' ? (pl.armistice ? 'ok' : 'orange') : ''],
    ].forEach(function (item) {
      var cell = el('div', 'cp-loc-cell');
      cell.appendChild(el('div', 'cp-stat-k', item[0]));
      var v = el('div', 'cp-loc-val' + (item[2] === 'ok' ? ' ok' : item[2] === 'orange' ? ' orange' : ''));
      if (item[2] === 'ok' || item[2] === 'orange') v.appendChild(el('span', 'cp-arm-dot ' + item[2]));
      v.appendChild(document.createTextNode(item[1]));
      v.title = item[1];
      cell.appendChild(v);
      grid.appendChild(cell);
    });
    return grid;
  }

  /** Medical Bio-Vitals card body with live ECG heart rate monitor & medical stats. */
  function buildMedicalBody(body, vit) {
    var vitGrid = el('div', 'tg-dials');
    vitGrid.appendChild(makeGauge('HEALTH', vit.health, '%'));
    vitGrid.appendChild(makeGauge('OXYGEN', vit.oxygen, '%'));
    vitGrid.appendChild(makeGauge('HUNGER', vit.hunger, '%'));
    vitGrid.appendChild(makeGauge('THIRST', vit.thirst, '%'));
    body.appendChild(vitGrid);

    var bpm = vit.heart_rate;
    var hzLabel = !ok(bpm) ? 'NO SIGNAL' : bpm < 50 ? 'BRADY' : bpm <= 100 ? 'SINUS NORMAL' : bpm <= 140 ? 'TACHY' : 'CRITICAL';
    var hzTone = !ok(bpm) ? '' : bpm <= 100 ? '' : bpm <= 140 ? 'warn' : 'bad';
    ecgState.bpm = ok(bpm) && bpm > 0 ? bpm : 0;
    ecgState.color = hzTone === 'bad' ? '#ff4d5e' : hzTone === 'warn' ? '#e2a43b' : '#00e5a8';
    ensureEcgLoop();

    var ecgBox = el('div', 'cp-ecg-box');
    var eHead = el('div', 'cp-ecg-head');
    eHead.appendChild(el('span', 'cp-stat-k', 'ECG · ' + hzLabel));
    eHead.appendChild(el('span', 'cp-ecg-bpm ' + hzTone, ok(bpm) ? fmt(bpm, 0) + ' BPM' : '– BPM'));
    ecgBox.appendChild(eHead);
    ecgBox.appendChild(ecgCanvas);
    body.appendChild(ecgBox);

    var medRow = el('div', 'cp-med-grid');
    [
      ['BODY TEMP', ok(vit.body_temp) ? fmt(vit.body_temp, 1) + ' °C' : '–'],
      ['INTOX', ok(vit.intox) ? (vit.intox <= 0 ? '0.0' : fmt(vit.intox, 1)) : '–'],
      ['RADIATION', ok(vit.radiation) ? fmt(vit.radiation, 2) : '0.00'],
    ].forEach(function (m) {
      var p = el('div', 'cp-med-pill');
      p.appendChild(el('div', 'cp-stat-k', m[0]));
      p.appendChild(el('div', 'cp-stat-v', m[1]));
      medRow.appendChild(p);
    });
    body.appendChild(medRow);
  }

  function makeGMeter(gCur, gMax) {
    var box = el('div', 'cp-gmeter');
    var s = svg('svg', { viewBox: '0 0 200 105' });
    var top = svg('text', { x: 192, y: 12, 'text-anchor': 'end', fill: '#e2a43b', 'font-size': '10', 'font-family': 'monospace' });
    top.textContent = 'PEAK ' + (ok(gMax) ? fmt(gMax, 1) : '–');
    s.appendChild(top);
    var lbl = svg('text', { x: 8, y: 12, fill: '#8696a8', 'font-size': '10', 'font-family': 'monospace' });
    lbl.textContent = 'G-FORCE';
    s.appendChild(lbl);

    var r = 36, cx = 100, cy = 62;
    var gArc = function (deg1, deg2) {
      var a1 = deg1 * Math.PI / 180, a2 = deg2 * Math.PI / 180;
      return 'M' + (cx + r * Math.cos(a1)).toFixed(1) + ' ' + (cy + r * Math.sin(a1)).toFixed(1) +
        ' A' + r + ' ' + r + ' 0 ' + (deg2 - deg1 > 180 ? 1 : 0) + ' 1 ' +
        (cx + r * Math.cos(a2)).toFixed(1) + ' ' + (cy + r * Math.sin(a2)).toFixed(1);
    };
    s.appendChild(svg('path', { d: gArc(145, 395), fill: 'none', stroke: '#1d2838', 'stroke-width': 7, 'stroke-linecap': 'round' }));
    var norm = ok(gCur) ? Math.max(0, Math.min(1, (gCur + 3) / 12)) : 0;
    var endDeg = 145 + norm * 250;
    if (norm > 0.01) {
      var strokeCol = gCur > 7 ? '#ff4d5e' : gCur > 4.5 ? '#e2a43b' : '#00e5a8';
      s.appendChild(svg('path', { d: gArc(145, endDeg), fill: 'none', stroke: strokeCol, 'stroke-width': 7, 'stroke-linecap': 'round' }));
    }
    var valT = svg('text', { x: 100, y: 65, 'text-anchor': 'middle', fill: '#e2a43b', 'font-size': '18', 'font-weight': '700', 'font-family': 'monospace' });
    valT.textContent = ok(gCur) ? fmt(gCur, 1) : '0.0';
    var gT = svg('text', { x: 100, y: 79, 'text-anchor': 'middle', fill: '#8696a8', 'font-size': '9', 'font-family': 'monospace' });
    gT.textContent = 'G';
    s.appendChild(valT); s.appendChild(gT);
    box.appendChild(s);

    if (gHistory.length > 1) {
      var sp = svg('svg', { viewBox: '0 0 200 32' });
      var pts = gHistory.map(function (v, idx) {
        var x = (idx / (MAX_GHIST - 1)) * 200;
        var y = 29 - Math.max(0, Math.min(1, (v + 2) / 12)) * 26;
        return x.toFixed(1) + ',' + y.toFixed(1);
      }).join(' ');
      sp.appendChild(svg('polyline', { points: pts, fill: 'none', stroke: '#e2a43b', 'stroke-width': 1.5 }));
      box.appendChild(sp);
    }
    return box;
  }

  function renderFlightLayout(root, payload) {
    var fl = payload.flight || {}, st = payload.state || {}, pl = payload.player || {};
    var ship = fl.ship || {}, f = ship.flight || {}, boost = f.boost || {}, q = ship.quantum || {};
    var actor = st.actor || {}, vit = actor.vitals || {}, env = actor.env || {};
    var wpn = st.weapons || {}, ff = st.ff || {};

    var grid = el('div', 'cockpit-grid');
    var c1 = el('div', 'cockpit-col'), c2 = el('div', 'cockpit-col'), c3 = el('div', 'cockpit-col'), c4 = el('div', 'cockpit-col');
    grid.appendChild(c1); grid.appendChild(c2); grid.appendChild(c3); grid.appendChild(c4);

    // ---- COL 1: VEHICLE INFO, THRUSTER BOOST, VEHICLE FUEL, FLIGHT INSTRUMENTS ----
    var vCard = makeCard('VEHICLE INFO', 'vinfo');
    var scr = el('div', 'cp-ship-screen');
    scr.appendChild(el('div', 'cp-ship-title', ship.name || ship.class_name || 'NO VEHICLE'));
    scr.appendChild(el('div', 'cp-ship-sub', [ship.manufacturer, ship.type, ok(ship.hull) ? 'HULL ' + fmt(ship.hull, 0) + '%' : '', ok(ship.shields) ? 'SHLD ' + fmt(ship.shields, 0) + '%' : ''].filter(Boolean).join(' · ') || 'Waiting for vehicle telemetry'));
    var pills = el('div', 'cp-ship-pills');
    [
      ['GEAR', f.gear === 'DEPLOYED', 'v_toggle_landing_system'],
      ['VTOL', f.vtol === 'DEPLOYED', 'v_vtol_toggle'],
      ['XFRM', f.transformation === 'DEPLOYED', 'v_transform_toggle'],
      ['DOOR', ship.doorsOpen === 'OPENED', 'v_toggle_all_doors'],
      ['LOCK', ship.doorsLock === 'LOCKED', 'v_toggle_all_doorlocks'],
      ['LAMP', f.assist && f.assist.flight_light_amplification, 'v_light_amplification_toggle'],
      ['LGHT', ship.lights, 'v_lights'],
    ].forEach(function (m) {
      var b = el('button', 'cp-mini-pill' + (m[1] ? ' on' : ''), m[0]);
      b.type = 'button';
      bindAction(b, m[2]);
      pills.appendChild(b);
    });
    scr.appendChild(pills);
    vCard.body.appendChild(scr);
    var vRoster = payload && payload.orgRoster;
    var vShips = (vRoster && vRoster.ships) || [];
    var myShip = vShips.find(function (s) { return s.with_me; });
    if (myShip && Array.isArray(myShip.ids) && myShip.ids.length >= 2 && window.sct && window.sct.voiceAuto && window.VoiceTab) {
      var svBtn = el('button', 'btn small-btn ship-voice-btn', shipVoiceBusy ? 'Opening…' : ('Create ship voice (' + myShip.ids.length + ' crew)'));
      svBtn.type = 'button';
      svBtn.disabled = shipVoiceBusy;
      var openShipVoice = function () {
        if (shipVoiceBusy) return;
        shipVoiceBusy = true;
        svBtn.disabled = true;
        svBtn.textContent = 'Opening…';
        var sName = (myShip.ship && (myShip.ship.name || myShip.ship.class)) || ship.name || ship.class_name || 'Ship crew';
        window.sct.voiceAuto(myShip.key, sName).then(function (resp) {
          if (resp && resp.ok) return window.VoiceTab.openRoom(resp.room);
        }).catch(function () {}).finally(function () {
          shipVoiceBusy = false;
          if (lastPayload) render(document.getElementById('flight-root'), lastPayload);
        });
      };
      svBtn.addEventListener('mousedown', function (e) {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        openShipVoice();
      });
      svBtn.addEventListener('click', function (e) {
        if (e.detail === 0) openShipVoice();
      });
      vCard.body.appendChild(svBtn);
    }
    c1.appendChild(vCard.card);

    var bCard = makeCard('THRUSTER BOOST', 'boost');
    bCard.body.appendChild(makeSegBar('OUTPUT', boost.output, 'on', ok(boost.output) ? fmt(boost.output / 100, 2) : '0.00'));
    bCard.body.appendChild(makeSegBar('RESERVES', boost.reserves, boost.reserves < 25 ? 'red' : 'on', ok(boost.reserves) ? fmt(boost.reserves / 100, 2) : '0.00'));
    var bRow = el('div', 'cp-cm-grid');
    var bEng = el('div', 'cp-stat-box'); bEng.appendChild(el('div', 'cp-stat-k', 'BOOST')); bEng.appendChild(el('div', 'cp-stat-v', boost.engaged ? 'ENGAGED' : 'OFF'));
    var bCrit = el('div', 'cp-stat-box'); bCrit.appendChild(el('div', 'cp-stat-k', 'CRIT')); bCrit.appendChild(el('div', 'cp-stat-v', boost.critical ? 'YES' : 'NO'));
    bRow.appendChild(bEng); bRow.appendChild(bCrit);
    bCard.body.appendChild(bRow);
    c1.appendChild(bCard.card);

    var fCard = makeCard('VEHICLE FUEL', 'fuel');
    fCard.body.appendChild(makeSegBar('H2 FUEL', f.fuelH2, 'on'));
    fCard.body.appendChild(makeSegBar('Q FUEL', f.fuelQT, f.fuelQT < 15 ? 'red' : 'on'));
    c1.appendChild(fCard.card);

    var iCard = makeCard('FLIGHT INSTRUMENTS', 'inst');
    var iGrid = el('div', 'cp-cm-grid');
    [
      ['HDG', ok(f.heading) ? fmt(f.heading, 1) + '°' : '–'],
      ['SPEED', ok(f.speed) ? fmt(f.speed, 0) + ' m/s' : '–'],
      ['ALT', ok(f.altitude) ? fmt(f.altitude, 0) + ' m' : '–'],
      ['R-ALT', ok(f.radarAltitude) ? fmt(f.radarAltitude, 0) + ' m' : '–'],
      ['VSI', ok(f.vspeed) ? fmt(f.vspeed, 1) + ' m/s' : '–'],
      ['Q-DRIVE', q.state ? prettyEnum(q.state) : 'OFF'],
    ].forEach(function (item) {
      var box = el('div', 'cp-stat-box');
      box.appendChild(el('div', 'cp-stat-k', item[0]));
      box.appendChild(el('div', 'cp-stat-v', item[1]));
      iGrid.appendChild(box);
    });
    iCard.body.appendChild(iGrid);
    if (q.destination || ok(q.etaSeconds)) {
      var qInfo = el('div', 'cp-stat-box');
      qInfo.appendChild(el('div', 'cp-stat-k', 'QUANTUM TARGET'));
      qInfo.appendChild(el('div', 'cp-stat-v', (q.destination || 'Locked') + (ok(q.remainingDistanceM) ? ' · ' + fmtDist(q.remainingDistanceM) : '') + (ok(q.etaSeconds) ? ' · ' + fmtEta(q.etaSeconds) : '')));
      iCard.body.appendChild(qInfo);
    }
    c1.appendChild(iCard.card);

    // ---- COL 2: ANNUNCIATORS, G-METER, IFCS TOGGLES ----
    var aCard = makeCard('ANNUNCIATORS', 'ann');
    var aGrid = el('div', 'cp-ann-grid');
    var warnMap = ship.warnings || {};
    ['PWR', 'WPN', 'THR', 'SHLD', 'COOL', 'QDRV', 'RADR', 'PROX', 'HIT', 'MISL'].forEach(function (k) {
      var v = warnMap[k] || '';
      var cls = 'cp-ann';
      if (v === 'NOMINAL' || v === 'OK') cls += ' ok';
      else if (v === 'MINOR_ON' || v === 'WARNING') cls += ' warn';
      else if (v === 'MAJOR_ON' || v === 'CRITICAL') cls += ' bad';
      aGrid.appendChild(el('div', cls, k));
    });
    aCard.body.appendChild(aGrid);
    c2.appendChild(aCard.card);

    var gCard = makeCard('G-METER', 'gmeter');
    gCard.body.appendChild(makeGMeter(f.gCurrent, f.gMax));
    c2.appendChild(gCard.card);

    var ifcsCard = makeCard('IFCS TOGGLES', 'ifcs');
    var ifcsGrid = el('div', 'cp-tgl-grid');
    var assist = f.assist || {};
    [
      ['Coupled', 'ifcs_coupled', 'v_ifcs_vector_decoupling_toggle'],
      ['ESP', 'ifcs_esp', 'v_ifcs_toggle_esp'],
      ['Grav Comp', 'ifcs_gravity_compensation', 'v_ifcs_gravity_compensation_toggle'],
      ['G-Safe', 'ifcs_g_safe', 'v_ifcs_toggle_gforce_safety'],
      ['Cruise', 'ifcs_cruise_mode', 'v_ifcs_throttle_swap_mode'],
      ['Speed Limit', 'ifcs_speed_limiter', 'v_ifcs_speed_limiter_toggle'],
      ['Prox Assist', 'ifcs_proximity_assist', 'v_ifcs_proximity_assist_toggle'],
      ['Stability', 'ifcs_stability', 'v_ifcs_stability_toggle'],
      ['Core', 'ifcs_core', 'v_ifcs_core_toggle'],
      ['Wind Comp', 'ifcs_wind_compensation', 'v_ifcs_wind_compensation_toggle'],
      ['Cmd Behav', 'ifcs_command_behaviour', 'v_ifcs_command_toggle'],
    ].forEach(function (it) {
      var stVal = assist[it[1]];
      var cls = 'cp-tgl' + (stVal === 'ACTIVE' ? ' on' : stVal === 'ENABLED' ? ' armed' : '');
      var b = el('button', cls);
      b.type = 'button';
      b.title = it[0];
      b.appendChild(el('span', 'cp-dot'));
      b.appendChild(el('span', '', it[0]));
      bindAction(b, it[2]);
      ifcsGrid.appendChild(b);
    });
    ifcsCard.body.appendChild(ifcsGrid);
    c2.appendChild(ifcsCard.card);

    // ---- COL 3: POWER, FORCE FEEDBACK, MEDICAL BIO-VITALS ----
    var pCard = makeCard('POWER', 'power');
    var pGrid = el('div', 'cp-tgl-grid cp-pwr-grid');
    var pwr = ship.power || {};
    [
      ['Powerplants', 'powerplants', 'v_power_toggle'],
      ['Engines', 'engines', 'v_power_toggle_thrusters'],
      ['Weapons', 'weapons', 'v_power_toggle_weapons'],
      ['Coolers', 'coolers', 'v_power_toggle_coolers'],
      ['Life Support', 'life_support', null],
      ['Gravity Gen', 'gravity_generator', null],
      ['Sensors', 'sensors', null],
      ['Shield Gen', 'shield_generators', 'v_power_toggle_shields'],
    ].forEach(function (it) {
      var on = !!pwr[it[1]];
      var b = el('button', 'cp-tgl' + (on ? ' on' : ''));
      b.type = 'button';
      b.title = it[0];
      b.appendChild(el('span', 'cp-dot'));
      b.appendChild(el('span', '', it[0]));
      if (it[2]) bindAction(b, it[2]);
      pGrid.appendChild(b);
    });
    [
      ['All Power', 'v_power_toggle', !!pwr.powerplants],
      ['Flight Ready', 'v_flightready', !!(pwr.powerplants && pwr.engines)],
      ['Quantum', 'v_quantum_toggle', q.state && q.state !== 'OFF'],
      ['Radar Ping', 'v_scanning_radar_ping', false],
    ].forEach(function (fc) {
      var b = el('button', 'cp-tgl cp-tgl-ctrl' + (fc[2] ? ' on' : ''));
      b.type = 'button';
      b.title = fc[0];
      b.appendChild(el('span', 'cp-dot'));
      b.appendChild(el('span', '', fc[0]));
      bindAction(b, fc[1]);
      pGrid.appendChild(b);
    });
    pCard.body.appendChild(pGrid);
    c3.appendChild(pCard.card);

    var ffCard = makeCard('FORCE FEEDBACK', 'ff');
    var ffGrid = el('div', 'cp-ff-grid');
    [
      ['Pitch Res', ff.ang_x_res],
      ['Pitch Dmp', ff.ang_x_damp],
      ['Roll Res', ff.ang_y_res],
      ['Roll Dmp', ff.ang_y_damp],
      ['Yaw Res', ff.ang_z_res],
      ['Yaw Dmp', ff.ang_z_damp],
      ['Lat. Res', ff.lin_x_res],
      ['Long. Res', ff.lin_y_res],
      ['Vert. Res', ff.lin_z_res],
      ['Gunfire', ff.gunfire],
      ['Shaker', ff.stick_shaker],
    ].forEach(function (row) {
      var r = el('div', 'cp-ff-row');
      r.appendChild(el('span', 'muted', row[0]));
      var tr = el('div', 'cp-ff-track'), fl2 = el('div', 'cp-ff-fill');
      var v = ok(row[1]) ? Math.max(0, Math.min(1, row[1])) : 0;
      fl2.style.width = (v * 100).toFixed(0) + '%';
      tr.appendChild(fl2);
      r.appendChild(tr);
      r.appendChild(el('span', 'cp-ff-num', ok(row[1]) ? fmt(row[1], 2) : '0.00'));
      ffGrid.appendChild(r);
    });
    ffCard.body.appendChild(ffGrid);
    c3.appendChild(ffCard.card);

    var vitCard = makeCard('MEDICAL VITALS', 'vit');
    buildMedicalBody(vitCard.body, vit);
    c3.appendChild(vitCard.card);

    // ---- COL 4: ACTOR STATUS & LOCATION, ENVIRONMENT, WEAPONS ----
    var asCard = makeCard('ACTOR & LOCATION', 'astat');
    var topActor = el('div', 'cp-actor-top');
    topActor.appendChild(makeLocoDisplay(actor.loco, fl.crewRole || actor.seat_role, fl.operatorMode));
    topActor.appendChild(makeCrimeStatBadge(pl.crime_stat));
    asCard.body.appendChild(topActor);
    asCard.body.appendChild(makeLocationBlock(pl));
    var uecBox = el('div', 'cp-stat-box');
    uecBox.appendChild(el('div', 'cp-stat-k', 'UEC BALANCE'));
    uecBox.appendChild(el('div', 'cp-stat-v', ok(actor.uec) ? fmt(actor.uec, 0) + ' aUEC' : '–'));
    asCard.body.appendChild(uecBox);
    c4.appendChild(asCard.card);

    var eCard = makeCard('ENVIRONMENT', 'env');
    var eGrid = el('div', 'cp-loc-grid');
    [
      ['GRAVITY', ok(env.gravity) ? fmt(env.gravity, 2) + ' G' : '–'],
      ['PRESSURE', ok(env.pressure) ? fmt(env.pressure * 1013.25, 0) + ' hPa' : '–'],
      ['EXT. TEMP', ok(env.outside_temp) ? fmt(env.outside_temp, 1) + ' °C' : '–'],
      ['JURISDICTION', pl.jurisdiction || '–'],
    ].forEach(function (item) {
      var cell = el('div', 'cp-loc-cell');
      cell.appendChild(el('div', 'cp-stat-k', item[0]));
      cell.appendChild(el('div', 'cp-loc-val', item[1]));
      eGrid.appendChild(cell);
    });
    eCard.body.appendChild(eGrid);
    var atmoOk = env.breathable === true;
    eCard.body.appendChild(el('div', 'cp-atmo-pill' + (env.breathable === false ? ' bad' : ''), env.breathable === undefined ? 'ATMO: UNKNOWN' : (atmoOk ? 'ATMO: BREATHABLE' : 'ATMO: HAZARDOUS')));
    c4.appendChild(eCard.card);

    var wCard = makeCard('WEAPONS', 'wpn');
    wCard.body.appendChild(el('div', 'cp-stat-k', 'PRESET ' + (wpn.preset !== undefined ? wpn.preset : '0')));
    var wItems = wpn.items || [];
    if (wItems.length) {
      wItems.slice(0, 4).forEach(function (w) {
        var r = el('div', 'cp-wpn-row');
        r.appendChild(el('span', 'cp-wpn-name', w.name || 'Weapon'));
        var leds = el('div', 'cp-wpn-leds');
        leds.appendChild(el('span', 'cp-sq' + (w.powered ? ' on' : '')));
        leds.appendChild(el('span', 'cp-sq' + (w.ready ? ' warn' : '')));
        leds.appendChild(el('span', 'cp-sq on'));
        r.appendChild(leds);
        wCard.body.appendChild(r);
      });
    } else {
      wCard.body.appendChild(el('div', 'muted small', 'No active weapons'));
    }
    var cmGrid = el('div', 'cp-cm-grid');
    var cm = wpn.countermeasures || (st.weapons && st.weapons.countermeasures) || ship.countermeasures || {};
    var decoyVal = ok(cm.decoy) ? cm.decoy : (ok(cm.decoys) ? cm.decoys : null);
    var noiseVal = ok(cm.noise) ? cm.noise : null;
    var dBox = el('div', 'cp-cm-box'); dBox.appendChild(el('div', 'cp-stat-k', 'DECOY')); dBox.appendChild(el('div', 'cp-cm-val', decoyVal !== null ? fmt(decoyVal, 0) : '–'));
    var nBox = el('div', 'cp-cm-box'); nBox.appendChild(el('div', 'cp-stat-k', 'NOISE')); nBox.appendChild(el('div', 'cp-cm-val', noiseVal !== null ? fmt(noiseVal, 0) : '–'));
    cmGrid.appendChild(dBox); cmGrid.appendChild(nBox);
    wCard.body.appendChild(cmGrid);
    c4.appendChild(wCard.card);

    root.appendChild(grid);
  }

  var footActionsCache = null;
  function refreshFootActions() {
    if (footActionsCache !== null || !window.sct || !window.sct.gameActions) return;
    footActionsCache = [];
    window.sct.gameActions().then(function (r) {
      if (r && r.ok && Array.isArray(r.actions)) {
        footActionsCache = r.actions.filter(function (a) {
          var n = String((a && (a.name || a.id || a)) || '').toLowerCase();
          return /^(pl_|fps_|mobiglas|emote_|eva_|prone|crouch|sprint|flashlight|helmet|holster)/.test(n);
        }).slice(0, 8);
      }
    }).catch(function () {});
  }

  function formatGameTime(ms) {
    if (!ok(ms) || ms <= 0) return '–';
    try {
      var d = new Date(ms);
      return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    } catch { return '–'; }
  }

  function renderFootLayout(root, payload) {
    var st = payload.state || {}, pl = payload.player || {}, fl = payload.flight || {};
    var actor = st.actor || {}, vit = actor.vitals || {}, env = actor.env || {};
    var srv = pl.server || {}, ct = pl.contract || null;
    if (payload.connected) refreshFootActions();

    var grid = el('div', 'foot-grid');

    // 1. VITALS (Health, Oxygen, Hunger, Thirst, Intoxication, Radiation, Body Temp Thermometer, Heart rate ECG monitor)
    var vitCard = makeCard('VITALS', 'biovit');
    var vitGrid = el('div', 'sc-vit-grid');
    vitGrid.appendChild(makeGauge('HEALTH', vit.health, '%'));
    vitGrid.appendChild(makeGauge('OXYGEN', vit.oxygen, '%'));
    vitGrid.appendChild(makeGauge('THIRST', vit.thirst, '%'));
    vitGrid.appendChild(makeGauge('HUNGER', vit.hunger, '%'));
    var intoxPct = ok(vit.intox) ? Math.min(100, (vit.intox / 3) * 100) : 0;
    vitGrid.appendChild(makeIconDialTile('INTOXICATION', ok(vit.intox) ? intoxPct : undefined, 100, '%', 'intox', intoxPct > 50 ? '#ff4d5e' : '#e2a43b', intoxPct > 50 ? 'tone-bad' : 'tone-warn'));
    var radVal = ok(vit.radiation) ? vit.radiation : 0;
    vitGrid.appendChild(makeIconDialTile('RADIATION', ok(vit.radiation) ? radVal : undefined, 1.5, 'R/s', 'radiation', radVal > 0.5 ? '#ff4d5e' : '#e2a43b', radVal > 0.5 ? 'tone-bad' : 'tone-warn'));
    vitCard.body.appendChild(vitGrid);

    var vitBot = el('div', 'sc-env-grid');
    vitBot.appendChild(makeBodyTempTile(vit.body_temp));

    var bpm = vit.heart_rate;
    var hzLabel = !ok(bpm) ? 'NO SIGNAL' : bpm < 50 ? 'BRADY' : bpm <= 100 ? 'SINUS NORMAL' : bpm <= 140 ? 'TACHY' : 'CRITICAL';
    var hzTone = !ok(bpm) ? '' : bpm <= 100 ? '' : bpm <= 140 ? 'warn' : 'bad';
    ecgState.bpm = ok(bpm) && bpm > 0 ? bpm : 0;
    ecgState.color = hzTone === 'bad' ? '#ff4d5e' : hzTone === 'warn' ? '#e2a43b' : '#00e5a8';
    ensureEcgLoop();
    var ecgTile = el('div', 'sc-tile ' + (hzTone === 'bad' ? 'tone-bad' : hzTone === 'warn' ? 'tone-warn' : ''));
    var eHead = el('div', 'sc-tile-head'); eHead.textContent = 'HEART RATE · ' + hzLabel; ecgTile.appendChild(eHead);
    ecgTile.appendChild(ecgCanvas);
    var bpmRow = el('div', 'sc-dial-val');
    bpmRow.appendChild(document.createTextNode(ok(bpm) ? fmt(bpm, 0) : '–'));
    bpmRow.appendChild(el('span', 'sc-dial-unit', 'bpm'));
    ecgTile.appendChild(bpmRow);
    vitBot.appendChild(ecgTile);
    vitCard.body.appendChild(vitBot);
    grid.appendChild(vitCard.card);

    // 2. MIDDLE COLUMN: ENVIRONMENT (Gravity, Pressure, Outside Temp, Breathable Air) + SERVER & CONTRACT
    var midCol = el('div', 'foot-col');

    var envCard = makeCard('ENVIRONMENT', 'locenv');
    var envGrid = el('div', 'sc-env-grid');
    if (typeof window.sctEnvIconSvg === 'function') {
      var makeEnvTile = function (label, iconType, rawVal, col, tone, valText, unitText) {
        var tile = el('div', 'sc-tile ' + (tone || ''));
        var head = el('div', 'sc-tile-head');
        head.textContent = label;
        tile.appendChild(head);
        tile.appendChild(window.sctEnvIconSvg(iconType, rawVal, col));
        var valRow = el('div', 'sc-dial-val');
        valRow.appendChild(document.createTextNode(valText));
        if (unitText) valRow.appendChild(el('span', 'sc-dial-unit', unitText));
        tile.appendChild(valRow);
        return tile;
      };
      var gVal = ok(env.gravity) ? env.gravity : undefined;
      var gCol = !ok(gVal) ? '#56657a' : gVal > 2.5 ? '#ff4d5e' : gVal > 1.4 ? '#e2a43b' : gVal < 0.6 ? '#38bdf8' : '#4da6ff';
      envGrid.appendChild(makeEnvTile('GRAVITY', 'gravity', gVal, gCol, gVal > 2.5 ? 'tone-bad' : gVal > 1.4 ? 'tone-warn' : 'tone-cool', ok(gVal) ? fmt(gVal, 2) : '–', 'G'));

      var aOk = env.breathable === true, aBad = env.breathable === false;
      var aCol = aBad ? '#ff4d5e' : aOk ? '#00e5a8' : '#56657a';
      var aTile = makeEnvTile('ATMOSPHERE', 'atmo', env.breathable, aCol, aBad ? 'tone-bad' : '', env.breathable === undefined ? 'Unknown' : (aOk ? 'Breathable' : 'Hazardous'), '');
      aTile.lastChild.style.color = aCol;
      envGrid.appendChild(aTile);

      var pressHpa = ok(env.pressure) ? env.pressure * 1013.25 : undefined;
      var pCol = !ok(pressHpa) ? '#56657a' : pressHpa < 200 ? '#ff4d5e' : (pressHpa < 600 || pressHpa > 1500) ? '#e2a43b' : '#00e5a8';
      envGrid.appendChild(makeEnvTile('PRESSURE', 'pressure', pressHpa, pCol, pressHpa < 200 ? 'tone-bad' : (pressHpa < 600 || pressHpa > 1500) ? 'tone-warn' : '', ok(pressHpa) ? fmt(pressHpa, 0) : '–', 'hPa'));

      var extT = ok(env.outside_temp) ? env.outside_temp : undefined;
      var extCol = !ok(extT) ? '#56657a' : (extT > 60 || extT < -60) ? '#ff4d5e' : extT > 35 ? '#e2a43b' : extT < 0 ? '#38bdf8' : '#00e5a8';
      var extTone = !ok(extT) ? '' : (extT > 60 || extT < -60) ? 'tone-bad' : extT > 35 ? 'tone-warn' : extT < 0 ? 'tone-cool' : '';
      envGrid.appendChild(makeEnvTile('OUTSIDE TEMP', 'temp', extT, extCol, extTone, ok(extT) ? fmt(extT, 1) : '–', '°C'));
    } else {
      envGrid.appendChild(makeGravityTile(env.gravity));
      envGrid.appendChild(makeAtmoTile(env.breathable));
      var pressHpaFallback = ok(env.pressure) ? env.pressure * 1013.25 : undefined;
      envGrid.appendChild(makeIconDialTile('PRESSURE', pressHpaFallback, 2000, 'hPa', 'pressure', '#e2a43b', 'tone-warn'));
      var extTFallback = ok(env.outside_temp) ? env.outside_temp : undefined;
      var extNorm = ok(extTFallback) ? Math.max(5, Math.min(100, ((extTFallback + 100) / 200) * 100)) : undefined;
      var extColF = !ok(extTFallback) ? '#56657a' : extTFallback > 50 ? '#ff4d5e' : extTFallback < 0 ? '#4da6ff' : '#e2a43b';
      var extTile = makeIconDialTile('OUTSIDE TEMP', extNorm, 100, '', 'thermo', extColF, extTFallback > 50 ? 'tone-bad' : extTFallback < 0 ? 'tone-cool' : 'tone-warn');
      extTile.lastChild.textContent = '';
      extTile.lastChild.appendChild(document.createTextNode(ok(extTFallback) ? fmt(extTFallback, 1) : '–'));
      extTile.lastChild.appendChild(el('span', 'sc-dial-unit', '°C'));
      envGrid.appendChild(extTile);
    }
    envCard.body.appendChild(envGrid);
    midCol.appendChild(envCard.card);

    var srvCard = makeCard('SERVER & CONTRACT', 'srvcon');
    var srvGrid = el('div', 'cp-loc-grid');
    [
      ['SERVER FPS', ok(srv.fps) ? fmt(srv.fps, 1) + ' FPS' : '–'],
      ['SHARD ID', srv.shard_name || srv.shard_id || '–'],
    ].forEach(function (item) {
      var cell = el('div', 'cp-loc-cell');
      cell.appendChild(el('div', 'cp-stat-k', item[0]));
      var v = el('div', 'cp-loc-val', item[1]);
      v.title = item[1];
      cell.appendChild(v);
      srvGrid.appendChild(cell);
    });
    srvCard.body.appendChild(srvGrid);
    var gtBox = el('div', 'cp-stat-box');
    gtBox.appendChild(el('div', 'cp-stat-k', 'CURRENT GAME TIME'));
    gtBox.appendChild(el('div', 'cp-stat-v', formatGameTime(srv.game_time_ms)));
    srvCard.body.appendChild(gtBox);

    var ctBox = el('div', 'cp-contract-box');
    ctBox.appendChild(el('div', 'cp-stat-k', 'CURRENT TRACKED CONTRACT'));
    if (ct) {
      ctBox.appendChild(el('div', 'cp-contract-title', ct.title));
      var pctDone = ct.total > 0 ? (ct.completed / ct.total) * 100 : 0;
      ctBox.appendChild(makeSegBar('OBJECTIVES', pctDone, 'on', ct.completed + ' / ' + ct.total));
      if (ct.objective) ctBox.appendChild(el('div', 'cp-contract-obj', ct.objective));
    } else {
      ctBox.appendChild(el('div', 'muted small', 'No active tracked contract.'));
    }
    srvCard.body.appendChild(ctBox);
    midCol.appendChild(srvCard.card);

    grid.appendChild(midCol);

    // 3. PLAYER DATA (Name, aUEC, Crime Stat, Current Stance, Current System, Current Planet/Star, Current Location, Armistice Status, Jurisdiction, On-foot actions)
    var pdCard = makeCard('PLAYER DATA', 'opstat');
    pdCard.card.classList.add('foot-player-card');
    var topActor = el('div', 'cp-actor-top');
    topActor.appendChild(makeLocoDisplay(actor.loco || 'ON_FOOT', fl.crewRole || actor.seat_role, fl.operatorMode));
    topActor.appendChild(makeCrimeStatBadge(pl.crime_stat));
    pdCard.body.appendChild(topActor);

    var infoGrid = el('div', 'cp-loc-grid');
    [
      ['NAME', pl.player_name || 'Unknown'],
      ['aUEC', ok(actor.uec) ? fmt(actor.uec, 0) + ' aUEC' : '–'],
      ['CURRENT STANCE', actor.loco ? prettyEnum(actor.loco) : 'On Foot'],
      ['JURISDICTION', pl.jurisdiction || '–'],
    ].forEach(function (item) {
      var cell = el('div', 'cp-loc-cell');
      cell.appendChild(el('div', 'cp-stat-k', item[0]));
      var v = el('div', 'cp-loc-val', item[1]);
      v.title = item[1];
      cell.appendChild(v);
      infoGrid.appendChild(cell);
    });
    pdCard.body.appendChild(infoGrid);
    pdCard.body.appendChild(makeLocationBlock(pl));

    var actList = [
      ['Mobiglas', 'mobiglas'],
      ['Flashlight', 'toggle_flashlight'],
      ['Helmet', 'toggleEquipHelmet'],
      ['Starmap', 'v_starmap'],
      ['Visor Wipe', 'visor_wipe'],
      ['Inventory', 'pc_pit_inventory'],
    ];
    pdCard.body.appendChild(el('div', 'cp-stat-k', 'ON-FOOT ACTIONS'));
    var actGrid = el('div', 'cp-tgl-grid cp-foot-actions');
    actList.forEach(function (a) {
      var b = el('button', 'cp-tgl lg');
      b.type = 'button';
      b.appendChild(el('span', 'cp-dot'));
      b.appendChild(el('span', '', a[0]));
      bindAction(b, a[1]);
      actGrid.appendChild(b);
    });
    pdCard.body.appendChild(actGrid);
    grid.appendChild(pdCard.card);

    root.appendChild(grid);
  }

  function resolveMode(payload) {
    if (modePref === 'flight' || modePref === 'foot') return modePref;
    var fl = payload && payload.flight;
    var st = payload && payload.state;
    var hasShip = !!(fl && fl.ship);
    var loco = st && st.actor && st.actor.loco ? String(st.actor.loco).toUpperCase() : '';
    if (hasShip || loco === 'SEATED') return 'flight';
    return 'foot';
  }

  function updateModeBar(actualMode, payload) {
    var badge = document.getElementById('live-mode-badge');
    var sub = document.getElementById('live-sub');
    if (badge) {
      badge.textContent = (modePref === 'auto' ? 'AUTO · ' : 'MANUAL · ') + (actualMode === 'flight' ? 'FLIGHT' : 'ON FOOT');
      badge.className = 'live-mode-badge' + (actualMode === 'foot' ? ' foot' : '');
    }
    if (sub) {
      if (!payload || !payload.connected) {
        sub.textContent = 'Waiting for Star Citizen telemetry (127.0.0.1:2942)…';
      } else if (actualMode === 'flight' && payload.flight && payload.flight.ship) {
        sub.textContent = payload.flight.ship.name + ' · ' + (payload.flight.crewRole || 'CREW');
      } else {
        sub.textContent = ((payload.player && payload.player.player_name) || 'Operator') + ' · ' + ((payload.player && payload.player.location) || 'Persistent Universe');
      }
    }
    document.querySelectorAll('.seg-btn[data-live-mode]').forEach(function (b) {
      b.classList.toggle('active', b.dataset.liveMode === modePref);
    });
  }

  function render(root, payload) {
    if (!root) return;
    lastPayload = payload || {};
    var f = lastPayload.flight && lastPayload.flight.ship && lastPayload.flight.ship.flight;
    if (f && ok(f.gCurrent)) {
      gHistory.push(f.gCurrent);
      if (gHistory.length > MAX_GHIST) gHistory.shift();
    }
    var actualMode = resolveMode(lastPayload);
    updateModeBar(actualMode, lastPayload);
    var scroller = root.closest('#live') || root.closest('.view-scroll');
    var prevScroll = scroller ? scroller.scrollTop : 0;
    root.textContent = '';
    if (actualMode === 'flight') renderFlightLayout(root, lastPayload);
    else renderFootLayout(root, lastPayload);
    if (scroller && prevScroll) scroller.scrollTop = prevScroll;
  }

  document.querySelectorAll('.seg-btn[data-live-mode]').forEach(function (b) {
    b.addEventListener('click', function () {
      modePref = b.dataset.liveMode || 'auto';
      try { localStorage.setItem(MODE_KEY, modePref); } catch {}
      if (lastPayload) render(document.getElementById('flight-root'), lastPayload);
    });
  });

  window.FlightUI = {
    render: function (root, flightOrPayload, connected) {
      var payload = flightOrPayload && flightOrPayload.state !== undefined
        ? flightOrPayload
        : { flight: flightOrPayload, connected: connected };
      render(root, payload);
    },
  };
})();
