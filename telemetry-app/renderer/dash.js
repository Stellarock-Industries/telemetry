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
  var LOADOUTS_KEY = 'sct.customDash.loadouts.v1';
  var ACTIVE_LOADOUT_KEY = 'sct.customDash.activeLoadout.v1';
  var editMode = false;
  var selectedUid = null;
  var undoStack = [];
  var palFilter = '';
  var loadoutUiMode = 'idle'; // 'idle' | 'save-as' | 'rename' | 'delete-confirm'
  var loadoutNotice = '';
  var cachedActions = [];
  var shipVoiceBusy = false;
  var sparkHistory = new Map();
  var lastRenderArgs = { state: null, player: null, flight: null, events: [], orgRoster: null, hasOrgAccess: true };

  var TONE_COLORS = { cyan: '#00e5a8', amber: '#e2a43b', red: '#ff4d5e', cool: '#4da6ff' };
  function toneColor(tone) { return TONE_COLORS[tone] || TONE_COLORS.cyan; }
  function recordSpark(uid, val) {
    if (!uid || !ok(val)) return sparkHistory.get(uid) || [];
    var arr = sparkHistory.get(uid) || [];
    if (!arr.length || arr[arr.length - 1] !== val || arr.length < 2) {
      arr.push(val);
      if (arr.length > 24) arr.shift();
      sparkHistory.set(uid, arr);
    }
    return arr;
  }
  var vitalClipSeq = 0;
  function makeVitalFillSvg(iconType, numVal, maxV, col) {
    var ratio = numVal !== null && numVal !== undefined && isFinite(numVal)
      ? Math.max(0, Math.min(1, numVal / (maxV || 100)))
      : 0;
    var cid = 'sc-vclip-' + (++vitalClipSeq);
    var s = svg('svg', { viewBox: '0 0 100 88', role: 'img', 'aria-label': iconType }, 'sc-dial-svg sc-vital-svg');
    var defs = svg('defs', {});
    var cp = svg('clipPath', { id: cid });

    var topY = 18, botY = 78;
    if (iconType === 'hunger') { topY = 20; botY = 74; }
    else if (iconType === 'thirst') { topY = 16; botY = 78; }
    else if (iconType === 'oxygen') { topY = 21; botY = 78; }
    else if (iconType === 'health') { topY = 18; botY = 78; }

    var fillH = (botY - topY) * ratio;
    var fillY = botY - fillH;
    cp.appendChild(svg('rect', { x: 0, y: fillY.toFixed(2), width: 100, height: (fillH + 2).toFixed(2) }));
    defs.appendChild(cp);
    s.appendChild(defs);

    var fillG = svg('g', { 'clip-path': 'url(#' + cid + ')' });
    var bgFill = '#131c28';
    var rimStroke = '#2d3d52';

    if (iconType === 'hunger') {
      var topBun = 'M23 39 C23 19, 77 19, 77 39 Z';
      var lettuce = 'M20 42 Q27 38, 34 42 T48 42 T62 42 T80 42 L79 47 L21 47 Z';
      var botBun = 'M24 60 H76 V65 C76 71, 69 74, 50 74 C31 74, 24 71, 24 65 Z';

      s.appendChild(svg('path', { d: topBun, fill: bgFill, stroke: rimStroke, 'stroke-width': 2 }));
      s.appendChild(svg('path', { d: lettuce, fill: bgFill, stroke: rimStroke, 'stroke-width': 1.8 }));
      s.appendChild(svg('rect', { x: 21, y: 48, width: 58, height: 10, rx: 5, fill: bgFill, stroke: rimStroke, 'stroke-width': 2 }));
      s.appendChild(svg('path', { d: botBun, fill: bgFill, stroke: rimStroke, 'stroke-width': 2 }));

      if (ratio > 0.005) {
        fillG.appendChild(svg('path', { d: topBun, fill: col }));
        fillG.appendChild(svg('ellipse', { cx: 39, cy: 29, rx: 2.2, ry: 1.3, fill: '#0b1017', 'fill-opacity': 0.45, transform: 'rotate(-15 39 29)' }));
        fillG.appendChild(svg('ellipse', { cx: 50, cy: 25, rx: 2.2, ry: 1.3, fill: '#0b1017', 'fill-opacity': 0.45 }));
        fillG.appendChild(svg('ellipse', { cx: 61, cy: 29, rx: 2.2, ry: 1.3, fill: '#0b1017', 'fill-opacity': 0.45, transform: 'rotate(15 61 29)' }));
        fillG.appendChild(svg('path', { d: lettuce, fill: col, 'fill-opacity': 0.68 }));
        fillG.appendChild(svg('rect', { x: 21, y: 48, width: 58, height: 10, rx: 5, fill: col, 'fill-opacity': 0.85 }));
        fillG.appendChild(svg('path', { d: botBun, fill: col }));
        if (ratio < 0.99) {
          fillG.appendChild(svg('line', { x1: 18, y1: fillY.toFixed(2), x2: 82, y2: fillY.toFixed(2), stroke: '#ffffff', 'stroke-width': 1.5, 'stroke-opacity': 0.55 }));
        }
        s.appendChild(fillG);
      }
      s.appendChild(svg('path', { d: topBun, fill: 'none', stroke: rimStroke, 'stroke-width': 1.6 }));
      s.appendChild(svg('rect', { x: 21, y: 48, width: 58, height: 10, rx: 5, fill: 'none', stroke: rimStroke, 'stroke-width': 1.6 }));
      s.appendChild(svg('path', { d: botBun, fill: 'none', stroke: rimStroke, 'stroke-width': 1.6 }));
    } else if (iconType === 'thirst') {
      var bottle = 'M42 16 H58 V22 L67 31 V73 C67 76, 64 78, 60 78 H40 C36 78, 33 76, 33 73 V31 L42 22 Z';
      s.appendChild(svg('rect', { x: 40, y: 8, width: 20, height: 8, rx: 2, fill: '#1e2b3c', stroke: rimStroke, 'stroke-width': 1.8 }));
      s.appendChild(svg('path', { d: bottle, fill: bgFill, stroke: rimStroke, 'stroke-width': 2.2 }));

      if (ratio > 0.005) {
        fillG.appendChild(svg('path', { d: bottle, fill: col, 'fill-opacity': 0.88 }));
        fillG.appendChild(svg('circle', { cx: 43, cy: 63, r: 2.1, fill: '#ffffff', 'fill-opacity': 0.35 }));
        fillG.appendChild(svg('circle', { cx: 56, cy: 52, r: 1.5, fill: '#ffffff', 'fill-opacity': 0.35 }));
        if (ratio < 0.99) {
          fillG.appendChild(svg('line', { x1: 33, y1: fillY.toFixed(2), x2: 67, y2: fillY.toFixed(2), stroke: '#ffffff', 'stroke-width': 1.8, 'stroke-opacity': 0.65 }));
        }
        s.appendChild(fillG);
      }
      s.appendChild(svg('path', { d: bottle, fill: 'none', stroke: rimStroke, 'stroke-width': 2 }));
      s.appendChild(svg('path', { d: 'M59 42 H64 M59 52 H64 M59 62 H64', stroke: '#ffffff', 'stroke-width': 1.4, 'stroke-opacity': 0.3, 'stroke-linecap': 'round' }));
    } else if (iconType === 'oxygen') {
      var tank = 'M33 34 C33 24, 40 21, 50 21 C60 21, 67 24, 67 34 V73 C67 76.5, 63 78, 50 78 C37 78, 33 76.5, 33 73 Z';
      s.appendChild(svg('rect', { x: 41, y: 8, width: 18, height: 4, rx: 2, fill: '#3b4d63' }));
      s.appendChild(svg('rect', { x: 47, y: 12, width: 6, height: 6, fill: '#2d3d52' }));
      s.appendChild(svg('rect', { x: 43, y: 17, width: 14, height: 5, rx: 1.5, fill: '#3b4d63' }));
      s.appendChild(svg('path', { d: tank, fill: bgFill, stroke: rimStroke, 'stroke-width': 2.2 }));

      if (ratio > 0.005) {
        fillG.appendChild(svg('path', { d: tank, fill: col, 'fill-opacity': 0.88 }));
        fillG.appendChild(svg('rect', { x: 37, y: 29, width: 3.5, height: 42, rx: 1.7, fill: '#ffffff', 'fill-opacity': 0.2 }));
        if (ratio < 0.99) {
          fillG.appendChild(svg('line', { x1: 33, y1: fillY.toFixed(2), x2: 67, y2: fillY.toFixed(2), stroke: '#ffffff', 'stroke-width': 1.8, 'stroke-opacity': 0.65 }));
        }
        s.appendChild(fillG);
      }
      s.appendChild(svg('path', { d: tank, fill: 'none', stroke: rimStroke, 'stroke-width': 2 }));
      var oTxt = svg('text', { x: 45, y: 58, 'text-anchor': 'middle', fill: '#ffffff', stroke: '#0b1017', 'stroke-width': 2.5, 'paint-order': 'stroke', 'font-size': '19', 'font-weight': '800', 'font-family': 'sans-serif' });
      oTxt.textContent = 'O';
      var oSub = svg('text', { x: 57, y: 62, 'text-anchor': 'middle', fill: '#ffffff', stroke: '#0b1017', 'stroke-width': 2, 'paint-order': 'stroke', 'font-size': '12', 'font-weight': '800', 'font-family': 'sans-serif' });
      oSub.textContent = '2';
      s.appendChild(oTxt);
      s.appendChild(oSub);
    } else {
      var cross = 'M41 18 H59 C60.5 18 61 18.5 61 20 V37 H78 C79.5 37 80 37.5 80 39 V57 C80 58.5 79.5 59 78 59 H61 V76 C61 77.5 60.5 78 59 78 H41 C39.5 78 39 77.5 39 76 V59 H22 C20.5 59 20 58.5 20 57 V39 C20 37.5 20.5 37 22 37 H39 V20 C39 18.5 39.5 18 41 18 Z';
      s.appendChild(svg('path', { d: cross, fill: bgFill, stroke: rimStroke, 'stroke-width': 2.2 }));
      if (ratio > 0.005) {
        fillG.appendChild(svg('path', { d: cross, fill: col, 'fill-opacity': 0.9 }));
        if (ratio < 0.99) {
          fillG.appendChild(svg('line', { x1: 20, y1: fillY.toFixed(2), x2: 80, y2: fillY.toFixed(2), stroke: '#ffffff', 'stroke-width': 1.8, 'stroke-opacity': 0.65 }));
        }
        s.appendChild(fillG);
      }
      s.appendChild(svg('path', { d: cross, fill: 'none', stroke: rimStroke, 'stroke-width': 2 }));
      s.appendChild(svg('path', { d: 'M27 48 H39 L44 41 L49 55 L54 44 L58 48 H73', fill: 'none', stroke: '#ffffff', 'stroke-width': 2, 'stroke-opacity': 0.85, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    }
    return s;
  }
  window.sctVitalFillSvg = makeVitalFillSvg;

  function makeEnvIconSvg(iconType, val, col) {
    var s = svg('svg', { viewBox: '0 0 100 88', role: 'img', 'aria-label': iconType }, 'sc-dial-svg sc-env-svg');
    var bgFill = '#131c28';
    var rimStroke = '#2d3d52';

    if (iconType === 'gravity') {
      var hasG = ok(val);
      var gRatio = hasG ? Math.max(0.05, Math.min(1, val / 2.0)) : 0;
      var cid = 'sc-vclip-' + (++vitalClipSeq);
      var defs = svg('defs', {});
      var cp = svg('clipPath', { id: cid });
      var topY = 16, botY = 60;
      var fillH = (botY - topY) * gRatio;
      var fillY = botY - fillH;
      cp.appendChild(svg('rect', { x: 0, y: fillY.toFixed(2), width: 100, height: (fillH + 2).toFixed(2) }));
      defs.appendChild(cp);
      s.appendChild(defs);

      // Planet sphere + tilted orbital ring
      s.appendChild(svg('circle', { cx: 50, cy: 38, r: 20, fill: bgFill, stroke: rimStroke, 'stroke-width': 2.2 }));
      if (gRatio > 0.005) {
        var fillG = svg('g', { 'clip-path': 'url(#' + cid + ')' });
        fillG.appendChild(svg('circle', { cx: 50, cy: 38, r: 20, fill: col, 'fill-opacity': 0.88 }));
        if (gRatio < 0.99) {
          fillG.appendChild(svg('line', { x1: 28, y1: fillY.toFixed(2), x2: 72, y2: fillY.toFixed(2), stroke: '#ffffff', 'stroke-width': 1.6, 'stroke-opacity': 0.6 }));
        }
        s.appendChild(fillG);
      }
      s.appendChild(svg('circle', { cx: 50, cy: 38, r: 20, fill: 'none', stroke: rimStroke, 'stroke-width': 2 }));
      s.appendChild(svg('ellipse', { cx: 50, cy: 38, rx: 30, ry: 7.5, fill: 'none', stroke: col, 'stroke-width': 1.8, 'stroke-opacity': hasG ? 0.75 : 0.35, transform: 'rotate(-16 50 38)' }));
      // Downward gravity pull arrow & ground line
      s.appendChild(svg('path', { d: 'M50 58 V74 M43 68 L50 75 L57 68', fill: 'none', stroke: col, 'stroke-width': 2.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      s.appendChild(svg('line', { x1: 28, y1: 79, x2: 72, y2: 79, stroke: rimStroke, 'stroke-width': 2, 'stroke-linecap': 'round' }));
    } else if (iconType === 'pressure') {
      // Barometer dial with live rotating needle
      var pRatio = ok(val) ? Math.max(0, Math.min(1, val / 2000)) : 0;
      var cx = 50, cy = 48, r = 30;
      var pPolar = function (deg) { var rad = deg * Math.PI / 180; return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)]; };
      var pArc = function (d1, d2) {
        var a = pPolar(d1), b = pPolar(d2);
        return 'M' + a[0].toFixed(2) + ' ' + a[1].toFixed(2) + ' A' + r + ' ' + r + ' 0 ' + (d2 - d1 > 180 ? 1 : 0) + ' 1 ' + b[0].toFixed(2) + ' ' + b[1].toFixed(2);
      };
      var arcLen = 2 * Math.PI * r * (240 / 360);
      s.appendChild(svg('circle', { cx: cx, cy: cy, r: 34, fill: bgFill, stroke: rimStroke, 'stroke-width': 2 }));
      s.appendChild(svg('path', { d: pArc(150, 390), fill: 'none', stroke: '#1e2938', 'stroke-width': 6, 'stroke-linecap': 'round' }));
      if (pRatio > 0.005) {
        s.appendChild(svg('path', {
          d: pArc(150, 390), fill: 'none', stroke: col, 'stroke-width': 6, 'stroke-linecap': 'round',
          'stroke-dasharray': arcLen.toFixed(2), 'stroke-dashoffset': (arcLen * (1 - pRatio)).toFixed(2),
        }));
      }
      // Scale ticks
      for (var t = 0; t <= 4; t++) {
        var td = (150 + t * 60) * Math.PI / 180;
        s.appendChild(svg('line', {
          x1: (cx + 22 * Math.cos(td)).toFixed(1), y1: (cy + 22 * Math.sin(td)).toFixed(1),
          x2: (cx + 26 * Math.cos(td)).toFixed(1), y2: (cy + 26 * Math.sin(td)).toFixed(1),
          stroke: '#64748b', 'stroke-width': 1.5, 'stroke-linecap': 'round',
        }));
      }
      // Needle
      var nAng = (150 + pRatio * 240) * Math.PI / 180;
      s.appendChild(svg('line', {
        x1: cx, y1: cy,
        x2: (cx + 21 * Math.cos(nAng)).toFixed(2), y2: (cy + 21 * Math.sin(nAng)).toFixed(2),
        stroke: '#ffffff', 'stroke-width': 2.4, 'stroke-linecap': 'round',
      }));
      s.appendChild(svg('circle', { cx: cx, cy: cy, r: 4, fill: col }));
      var pLbl = svg('text', { x: 50, y: 73, 'text-anchor': 'middle', fill: '#8ea2bc', 'font-size': '8.5', 'font-weight': '700', 'font-family': 'monospace' });
      pLbl.textContent = 'ATM';
      s.appendChild(pLbl);
    } else if (iconType === 'temp') {
      // Thermometer filling from -100C to +100C
      var tRatio = ok(val) ? Math.max(0.08, Math.min(1, (val + 100) / 200)) : 0.35;
      s.appendChild(svg('rect', { x: 43, y: 10, width: 14, height: 52, rx: 7, fill: bgFill, stroke: rimStroke, 'stroke-width': 2 }));
      s.appendChild(svg('circle', { cx: 50, cy: 66, r: 12, fill: bgFill, stroke: rimStroke, 'stroke-width': 2 }));
      s.appendChild(svg('circle', { cx: 50, cy: 66, r: 8.5, fill: col }));
      var tFillH = 42 * tRatio;
      s.appendChild(svg('rect', { x: 47, y: (58 - tFillH).toFixed(2), width: 6, height: (tFillH + 6).toFixed(2), rx: 3, fill: col }));
      // Tick marks along thermometer
      [20, 30, 40, 50].forEach(function (ty) {
        s.appendChild(svg('line', { x1: 59, y1: ty, x2: 64, y2: ty, stroke: '#64748b', 'stroke-width': 1.5, 'stroke-linecap': 'round' }));
      });
    } else {
      // Atmosphere lungs icon (breathable = glowing/breathing, hazardous = warning)
      var isOk = val === true;
      var isBad = val === false;
      var lCls = isOk ? 'sc-lungs-ok' : isBad ? 'sc-lungs-bad' : '';
      var g = svg('g', {}, lCls);
      g.appendChild(svg('path', { d: 'M50 14 V34 M50 28 L41 35 M50 28 L59 35', fill: 'none', stroke: col, 'stroke-width': 3.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
      g.appendChild(svg('path', {
        d: 'M43 30 C30 30, 20 42, 20 58 C20 67, 25 72, 32 72 C39 72, 43 67, 43 58 Z M57 30 C70 30, 80 42, 80 58 C80 67, 75 72, 68 72 C61 72, 57 67, 57 58 Z',
        fill: col, 'fill-opacity': isOk || isBad ? 0.85 : 0.25, stroke: col, 'stroke-width': 2,
      }));
      if (isBad) {
        g.appendChild(svg('line', { x1: 24, y1: 20, x2: 76, y2: 72, stroke: '#ff4d5e', 'stroke-width': 3.5, 'stroke-linecap': 'round' }));
      }
      s.appendChild(g);
    }
    return s;
  }
  window.sctEnvIconSvg = makeEnvIconSvg;

  function makeHeartbeatPill(bpm) {
    var hasBpm = ok(bpm) && bpm > 0;
    var zoneCol = !hasBpm ? '#56657a' : bpm > 140 ? '#ff4d5e' : bpm > 100 ? '#e2a43b' : '#ff4d6d';
    var pill = el('div', 'gg-mini-pill gg-hb-pill');
    var ico = svg('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' }, 'gg-hb-ico' + (hasBpm ? ' is-beating' : ''));
    ico.style.color = zoneCol;
    if (hasBpm) {
      var period = 60 / Math.max(30, Math.min(220, bpm));
      ico.style.animationDuration = period.toFixed(3) + 's';
      ico.style.animationDelay = '-' + (((performance.now() / 1000) % period)).toFixed(3) + 's';
    }
    ico.appendChild(svg('path', {
      d: 'M12 20.5s-8-4.9-8-11A4.5 4.5 0 0 1 12 6.8 4.5 4.5 0 0 1 20 9.5c0 6.1-8 11-8 11z',
      fill: 'currentColor',
    }));
    ico.appendChild(svg('path', {
      d: 'M6.5 11.5h2.7l1.3-2.5 2 5 1.3-2.5h3.7',
      fill: 'none', stroke: '#090d13', 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
    }));
    pill.appendChild(ico);

    var valWrap = el('span', 'gg-hb-read');
    valWrap.appendChild(el('span', 'cp-seg-val', hasBpm ? fmt(bpm, 0) : '–'));
    valWrap.appendChild(el('span', 'gg-hb-unit', 'BPM'));
    pill.appendChild(valWrap);
    return pill;
  }

  function makeArcDialSvg(numVal, maxV, col, unit, rawText) {
    var ratio = numVal !== null ? Math.max(0, Math.min(1, numVal / (maxV || 100))) : 0;
    var polar = function (deg) { var r = deg * Math.PI / 180; return [50 + 34 * Math.cos(r), 50 + 34 * Math.sin(r)]; };
    var arc = function (fDeg, tDeg) { var a = polar(fDeg), b = polar(tDeg); return 'M' + a[0].toFixed(2) + ' ' + a[1].toFixed(2) + ' A34 34 0 ' + (tDeg - fDeg > 180 ? 1 : 0) + ' 1 ' + b[0].toFixed(2) + ' ' + b[1].toFixed(2); };
    var arcLen = 2 * Math.PI * 34 * (270 / 360);
    var s = svg('svg', { viewBox: '0 0 100 84' }, 'sc-dial-svg');
    s.appendChild(svg('path', { d: arc(135, 405), fill: 'none', stroke: '#1e2938', 'stroke-width': 8, 'stroke-linecap': 'round' }));
    if (ratio > 0.005) s.appendChild(svg('path', { d: arc(135, 405), fill: 'none', stroke: col, 'stroke-width': 8, 'stroke-linecap': 'round', 'stroke-dasharray': arcLen.toFixed(2), 'stroke-dashoffset': (arcLen * (1 - ratio)).toFixed(2) }));
    var valTxt = svg('text', { x: 50, y: 53, 'text-anchor': 'middle', fill: '#ffffff', 'font-size': '16', 'font-weight': '700', 'font-family': 'monospace' });
    valTxt.textContent = numVal !== null ? fmt(numVal, numVal % 1 ? 1 : 0) : (rawText !== undefined ? String(rawText).slice(0, 8) : '–');
    s.appendChild(valTxt);
    if (unit) {
      var uTxt = svg('text', { x: 50, y: 69, 'text-anchor': 'middle', fill: '#8ea2bc', 'font-size': '9', 'font-family': 'monospace' });
      uTxt.textContent = unit;
      s.appendChild(uTxt);
    }
    return s;
  }
  function makeRingGaugeSvg(numVal, maxV, col, unit, rawText) {
    var ratio = numVal !== null ? Math.max(0, Math.min(1, numVal / (maxV || 100))) : 0;
    var r = 36, c = 2 * Math.PI * r;
    var s = svg('svg', { viewBox: '0 0 100 100' }, 'sc-dial-svg');
    s.appendChild(svg('circle', { cx: 50, cy: 50, r: r, fill: 'none', stroke: '#182230', 'stroke-width': 8 }));
    s.appendChild(svg('circle', { cx: 50, cy: 50, r: 28, fill: 'none', stroke: '#1f2d40', 'stroke-width': 1.5, 'stroke-dasharray': '2 4' }));
    if (ratio > 0.005) s.appendChild(svg('circle', { cx: 50, cy: 50, r: r, fill: 'none', stroke: col, 'stroke-width': 8, 'stroke-linecap': 'round', 'stroke-dasharray': c.toFixed(2), 'stroke-dashoffset': (c * (1 - ratio)).toFixed(2), transform: 'rotate(-90 50 50)' }));
    var valTxt = svg('text', { x: 50, y: unit ? 52 : 55, 'text-anchor': 'middle', fill: '#ffffff', 'font-size': '16', 'font-weight': '700', 'font-family': 'monospace' });
    valTxt.textContent = numVal !== null ? fmt(numVal, numVal % 1 ? 1 : 0) : (rawText !== undefined ? String(rawText).slice(0, 8) : '–');
    s.appendChild(valTxt);
    if (unit) {
      var uTxt = svg('text', { x: 50, y: 65, 'text-anchor': 'middle', fill: '#8ea2bc', 'font-size': '9', 'font-family': 'monospace' });
      uTxt.textContent = unit;
      s.appendChild(uTxt);
    }
    return s;
  }
  function makeSemiGaugeSvg(numVal, maxV, col, unit, rawText) {
    var ratio = numVal !== null ? Math.max(0, Math.min(1, numVal / (maxV || 100))) : 0;
    var r = 38, cx = 50, cy = 58;
    var polar = function (deg) { var rad = deg * Math.PI / 180; return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)]; };
    var p0 = polar(180), p1 = polar(360);
    var arcD = 'M' + p0[0].toFixed(2) + ' ' + p0[1].toFixed(2) + ' A' + r + ' ' + r + ' 0 0 1 ' + p1[0].toFixed(2) + ' ' + p1[1].toFixed(2);
    var semiLen = Math.PI * r;
    var s = svg('svg', { viewBox: '0 0 100 74' }, 'sc-dial-svg');
    s.appendChild(svg('path', { d: arcD, fill: 'none', stroke: '#1e2938', 'stroke-width': 8, 'stroke-linecap': 'round' }));
    if (ratio > 0.005) s.appendChild(svg('path', { d: arcD, fill: 'none', stroke: col, 'stroke-width': 8, 'stroke-linecap': 'round', 'stroke-dasharray': semiLen.toFixed(2), 'stroke-dashoffset': (semiLen * (1 - ratio)).toFixed(2) }));
    var ang = (180 + ratio * 180) * Math.PI / 180;
    var nx = cx + 29 * Math.cos(ang), ny = cy + 29 * Math.sin(ang);
    s.appendChild(svg('line', { x1: cx, y1: cy, x2: nx.toFixed(2), y2: ny.toFixed(2), stroke: '#ffffff', 'stroke-width': 2.2, 'stroke-linecap': 'round' }));
    s.appendChild(svg('circle', { cx: cx, cy: cy, r: 3.5, fill: col }));
    var valTxt = svg('text', { x: 50, y: 71, 'text-anchor': 'middle', fill: '#ffffff', 'font-size': '12', 'font-weight': '700', 'font-family': 'monospace' });
    valTxt.textContent = (numVal !== null ? fmt(numVal, numVal % 1 ? 1 : 0) : (rawText !== undefined ? String(rawText).slice(0, 8) : '–')) + (unit ? ' ' + unit : '');
    s.appendChild(valTxt);
    return s;
  }
  function makeProgressRow(label, numVal, maxV, unit, col) {
    var pct = numVal !== null ? Math.max(0, Math.min(100, (numVal / (maxV || 100)) * 100)) : 0;
    var wrap = el('div', 'gg-prog-wrap');
    var top = el('div', 'cp-seg-top');
    top.appendChild(el('span', 'cp-seg-lbl', label));
    top.appendChild(el('span', 'cp-seg-val', numVal !== null ? fmt(numVal, numVal % 1 ? 1 : 0) + (unit ? ' ' + unit : '') : '–'));
    var track = el('div', 'gg-prog-track');
    var fill = el('div', 'gg-prog-fill');
    fill.style.width = pct.toFixed(1) + '%';
    fill.style.background = col;
    track.appendChild(fill);
    wrap.appendChild(top); wrap.appendChild(track);
    return wrap;
  }
  function makeSegBar(label, numVal, maxV, unit, tone) {
    var pct = numVal !== null ? Math.max(0, Math.min(100, (numVal / (maxV || 100)) * 100)) : 0;
    var row = el('div', 'cp-seg-row');
    var top = el('div', 'cp-seg-top');
    top.appendChild(el('span', 'cp-seg-lbl', label));
    top.appendChild(el('span', 'cp-seg-val', numVal !== null ? fmt(numVal, numVal % 1 ? 1 : 0) + (unit ? ' ' + unit : '') : '–'));
    var segs = el('div', 'cp-segs');
    var filled = Math.round(pct / 5);
    for (var si = 0; si < 20; si++) segs.appendChild(el('div', 'cp-seg' + (si < filled ? (tone === 'red' ? ' red' : tone === 'amber' ? ' gold' : ' on') : '')));
    row.appendChild(top); row.appendChild(segs);
    return row;
  }
  function makeVerticalMeter(numVal, maxV, unit, col) {
    var pct = numVal !== null ? Math.max(0, Math.min(100, (numVal / (maxV || 100)) * 100)) : 0;
    var wrap = el('div', 'gg-vert-wrap');
    var track = el('div', 'gg-vert-track');
    var fill = el('div', 'gg-vert-fill');
    fill.style.height = pct.toFixed(1) + '%';
    fill.style.background = col;
    track.appendChild(fill);
    wrap.appendChild(track);
    wrap.appendChild(el('div', 'cp-seg-val', numVal !== null ? fmt(numVal, numVal % 1 ? 1 : 0) + (unit ? ' ' + unit : '') : '–'));
    return wrap;
  }
  function makeSparkline(uid, numVal, maxV, unit, col, rawText) {
    var pts = recordSpark(uid, numVal);
    var wrap = el('div', 'gg-spark-wrap');
    var top = el('div', 'cp-seg-top');
    top.appendChild(el('span', 'cp-seg-lbl', unit || 'TREND'));
    top.appendChild(el('span', 'cp-seg-val', numVal !== null ? fmt(numVal, numVal % 1 ? 1 : 0) + (unit ? ' ' + unit : '') : (rawText !== undefined ? String(rawText) : '–')));
    var s = svg('svg', { viewBox: '0 0 120 44', preserveAspectRatio: 'none' }, 'gg-spark-svg');
    if (pts.length >= 2) {
      var min = Math.min.apply(null, pts), max = Math.max.apply(null, pts);
      if (max - min < 1e-6) { min = 0; max = Math.max(maxV || 100, max || 1); }
      var coords = pts.map(function (v, idx) {
        var x = (idx / (pts.length - 1)) * 116 + 2;
        var y = 40 - ((v - min) / (max - min)) * 34;
        return x.toFixed(1) + ',' + y.toFixed(1);
      });
      s.appendChild(svg('polyline', { points: '2,42 ' + coords.join(' ') + ' 118,42', fill: col, 'fill-opacity': '0.14', stroke: 'none' }));
      s.appendChild(svg('polyline', { points: coords.join(' '), fill: 'none', stroke: col, 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    } else {
      s.appendChild(svg('line', { x1: 2, y1: 22, x2: 118, y2: 22, stroke: '#1f2d40', 'stroke-width': '1.5', 'stroke-dasharray': '3 3' }));
    }
    wrap.appendChild(top); wrap.appendChild(s);
    return wrap;
  }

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
    ['Weapons: Decoy', 'weapons.countermeasures.decoy', '', 50, 'readout'],
    ['Weapons: Noise', 'weapons.countermeasures.noise', '', 50, 'readout'],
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

  function cloneItems(items) {
    try {
      return JSON.parse(JSON.stringify(Array.isArray(items) ? items : [])).map(normalizeItem);
    } catch {
      return [];
    }
  }

  function getBuiltinLoadouts() {
    return [
      { id: 'builtin:default', name: 'Default', builtin: true, items: defaultLayout() },
      { id: 'builtin:flight', name: 'Flight Shard', builtin: true, items: flightShardLayout() },
      { id: 'builtin:foot', name: 'On-Foot Shard', builtin: true, items: onFootShardLayout() },
    ];
  }

  function loadSavedLoadouts() {
    try {
      var raw = JSON.parse(localStorage.getItem(LOADOUTS_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter(function (it) {
        return it && typeof it.id === 'string' && typeof it.name === 'string' && Array.isArray(it.items);
      }).map(function (it) {
        return {
          id: it.id,
          name: it.name,
          items: cloneItems(it.items),
          updatedAt: typeof it.updatedAt === 'number' ? it.updatedAt : Date.now(),
        };
      });
    } catch {
      return [];
    }
  }

  function saveSavedLoadouts(list) {
    try { localStorage.setItem(LOADOUTS_KEY, JSON.stringify(list)); } catch {}
  }

  var savedLoadouts = loadSavedLoadouts();

  function loadActiveLoadoutId(initialLayout) {
    try {
      var stored = localStorage.getItem(ACTIVE_LOADOUT_KEY);
      if (stored !== null) return stored;
    } catch {}
    if (JSON.stringify(initialLayout) === JSON.stringify(defaultLayout())) return 'builtin:default';
    return '';
  }

  function saveActiveLoadoutId(id) {
    try { localStorage.setItem(ACTIVE_LOADOUT_KEY, id || ''); } catch {}
  }

  function findLoadoutById(id) {
    if (!id) return null;
    var builtins = getBuiltinLoadouts();
    for (var i = 0; i < builtins.length; i++) {
      if (builtins[i].id === id) return builtins[i];
    }
    for (var j = 0; j < savedLoadouts.length; j++) {
      if (savedLoadouts[j].id === id) return savedLoadouts[j];
    }
    return null;
  }

  function loadLayout() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (Array.isArray(raw) && raw.length) return raw.map(normalizeItem);
    } catch {}
    return defaultLayout();
  }

  var layout = loadLayout();
  var activeLoadoutId = loadActiveLoadoutId(layout);
  if (activeLoadoutId && !findLoadoutById(activeLoadoutId)) {
    activeLoadoutId = '';
    saveActiveLoadoutId('');
  }

  function isLayoutModified() {
    var active = findLoadoutById(activeLoadoutId);
    if (!active) return true;
    return JSON.stringify(layout) !== JSON.stringify(active.items);
  }

  function saveLayout() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(layout)); } catch {}
    if (loadoutHost && loadoutUiMode === 'idle') buildLoadoutBar(loadoutHost);
  }

  function selectLoadout(id) {
    var target = findLoadoutById(id);
    if (!target) return false;
    pushUndo();
    layout = cloneItems(target.items);
    activeLoadoutId = target.id;
    selectedUid = null;
    loadoutUiMode = 'idle';
    loadoutNotice = '';
    saveActiveLoadoutId(activeLoadoutId);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(layout)); } catch {}
    draw(true);
    return true;
  }

  function saveNewLoadout(name) {
    var trimmed = String(name || '').trim().slice(0, 48);
    if (!trimmed) return null;
    var entry = {
      id: 'lo_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
      name: trimmed,
      items: cloneItems(layout),
      updatedAt: Date.now(),
    };
    savedLoadouts.push(entry);
    saveSavedLoadouts(savedLoadouts);
    activeLoadoutId = entry.id;
    saveActiveLoadoutId(activeLoadoutId);
    loadoutUiMode = 'idle';
    loadoutNotice = 'Saved';
    draw(true);
    return entry;
  }

  function overwriteActiveLoadout() {
    var active = findLoadoutById(activeLoadoutId);
    if (!active || active.builtin) return false;
    active.items = cloneItems(layout);
    active.updatedAt = Date.now();
    saveSavedLoadouts(savedLoadouts);
    loadoutUiMode = 'idle';
    loadoutNotice = 'Saved';
    if (loadoutHost) buildLoadoutBar(loadoutHost);
    return true;
  }

  function renameActiveLoadout(newName) {
    var trimmed = String(newName || '').trim().slice(0, 48);
    var active = findLoadoutById(activeLoadoutId);
    if (!trimmed || !active || active.builtin) return false;
    active.name = trimmed;
    active.updatedAt = Date.now();
    saveSavedLoadouts(savedLoadouts);
    loadoutUiMode = 'idle';
    loadoutNotice = 'Renamed';
    if (loadoutHost) buildLoadoutBar(loadoutHost);
    return true;
  }

  function deleteActiveLoadout() {
    var active = findLoadoutById(activeLoadoutId);
    if (!active || active.builtin) return false;
    savedLoadouts = savedLoadouts.filter(function (it) { return it.id !== active.id; });
    saveSavedLoadouts(savedLoadouts);
    activeLoadoutId = '';
    saveActiveLoadoutId('');
    loadoutUiMode = 'idle';
    loadoutNotice = 'Deleted';
    if (loadoutHost) buildLoadoutBar(loadoutHost);
    return true;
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

  function renderWidgetBody(widgetId, args, widgetStyle) {
    var st = args.state || {}, pl = args.player || {}, fl = args.flight || {};
    var actor = st.actor || {}, vit = actor.vitals || {}, env = actor.env || {};
    var sh = fl.ship || {}, f = sh.flight || {};
    var box = el('div', 'cp-body');
    var wStyle = widgetStyle || '';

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
      if (wStyle === 'list') {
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
      } else if (wStyle === 'bars') {
        var hpCol = ok(vit.health) && vit.health < 35 ? '#ff4d5e' : '#00e5a8';
        box.appendChild(makeProgressRow('HEALTH', ok(vit.health) ? vit.health : null, 100, '%', hpCol));
        box.appendChild(makeProgressRow('OXYGEN', ok(vit.oxygen) ? vit.oxygen : null, 100, '%', '#4da6ff'));
        box.appendChild(makeProgressRow('HUNGER', ok(vit.hunger) ? vit.hunger : null, 100, '%', '#e2a43b'));
        box.appendChild(makeProgressRow('THIRST', ok(vit.thirst) ? vit.thirst : null, 100, '%', '#00e5a8'));
        var vPillsB = el('div', 'gg-mini-pills');
        vPillsB.appendChild(makeHeartbeatPill(vit.heart_rate));
        var tempPillB = el('div', 'gg-mini-pill');
        tempPillB.appendChild(el('span', 'cp-env-k', 'TEMP'));
        tempPillB.appendChild(el('span', 'cp-seg-val', ok(vit.body_temp) ? fmt(vit.body_temp, 1) + ' °C' : '–'));
        vPillsB.appendChild(tempPillB);
        box.appendChild(vPillsB);
      } else {
        var vGrid = el('div', 'gg-dial-grid');
        var hpColD = !ok(vit.health) ? '#56657a' : vit.health < 30 ? '#ff4d5e' : vit.health < 55 ? '#e2a43b' : '#00e5a8';
        var o2ColD = !ok(vit.oxygen) ? '#56657a' : vit.oxygen < 30 ? '#ff4d5e' : vit.oxygen < 55 ? '#e2a43b' : '#38bdf8';
        var fdColD = !ok(vit.hunger) ? '#56657a' : vit.hunger < 30 ? '#ff4d5e' : vit.hunger < 55 ? '#f59e0b' : '#e2a43b';
        var wtColD = !ok(vit.thirst) ? '#56657a' : vit.thirst < 30 ? '#ff4d5e' : vit.thirst < 55 ? '#e2a43b' : '#38bdf8';
        [
          ['HEALTH', 'health', ok(vit.health) ? vit.health : null, hpColD],
          ['OXYGEN', 'oxygen', ok(vit.oxygen) ? vit.oxygen : null, o2ColD],
          ['HUNGER', 'hunger', ok(vit.hunger) ? vit.hunger : null, fdColD],
          ['THIRST', 'thirst', ok(vit.thirst) ? vit.thirst : null, wtColD],
        ].forEach(function (d) {
          var cell = el('div', 'gg-dial-cell');
          cell.appendChild(makeVitalFillSvg(d[1], d[2], 100, d[3]));
          var metaRow = el('div', 'gg-dial-meta');
          metaRow.appendChild(el('span', 'gg-dial-val', d[2] !== null ? fmt(d[2], 0) + '%' : '–'));
          metaRow.appendChild(el('span', 'gg-dial-lbl', d[0]));
          cell.appendChild(metaRow);
          vGrid.appendChild(cell);
        });
        box.appendChild(vGrid);
        var vPills = el('div', 'gg-mini-pills');
        vPills.appendChild(makeHeartbeatPill(vit.heart_rate));
        var tempPill = el('div', 'gg-mini-pill');
        tempPill.appendChild(el('span', 'cp-env-k', 'TEMP'));
        tempPill.appendChild(el('span', 'cp-seg-val', ok(vit.body_temp) ? fmt(vit.body_temp, 1) + '°C' : '–'));
        vPills.appendChild(tempPill);
        box.appendChild(vPills);
      }
    } else if (widgetId === 'env') {
      if (wStyle === 'list') {
        [
          ['GRAVITY', ok(env.gravity) ? fmt(env.gravity, 2) + ' G' : '–'],
          ['PRESSURE', ok(env.pressure) ? fmt(env.pressure * 1013.25, 0) + ' hPa' : '–'],
          ['EXT. TEMP', ok(env.outside_temp) ? fmt(env.outside_temp, 1) + ' °C' : '–'],
          ['RADIATION', ok(vit.radiation) ? fmt(vit.radiation, 2) + ' R/s' : '0.00 R/s'],
          ['ATMOSPHERE', env.breathable === undefined ? 'Unknown' : (env.breathable ? 'Breathable' : 'Hazardous')],
        ].forEach(function (r) {
          var row = el('div', 'cp-wpn-row');
          row.appendChild(el('span', 'cp-env-k', r[0]));
          row.appendChild(el('span', 'cp-seg-val', r[1]));
          box.appendChild(row);
        });
      } else {
        var gVal = ok(env.gravity) ? env.gravity : null;
        var gCol = !ok(gVal) ? '#56657a' : gVal > 2.5 ? '#ff4d5e' : gVal > 1.4 ? '#e2a43b' : gVal < 0.6 ? '#38bdf8' : '#4da6ff';
        var pHpa = ok(env.pressure) ? env.pressure * 1013.25 : null;
        var pCol = !ok(pHpa) ? '#56657a' : pHpa < 200 ? '#ff4d5e' : (pHpa < 600 || pHpa > 1500) ? '#e2a43b' : '#00e5a8';
        var tVal = ok(env.outside_temp) ? env.outside_temp : null;
        var tCol = !ok(tVal) ? '#56657a' : (tVal > 60 || tVal < -60) ? '#ff4d5e' : tVal > 35 ? '#e2a43b' : tVal < 0 ? '#38bdf8' : '#00e5a8';
        var aCol = env.breathable === false ? '#ff4d5e' : env.breathable === true ? '#00e5a8' : '#56657a';
        var aTxt = env.breathable === undefined ? '–' : (env.breathable ? 'OK' : 'HAZARD');

        var eDialGrid = el('div', 'gg-dial-grid');
        [
          ['GRAVITY', 'gravity', gVal, gCol, gVal !== null ? fmt(gVal, 2) + 'G' : '–'],
          ['PRESSURE', 'pressure', pHpa, pCol, pHpa !== null ? fmt(pHpa, 0) + ' hPa' : '–'],
          ['EXT TEMP', 'temp', tVal, tCol, tVal !== null ? fmt(tVal, 1) + '°C' : '–'],
          ['ATMO', 'atmo', env.breathable, aCol, aTxt],
        ].forEach(function (d) {
          var cell = el('div', 'gg-dial-cell');
          cell.appendChild(makeEnvIconSvg(d[1], d[2], d[3]));
          var metaRow = el('div', 'gg-dial-meta');
          metaRow.appendChild(el('span', 'gg-dial-val', d[4]));
          metaRow.appendChild(el('span', 'gg-dial-lbl', d[0]));
          cell.appendChild(metaRow);
          eDialGrid.appendChild(cell);
        });
        box.appendChild(eDialGrid);
        box.appendChild(makeProgressRow('RADIATION', ok(vit.radiation) ? vit.radiation : 0, 1.5, 'R/s', ok(vit.radiation) && vit.radiation > 0.5 ? '#ff4d5e' : '#e2a43b'));
      }
    } else if (widgetId === 'vehicle') {
      var scr = el('div', 'cp-ship-screen');
      scr.appendChild(el('div', 'cp-ship-title', sh.name || sh.class_name || 'NO VEHICLE'));
      scr.appendChild(el('div', 'cp-ship-sub', sh.manufacturer || sh.type || (ok(sh.hull) ? 'Active telemetry' : 'On foot / no ship')));
      box.appendChild(scr);
      if (wStyle === 'list') {
        [
          ['HULL', ok(sh.hull) ? fmt(sh.hull, 0) + '%' : '–'],
          ['SHIELDS', ok(sh.shields) ? fmt(sh.shields, 0) + '%' : '–'],
          ['SPEED', ok(f.speed) ? fmt(f.speed, 0) + ' m/s' : '–'],
          ['H2 FUEL', ok(f.fuelH2) ? fmt(f.fuelH2, 0) + '%' : '–'],
          ['Q FUEL', ok(f.fuelQT) ? fmt(f.fuelQT, 0) + '%' : '–'],
        ].forEach(function (r) {
          var row = el('div', 'cp-wpn-row');
          row.appendChild(el('span', 'cp-env-k', r[0]));
          row.appendChild(el('span', 'cp-seg-val', r[1]));
          box.appendChild(row);
        });
      } else {
        var shDials = el('div', 'gg-dial-grid');
        var hullCell = el('div', 'gg-dial-cell');
        hullCell.appendChild(makeArcDialSvg(ok(sh.hull) ? sh.hull : null, 100, ok(sh.hull) && sh.hull < 40 ? '#ff4d5e' : '#00e5a8', '%'));
        hullCell.appendChild(el('span', 'gg-dial-lbl', 'HULL'));
        var shdCell = el('div', 'gg-dial-cell');
        shdCell.appendChild(makeArcDialSvg(ok(sh.shields) ? sh.shields : null, 100, '#4da6ff', '%'));
        shdCell.appendChild(el('span', 'gg-dial-lbl', 'SHIELDS'));
        shDials.appendChild(hullCell); shDials.appendChild(shdCell);
        box.appendChild(shDials);
        var shPills = el('div', 'gg-stat-grid-3');
        [['SPEED', ok(f.speed) ? fmt(f.speed, 0) + ' m/s' : '–'], ['H2', ok(f.fuelH2) ? fmt(f.fuelH2, 0) + '%' : '–'], ['QT', ok(f.fuelQT) ? fmt(f.fuelQT, 0) + '%' : '–']].forEach(function (p) {
          var c = el('div', 'cp-stat-box'); c.appendChild(el('div', 'cp-stat-k', p[0])); c.appendChild(el('div', 'cp-stat-v', p[1])); shPills.appendChild(c);
        });
        box.appendChild(shPills);
      }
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
          var row = el('div', 'cp-wpn-row gg-org-row');
          var info = el('div', 'gg-org-info');
          var shipTxt = v.ship && (v.ship.name || v.ship.class) ? ' · ' + (v.ship.name || v.ship.class) : '';
          info.appendChild(el('span', 'cp-wpn-name', m.name + shipTxt));
          if (v.location) {
            var locParts = String(v.location).split(/\s*(?:›|>)\s*/).filter(Boolean);
            var shortLoc = locParts[2] || locParts[1] || locParts[0] || String(v.location);
            var locEl = el('span', 'gg-org-loc', shortLoc);
            locEl.title = String(v.location);
            info.appendChild(locEl);
          }
          row.appendChild(info);
          var hpVal = v.vitals && ok(v.vitals.health) ? Math.max(0, Math.min(100, v.vitals.health)) : null;
          if (hpVal !== null) {
            var hpWrap = el('div', 'gg-org-hp');
            var track = el('div', 'gg-org-bar');
            var fill = el('div', 'gg-org-bar-fill');
            fill.style.width = hpVal.toFixed(0) + '%';
            fill.style.background = hpVal < 30 ? '#ff4d5e' : hpVal < 60 ? '#e2a43b' : '#00e5a8';
            track.appendChild(fill);
            hpWrap.appendChild(track);
            hpWrap.appendChild(el('span', 'cp-seg-val' + (hpVal < 30 ? ' bad' : ''), fmt(hpVal, 0) + '%'));
            row.appendChild(hpWrap);
          } else {
            row.appendChild(el('span', 'cp-seg-val', 'Online'));
          }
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
      if (wStyle === 'list') {
        [['OUTPUT', ok(b.output) ? fmt(b.output, 0) + '%' : '–'], ['RESERVES', ok(b.reserves) ? fmt(b.reserves, 0) + '%' : '–'], ['ENGAGED', b.engaged ? 'YES' : 'NO'], ['CRITICAL', b.critical ? 'YES' : 'NO']].forEach(function (r) {
          var row = el('div', 'cp-wpn-row'); row.appendChild(el('span', 'cp-env-k', r[0])); row.appendChild(el('span', 'cp-seg-val', r[1])); box.appendChild(row);
        });
      } else {
        var bGrid = el('div', 'gg-dial-grid');
        var outCell = el('div', 'gg-dial-cell');
        outCell.appendChild(makeArcDialSvg(ok(b.output) ? b.output : null, 100, b.engaged ? '#e2a43b' : '#4da6ff', '%'));
        outCell.appendChild(el('span', 'gg-dial-lbl', 'OUTPUT'));
        var resCell = el('div', 'gg-dial-cell');
        resCell.appendChild(makeArcDialSvg(ok(b.reserves) ? b.reserves : null, 100, b.critical ? '#ff4d5e' : '#00e5a8', '%'));
        resCell.appendChild(el('span', 'gg-dial-lbl', 'RESERVES'));
        bGrid.appendChild(outCell); bGrid.appendChild(resCell);
        box.appendChild(bGrid);
        var bPills = el('div', 'gg-mini-pills');
        var eng = el('div', 'gg-mini-pill'); eng.appendChild(el('span', 'cp-env-k', 'ENGAGED')); eng.appendChild(el('span', 'gg-badge' + (b.engaged ? ' warn' : ''), b.engaged ? 'ACTIVE' : 'IDLE'));
        var crt = el('div', 'gg-mini-pill'); crt.appendChild(el('span', 'cp-env-k', 'STATUS')); crt.appendChild(el('span', 'gg-badge' + (b.critical ? ' bad' : ' ok'), b.critical ? 'CRITICAL' : 'NOMINAL'));
        bPills.appendChild(eng); bPills.appendChild(crt);
        box.appendChild(bPills);
      }
    } else if (widgetId === 'fuel') {
      if (wStyle === 'list') {
        [['H2 FUEL', ok(f.fuelH2) ? fmt(f.fuelH2, 0) + '%' : '–'], ['QUANTUM FUEL', ok(f.fuelQT) ? fmt(f.fuelQT, 0) + '%' : '–']].forEach(function (r) {
          var row = el('div', 'cp-wpn-row'); row.appendChild(el('span', 'cp-env-k', r[0])); row.appendChild(el('span', 'cp-seg-val', r[1])); box.appendChild(row);
        });
      } else if (wStyle === 'dials') {
        var fGrid = el('div', 'gg-dial-grid');
        var h2c = el('div', 'gg-dial-cell'); h2c.appendChild(makeArcDialSvg(ok(f.fuelH2) ? f.fuelH2 : null, 100, ok(f.fuelH2) && f.fuelH2 < 20 ? '#ff4d5e' : '#00e5a8', '%')); h2c.appendChild(el('span', 'gg-dial-lbl', 'H2 FUEL'));
        var qtc = el('div', 'gg-dial-cell'); qtc.appendChild(makeArcDialSvg(ok(f.fuelQT) ? f.fuelQT : null, 100, ok(f.fuelQT) && f.fuelQT < 20 ? '#ff4d5e' : '#4da6ff', '%')); qtc.appendChild(el('span', 'gg-dial-lbl', 'QT FUEL'));
        fGrid.appendChild(h2c); fGrid.appendChild(qtc); box.appendChild(fGrid);
      } else {
        box.appendChild(makeSegBar('H2 FUEL', ok(f.fuelH2) ? f.fuelH2 : null, 100, '%', ok(f.fuelH2) && f.fuelH2 < 20 ? 'red' : 'cyan'));
        box.appendChild(makeSegBar('QUANTUM FUEL', ok(f.fuelQT) ? f.fuelQT : null, 100, '%', ok(f.fuelQT) && f.fuelQT < 20 ? 'red' : 'amber'));
      }
    } else if (widgetId === 'instruments') {
      if (wStyle === 'list') {
        [['HDG', ok(f.heading) ? fmt(f.heading, 1) + '°' : '–'], ['SPEED', ok(f.speed) ? fmt(f.speed, 0) + ' m/s' : '–'], ['ALT', ok(f.altitude) ? fmt(f.altitude, 0) + ' m' : '–'], ['R-ALT', ok(f.radarAltitude) ? fmt(f.radarAltitude, 0) + ' m' : '–'], ['VSI', ok(f.vspeed) ? fmt(f.vspeed, 1) + ' m/s' : '–'], ['G-FORCE', ok(f.gCurrent) ? fmt(f.gCurrent, 1) + ' G' : '–']].forEach(function (r) {
          var row = el('div', 'cp-wpn-row'); row.appendChild(el('span', 'cp-env-k', r[0])); row.appendChild(el('span', 'cp-seg-val', r[1])); box.appendChild(row);
        });
      } else {
        var iDials = el('div', 'gg-dial-grid');
        var spCell = el('div', 'gg-dial-cell'); spCell.appendChild(makeSemiGaugeSvg(ok(f.speed) ? f.speed : null, 1500, '#00e5a8', 'm/s')); spCell.appendChild(el('span', 'gg-dial-lbl', 'SPEED'));
        var gfCell = el('div', 'gg-dial-cell'); gfCell.appendChild(makeSemiGaugeSvg(ok(f.gCurrent) ? Math.abs(f.gCurrent) : null, 12, ok(f.gCurrent) && Math.abs(f.gCurrent) > 6 ? '#ff4d5e' : '#e2a43b', 'G')); gfCell.appendChild(el('span', 'gg-dial-lbl', 'G-FORCE'));
        iDials.appendChild(spCell); iDials.appendChild(gfCell);
        box.appendChild(iDials);
        var iStats = el('div', 'gg-stat-grid-2');
        [['HDG', ok(f.heading) ? fmt(f.heading, 1) + '°' : '–'], ['ALT', ok(f.altitude) ? fmt(f.altitude, 0) + ' m' : '–'], ['R-ALT', ok(f.radarAltitude) ? fmt(f.radarAltitude, 0) + ' m' : '–'], ['VSI', ok(f.vspeed) ? fmt(f.vspeed, 1) + ' m/s' : '–']].forEach(function (r) {
          var c = el('div', 'cp-stat-box'); c.appendChild(el('div', 'cp-stat-k', r[0])); c.appendChild(el('div', 'cp-stat-v', r[1])); iStats.appendChild(c);
        });
        box.appendChild(iStats);
      }
    } else if (widgetId === 'quantum') {
      var qt = sh.quantum || {};
      var qEta = window.sctDisplay && window.sctDisplay.fmtEta ? window.sctDisplay.fmtEta(qt.etaSeconds) : (ok(qt.etaSeconds) ? Math.floor(qt.etaSeconds / 60) + ':' + String(Math.ceil(qt.etaSeconds) % 60).padStart(2, '0') : '–');
      var qDist = window.sctDisplay && window.sctDisplay.fmtDist ? window.sctDisplay.fmtDist(qt.remainingDistanceM) : (ok(qt.remainingDistanceM) ? (qt.remainingDistanceM >= 1e9 ? fmt(qt.remainingDistanceM / 1e9, 2) + ' Mkm' : qt.remainingDistanceM >= 1000 ? fmt(qt.remainingDistanceM / 1000, 1) + ' km' : fmt(qt.remainingDistanceM, 0) + ' m') : '–');
      if (wStyle === 'list') {
        [['STATE', qt.state || 'OFF'], ['DESTINATION', qt.destination || '–'], ['SPOOL', ok(qt.spool) ? fmt(qt.spool, 0) + '%' : '–'], ['CALIBRATION', ok(qt.calibration) ? fmt(qt.calibration, 0) + '%' : '–'], ['DISTANCE', qDist], ['ETA', qEta]].forEach(function (r) {
          var row = el('div', 'cp-wpn-row'); row.appendChild(el('span', 'cp-env-k', r[0])); row.appendChild(el('span', 'cp-seg-val', r[1])); box.appendChild(row);
        });
      } else {
        var qHead = el('div', 'gg-status-row');
        qHead.appendChild(el('span', 'gg-qt-dest', qt.destination || 'No destination'));
        var qSt = String(qt.state || 'OFF').toUpperCase();
        var qCls = qSt === 'TRAVELING' || qSt === 'ACTIVE' || qSt === 'READY' ? ' ok' : qSt === 'OFF' || qSt === 'IDLE' ? '' : ' warn';
        qHead.appendChild(el('span', 'gg-badge' + qCls, qSt));
        box.appendChild(qHead);
        var qDials = el('div', 'gg-dial-grid');
        var spC = el('div', 'gg-dial-cell'); spC.appendChild(makeArcDialSvg(ok(qt.spool) ? qt.spool : null, 100, '#4da6ff', '%')); spC.appendChild(el('span', 'gg-dial-lbl', 'SPOOL'));
        var calC = el('div', 'gg-dial-cell'); calC.appendChild(makeArcDialSvg(ok(qt.calibration) ? qt.calibration : null, 100, '#00e5a8', '%')); calC.appendChild(el('span', 'gg-dial-lbl', 'CALIBRATION'));
        qDials.appendChild(spC); qDials.appendChild(calC);
        box.appendChild(qDials);
        var qStats = el('div', 'gg-stat-grid-2');
        [['DISTANCE', qDist], ['ETA', qEta]].forEach(function (r) {
          var c = el('div', 'cp-stat-box'); c.appendChild(el('div', 'cp-stat-k', r[0])); c.appendChild(el('div', 'cp-stat-v', r[1])); qStats.appendChild(c);
        });
        box.appendChild(qStats);
      }
    } else if (widgetId === 'force_feedback') {
      var ff = st.ff || {};
      [['PITCH RES', ff.ang_x_res], ['ROLL RES', ff.ang_y_res], ['YAW RES', ff.ang_z_res], ['GUNFIRE', ff.gunfire], ['SHAKER', ff.stick_shaker]].forEach(function (r) {
        box.appendChild(makeProgressRow(r[0], ok(r[1]) ? r[1] : 0, 1, '', '#4da6ff'));
      });
    } else if (widgetId === 'weapons') {
      var wpn = st.weapons || {}, flWpn = (fl && fl.weapons) || {}, cm = flWpn.countermeasures || wpn.countermeasures || sh.countermeasures || {};
      var decoyVal = ok(cm.decoy) ? cm.decoy : (ok(cm.decoys) ? cm.decoys : null);
      var noiseVal = ok(cm.noise) ? cm.noise : null;
      var wGrid = el('div', 'gg-stat-grid-3');
      [['PRESET', (flWpn.presetName || (wpn.preset !== undefined ? String(wpn.preset) : '0'))], ['DECOY', decoyVal !== null ? fmt(decoyVal, 0) : '–'], ['NOISE', noiseVal !== null ? fmt(noiseVal, 0) : '–']].forEach(function (r) {
        var c = el('div', 'cp-stat-box'); c.appendChild(el('div', 'cp-stat-k', r[0])); c.appendChild(el('div', 'cp-stat-v', r[1])); wGrid.appendChild(c);
      });
      box.appendChild(wGrid);
    } else if (widgetId === 'server') {
      var srv = pl.server || {}, ct = pl.contract || null;
      var fpsVal = ok(srv.fps) ? srv.fps : null;
      var fpsCol = fpsVal === null ? '#4da6ff' : fpsVal >= 20 ? '#00e5a8' : fpsVal >= 12 ? '#e2a43b' : '#ff4d5e';
      box.appendChild(makeProgressRow('SERVER FPS', fpsVal, 30, 'FPS', fpsCol));
      var srvRow = el('div', 'cp-wpn-row'); srvRow.appendChild(el('span', 'cp-env-k', 'SHARD')); srvRow.appendChild(el('span', 'cp-wpn-name', srv.shard_name || srv.shard_id || '–')); box.appendChild(srvRow);
      if (ct) {
        box.appendChild(makeProgressRow(ct.title || 'CONTRACT', ct.completed || 0, Math.max(1, ct.total || 1), '/' + (ct.total || 1), '#00e5a8'));
      } else {
        var ctRow = el('div', 'cp-wpn-row'); ctRow.appendChild(el('span', 'cp-env-k', 'CONTRACT')); ctRow.appendChild(el('span', 'cp-wpn-name', 'None')); box.appendChild(ctRow);
      }
    }
    return box;
  }

  function buildLoadoutBar(host) {
    if (!host) return;
    host.textContent = '';
    var bar = el('div', 'gg-loadout-bar');
    var left = el('div', 'gg-loadout-left');
    left.appendChild(el('span', 'gg-loadout-lbl', 'LOADOUT'));

    var sel = el('select', 'btn gg-loadout-select');
    sel.setAttribute('aria-label', 'Select dashboard loadout');
    if (!activeLoadoutId) {
      var customOpt = new Option('Custom (Unsaved)', '');
      customOpt.selected = true;
      sel.appendChild(customOpt);
    }
    if (savedLoadouts.length) {
      var savedGroup = document.createElement('optgroup');
      savedGroup.label = 'Saved Loadouts';
      savedLoadouts.forEach(function (lo) {
        var opt = new Option(lo.name, lo.id);
        if (lo.id === activeLoadoutId) opt.selected = true;
        savedGroup.appendChild(opt);
      });
      sel.appendChild(savedGroup);
    }
    var builtinGroup = document.createElement('optgroup');
    builtinGroup.label = 'Built-in Presets';
    getBuiltinLoadouts().forEach(function (lo) {
      var opt = new Option(lo.name, lo.id);
      if (lo.id === activeLoadoutId) opt.selected = true;
      builtinGroup.appendChild(opt);
    });
    sel.appendChild(builtinGroup);
    sel.addEventListener('change', function () {
      if (sel.value) selectLoadout(sel.value);
    });
    left.appendChild(sel);

    var active = findLoadoutById(activeLoadoutId);
    var modified = isLayoutModified();
    if (active && modified) {
      left.appendChild(el('span', 'gg-loadout-badge', 'MODIFIED'));
    }
    if (loadoutNotice) {
      left.appendChild(el('span', 'gg-loadout-note', loadoutNotice));
    }
    bar.appendChild(left);

    var right = el('div', 'gg-loadout-actions');
    if (loadoutUiMode === 'save-as' || loadoutUiMode === 'rename') {
      var isRename = loadoutUiMode === 'rename';
      var inp = el('input', 'gg-loadout-input');
      inp.type = 'text';
      inp.maxLength = 48;
      inp.placeholder = isRename ? 'New loadout name…' : 'Loadout name…';
      inp.value = isRename && active ? active.name : '';
      var submit = function () {
        var val = inp.value.trim();
        if (!val) { inp.focus(); return; }
        if (isRename) renameActiveLoadout(val);
        else saveNewLoadout(val);
      };
      inp.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') { e.preventDefault(); submit(); }
        else if (e.key === 'Escape') { e.preventDefault(); loadoutUiMode = 'idle'; buildLoadoutBar(host); }
      });
      var okBtn = el('button', 'btn small-btn primary', isRename ? 'Apply' : 'Save');
      okBtn.type = 'button';
      okBtn.addEventListener('click', submit);
      var cancelBtn = el('button', 'btn small-btn', 'Cancel');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', function () { loadoutUiMode = 'idle'; buildLoadoutBar(host); });
      right.appendChild(inp);
      right.appendChild(okBtn);
      right.appendChild(cancelBtn);
      setTimeout(function () { inp.focus(); inp.select(); }, 0);
    } else if (loadoutUiMode === 'delete-confirm' && active && !active.builtin) {
      right.appendChild(el('span', 'muted small', 'Delete "' + active.name + '"?'));
      var confirmDel = el('button', 'btn small-btn danger', 'Confirm');
      confirmDel.type = 'button';
      confirmDel.addEventListener('click', function () { deleteActiveLoadout(); });
      var cancelDel = el('button', 'btn small-btn', 'Cancel');
      cancelDel.type = 'button';
      cancelDel.addEventListener('click', function () { loadoutUiMode = 'idle'; buildLoadoutBar(host); });
      right.appendChild(confirmDel);
      right.appendChild(cancelDel);
    } else if (active && !active.builtin) {
      var saveBtn = el('button', 'btn small-btn' + (modified ? ' primary' : ''), 'Save');
      saveBtn.type = 'button';
      saveBtn.title = 'Overwrite "' + active.name + '" with current layout';
      saveBtn.addEventListener('click', function () { overwriteActiveLoadout(); });
      var saveAsBtn = el('button', 'btn small-btn', 'Save As…');
      saveAsBtn.type = 'button';
      saveAsBtn.addEventListener('click', function () { loadoutNotice = ''; loadoutUiMode = 'save-as'; buildLoadoutBar(host); });
      var renBtn = el('button', 'btn small-btn', 'Rename');
      renBtn.type = 'button';
      renBtn.addEventListener('click', function () { loadoutNotice = ''; loadoutUiMode = 'rename'; buildLoadoutBar(host); });
      var delBtn = el('button', 'btn small-btn danger', 'Delete');
      delBtn.type = 'button';
      delBtn.addEventListener('click', function () { loadoutNotice = ''; loadoutUiMode = 'delete-confirm'; buildLoadoutBar(host); });
      right.appendChild(saveBtn);
      right.appendChild(saveAsBtn);
      right.appendChild(renBtn);
      right.appendChild(delBtn);
    } else {
      var saveNewBtn = el('button', 'btn small-btn' + (modified ? ' primary' : ''), 'Save Loadout');
      saveNewBtn.type = 'button';
      saveNewBtn.addEventListener('click', function () { loadoutNotice = ''; loadoutUiMode = 'save-as'; buildLoadoutBar(host); });
      right.appendChild(saveNewBtn);
    }
    bar.appendChild(right);
    host.appendChild(bar);
  }

  function buildEditToolbar(root) {
    var bar = el('div', 'gg-toolbar');
    var left = el('div', 'row');
    left.appendChild(el('strong', 'gold', 'GAMEGLASS DESIGNER'));
    left.appendChild(el('span', 'muted small', 'Click palette items to add · Click any tile to inspect · Drag ⋮⋮ to snap (Alt = free) · Drag ↘ to resize.'));
    var right = el('div', 'row');
    [
      ['Default', function () { selectLoadout('builtin:default'); }],
      ['Flight Shard', function () { selectLoadout('builtin:flight'); }],
      ['On-Foot Shard', function () { selectLoadout('builtin:foot'); }],
      ['Clear', function () { pushUndo(); layout = []; selectedUid = null; saveLayout(); draw(true); }],
    ].forEach(function (t) {
      var b = el('button', 'btn small-btn', t[0]); b.type = 'button';
      b.addEventListener('click', function () { t[1](); });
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
      field('Display Style', selInp([
        ['dial', 'Arc Dial'],
        ['ring', 'Ring Gauge'],
        ['semi', 'Needle Gauge'],
        ['bar', 'Segmented Bar'],
        ['progress', 'Smooth Bar'],
        ['vertical', 'Vertical Meter'],
        ['spark', 'Trend Sparkline'],
        ['readout', 'Digital Readout'],
      ], item.style, function (v) { item.style = v; }));
      field('Unit', textInp(item.unit, function (v) { item.unit = v; }));
      var maxI = el('input'); maxI.type = 'number'; maxI.value = String(item.max || 100);
      maxI.addEventListener('input', function () { item.max = Number(maxI.value) || 100; saveLayout(); draw(false); });
      field('Max Value', maxI);
      field('Color Tone', selInp([['cyan', 'Cyan'], ['amber', 'Amber'], ['red', 'Red'], ['cool', 'Blue']], item.tone, function (v) { item.tone = v; }));
    } else {
      field('Widget', selInp(WIDGET_CATALOG.map(function (w) { return [w.id, w.title]; }), item.widgetId, function (v) { item.widgetId = v; item.widgetStyle = ''; }));
      var W_STYLES = {
        vitals: [['dials', 'Mini Dials'], ['bars', 'Progress Bars'], ['list', 'Compact List']],
        env: [['dials', 'Environment Gauges'], ['list', 'Compact List']],
        vehicle: [['dials', 'Hull & Shield Dials'], ['list', 'Compact List']],
        quantum: [['dials', 'Spool & Cal Dials'], ['list', 'Compact List']],
        boost: [['dials', 'Output & Reserve Dials'], ['list', 'Compact List']],
        fuel: [['bars', 'Segmented Bars'], ['dials', 'Fuel Dials'], ['list', 'Compact List']],
        instruments: [['dials', 'Speed & G Gauges'], ['list', 'Compact List']],
      };
      if (W_STYLES[item.widgetId]) {
        field('Display Style', selInp(W_STYLES[item.widgetId], item.widgetStyle || W_STYLES[item.widgetId][0][0], function (v) { item.widgetStyle = v; }));
      }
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
  var loadoutHost = null, editHost = null, studioHost = null, paletteHost = null, gridHost = null, inspectorHost = null;

  function ensureHosts(root) {
    if (!editHost || editHost.parentNode !== root) {
      root.textContent = '';
      loadoutHost = el('div', 'gg-loadout-host');
      editHost = el('div', 'gg-edit-host');
      studioHost = el('div', 'gg-studio no-edit');
      paletteHost = el('aside', 'gg-palette'); paletteHost.hidden = true;
      gridHost = el('div', 'gg-grid-host');
      inspectorHost = el('aside', 'gg-inspector'); inspectorHost.hidden = true;
      studioHost.appendChild(paletteHost);
      studioHost.appendChild(gridHost);
      studioHost.appendChild(inspectorHost);
      root.appendChild(loadoutHost);
      root.appendChild(editHost);
      root.appendChild(studioHost);
      buildLoadoutBar(loadoutHost);
      if (typeof ResizeObserver !== 'undefined') {
        var roRaf = 0, lastRoW = 0, lastRoH = 0;
        var scEl = root.closest ? root.closest('.view-scroll') : null;
        var ro = new ResizeObserver(function () {
          if (moving || resizing || document.hidden || gridHost.clientWidth <= 0) return;
          var cw = gridHost.clientWidth;
          var ch = scEl ? scEl.clientHeight : 0;
          if (cw === lastRoW && ch === lastRoH) return;
          lastRoW = cw; lastRoH = ch;
          if (roRaf) return;
          roRaf = requestAnimationFrame(function () {
            roRaf = 0;
            if (!moving && !resizing && !document.hidden && gridHost.clientWidth > 0) draw(false);
          });
        });
        ro.observe(gridHost);
        if (scEl) ro.observe(scEl);
      }
    }
  }

  function snap(v) { return Math.round(v / 8) * 8; }

  function draw(rebuildToolbar) {
    var root = document.getElementById('dash-root');
    if (!root || document.hidden) return;
    ensureHosts(root);

    if (rebuildToolbar) {
      buildLoadoutBar(loadoutHost);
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
    var minX = Infinity, minY = Infinity, maxX = 0, maxY = 0;
    layout.forEach(function (item, idx) {
      normalizeItem(item, idx);
      if (item.x < minX) minX = item.x;
      if (item.y < minY) minY = item.y;
      if (item.x + item.w > maxX) maxX = item.x + item.w;
      if (item.y + item.h > maxY) maxY = item.y + item.h;
    });
    if (!layout.length) { minX = 0; minY = 0; }
    var offsetX = editMode ? 0 : minX;
    var offsetY = editMode ? 0 : minY;
    var designW = editMode ? Math.max(DESIGN_W, maxX + 8) : Math.max(DESIGN_W - 16, maxX - offsetX);
    var designH = editMode ? Math.max(400, maxY + 16) : Math.max(100, maxY - offsetY);
    var scaleX = availW > 80 ? (availW / designW) : 1;

    var viewEl = root.closest ? root.closest('.view') : null;
    var availH = 0;
    if (scroller && gridHost && scroller.getBoundingClientRect && gridHost.getBoundingClientRect) {
      var scRect = scroller.getBoundingClientRect();
      var ghRect = gridHost.getBoundingClientRect();
      var viewPadBot = (viewEl && typeof getComputedStyle === 'function') ? (parseFloat(getComputedStyle(viewEl).paddingBottom) || 0) : 0;
      availH = Math.max(0, scRect.bottom - ghRect.top - viewPadBot - 2);
    } else {
      availH = Math.max(0, window.innerHeight - ((gridHost.getBoundingClientRect && gridHost.getBoundingClientRect().top) || 0) - 10);
    }
    var scaleY = (!editMode && designH > 0 && availH > 0) ? Math.max(0.45, Math.min(1.85, availH / designH)) : 1;
    var maxBottom = editMode ? Math.max(400, Math.round(designH)) : Math.max(80, Math.floor(designH * scaleY));
    var uiScale = Math.max(0.48, Math.min(1.35, Math.min(scaleX, scaleY)));
    if (canvas.style && canvas.style.setProperty) canvas.style.setProperty('--gg-s', uiScale.toFixed(3));

    layout.forEach(function (item, idx) {
      var wrap = el('div', 'gg-item' + (editMode && item.uid === selectedUid ? ' selected' : ''));
      var itemLeft = Math.round((item.x - offsetX) * scaleX);
      var itemTop = Math.round((item.y - offsetY) * scaleY);
      var itemW = Math.max(48, Math.round(item.w * scaleX));
      var itemH = Math.max(36, Math.round(item.h * scaleY));
      if (!editMode && itemTop + itemH > maxBottom) itemH = Math.max(36, maxBottom - itemTop);
      wrap.style.left = itemLeft + 'px';
      wrap.style.top = itemTop + 'px';
      wrap.style.width = itemW + 'px';
      wrap.style.height = itemH + 'px';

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
        var toneCol = toneColor(item.tone);
        var rCard = el('section', 'cp-card');
        var rHead = el('div', 'cp-head');
        rHead.appendChild(el('span', 'cp-title', item.label || item.path));
        rCard.appendChild(rHead);
        var rBody = el('div', 'cp-body');
        var maxV = item.max || 100;
        if (item.style === 'dial') {
          rBody.appendChild(makeArcDialSvg(numVal, maxV, toneCol, item.unit, rawVal));
        } else if (item.style === 'ring') {
          rBody.appendChild(makeRingGaugeSvg(numVal, maxV, toneCol, item.unit, rawVal));
        } else if (item.style === 'semi') {
          rBody.appendChild(makeSemiGaugeSvg(numVal, maxV, toneCol, item.unit, rawVal));
        } else if (item.style === 'bar') {
          rBody.appendChild(makeSegBar(item.unit || '', numVal, maxV, item.unit, item.tone));
        } else if (item.style === 'progress') {
          rBody.appendChild(makeProgressRow(item.unit || item.label || '', numVal, maxV, item.unit, toneCol));
        } else if (item.style === 'vertical') {
          rBody.appendChild(makeVerticalMeter(numVal, maxV, item.unit, toneCol));
        } else if (item.style === 'spark') {
          rBody.appendChild(makeSparkline(item.uid, numVal, maxV, item.unit, toneCol, rawVal));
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
        card.appendChild(renderWidgetBody(item.widgetId, lastRenderArgs, item.widgetStyle));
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
    if (!editMode) canvas.style.height = maxBottom + 'px';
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
    makeVitalIcon: makeVitalFillSvg,
    loadouts: {
      list: function () { return getBuiltinLoadouts().concat(savedLoadouts); },
      getActiveId: function () { return activeLoadoutId; },
      isModified: isLayoutModified,
      select: selectLoadout,
      saveNew: saveNewLoadout,
      overwrite: overwriteActiveLoadout,
      rename: renameActiveLoadout,
      remove: deleteActiveLoadout,
    },
  };
})();
