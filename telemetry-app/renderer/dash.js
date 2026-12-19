'use strict';
/**
 * Tactical Grid Dashboard (Option A).
 * Pure DOM/SVG/Canvas (createElement + textContent + CSSOM) so game data is never parsed as HTML
 * and everything stays compliant with the strict CSP (style-src 'self').
 * Keeps the ECG canvas mounted across 250 ms state updates so the waveform scrolls smoothly.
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
  var initials = function (n) {
    var s = String(n || '').replace(/[_-]+/g, ' ').trim();
    if (!s) return '?';
    var parts = s.split(/\s+/);
    return (parts.length > 1 ? parts[0][0] + parts[1][0] : s.slice(0, 2)).toUpperCase();
  };
  var tidy = function (s) {
    return String(s || '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
      .replace(/\b\w/g, function (c) { return c.toUpperCase(); });
  };
  var locoLabel = function (l) {
    var k = String(l || '').toUpperCase();
    if (k === 'ON_FOOT') return 'On foot';
    if (k === 'SEATED') return 'Seated';
    if (k === 'EVA') return 'EVA';
    return l ? tidy(l.toLowerCase()) : '';
  };

  /* ------------------------------------------------------------------ tones & zones */
  function vitalTone(pct) { return pct < 30 ? 'bad' : pct < 55 ? 'warn' : 'ok'; }
  function heartZone(bpm) {
    if (!ok(bpm)) return ['dim', 'No signal'];
    if (bpm < 50) return ['cool', 'Low'];
    if (bpm <= 100) return ['ok', 'Normal'];
    if (bpm <= 140) return ['warn', 'Elevated'];
    return ['bad', 'Critical'];
  }
  function bodyTempZone(t) {
    if (!ok(t)) return ['dim', ''];
    if (t < 33) return ['cool', 'Hypothermic'];
    if (t < 35.5) return ['cool', 'Chilly'];
    if (t <= 37.5) return ['ok', 'Normal'];
    if (t <= 39) return ['warn', 'Fever'];
    return ['bad', 'Dangerous'];
  }
  function intoxZone(lv) {
    if (!ok(lv)) return ['dim', '–'];
    if (lv <= 0) return ['ok', 'Sober'];
    if (lv <= 1) return ['warn', 'Mild'];
    if (lv <= 2) return ['warn', 'Intoxicated'];
    return ['bad', 'Overdosed'];
  }
  function radZone(r) {
    if (!ok(r)) return ['dim', ''];
    if (r <= 0.05) return ['ok', 'Clear'];
    if (r < 0.5) return ['warn', 'Trace'];
    if (r < 1.0) return ['warn', 'Elevated'];
    return ['bad', 'Dangerous'];
  }
  function extTempZone(t) {
    if (!ok(t)) return ['dim', ''];
    if (t <= -20) return ['cool', 'Freezing'];
    if (t < 5) return ['cool', 'Cold'];
    if (t <= 35) return ['ok', 'Comfortable'];
    if (t <= 60) return ['warn', 'Hot'];
    return ['bad', 'Scorching'];
  }
  function gravZone(g) {
    if (!ok(g)) return ['dim', ''];
    if (g < 0.1) return ['cool', 'Zero-G'];
    if (g < 0.7) return ['gold', 'Low G'];
    if (g <= 1.3) return ['ok', 'Standard'];
    return ['warn', 'High G'];
  }
  function pressZone(p) {
    if (!ok(p)) return ['dim', ''];
    if (p < 0.1) return ['bad', 'Vacuum'];
    if (p < 0.6) return ['warn', 'Thin'];
    if (p <= 1.4) return ['ok', 'Normal'];
    return ['warn', 'High'];
  }

  /* ------------------------------------------------------------------ arc dial */
  function polar(deg) { var r = deg * Math.PI / 180; return [50 + 38 * Math.cos(r), 50 + 38 * Math.sin(r)]; }
  function arc(from, to) {
    var a = polar(from), b = polar(to);
    return 'M' + a[0].toFixed(2) + ' ' + a[1].toFixed(2) + ' A38 38 0 ' + (to - from > 180 ? 1 : 0) + ' 1 ' + b[0].toFixed(2) + ' ' + b[1].toFixed(2);
  }
  var ARC_LEN = 2 * Math.PI * 38 * (270 / 360);

  function createDial(label) {
    var wrap = el('div', 'tg-dial tone-dim');
    var s = svg('svg', { viewBox: '0 0 100 86', role: 'img', 'aria-label': label }, 'tg-dial-svg');
    s.appendChild(svg('path', { d: arc(135, 405), fill: 'none', 'stroke-width': 8, 'stroke-linecap': 'round' }, 'tg-dial-track'));
    var fill = svg('path', { d: arc(135, 405), fill: 'none', 'stroke-width': 8, 'stroke-linecap': 'round', 'stroke-dasharray': ARC_LEN.toFixed(2), 'stroke-dashoffset': ARC_LEN.toFixed(2) }, 'tg-dial-fill');
    var numT = svg('text', { x: 50, y: 50, 'text-anchor': 'middle' }, 'tg-dial-num');
    numT.textContent = '–';
    var unitT = svg('text', { x: 50, y: 65, 'text-anchor': 'middle' }, 'tg-dial-unit');
    unitT.textContent = '%';
    s.appendChild(fill); s.appendChild(numT); s.appendChild(unitT);
    wrap.appendChild(s);
    wrap.appendChild(el('div', 'tg-dial-label', label));
    return {
      root: wrap,
      update: function (val) {
        if (!ok(val)) {
          wrap.className = 'tg-dial tone-dim';
          numT.textContent = '–';
          fill.setAttribute('stroke-dashoffset', ARC_LEN.toFixed(2));
          s.setAttribute('aria-label', label + ': unavailable');
          return;
        }
        var p = Math.max(0, Math.min(100, val));
        var tone = vitalTone(p);
        wrap.className = 'tg-dial tone-' + tone;
        numT.textContent = String(Math.round(p));
        fill.setAttribute('stroke-dashoffset', (ARC_LEN * (1 - p / 100)).toFixed(2));
        s.setAttribute('aria-label', label + ' ' + Math.round(p) + '%');
      }
    };
  }

  /* ------------------------------------------------------------------ meter bar */
  function createBar(label) {
    var root = el('div', 'tg-bar tone-dim');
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
      update: function (text, pct, tone) {
        root.className = 'tg-bar tone-' + (tone || 'dim');
        val.textContent = text;
        fill.style.width = Math.max(0, Math.min(100, pct || 0)).toFixed(1) + '%';
      }
    };
  }

  function createIntoxBar() {
    var root = el('div', 'tg-bar tone-dim');
    var head = el('div', 'tg-bar-head');
    head.appendChild(el('span', 'tg-bar-label', 'Intoxication'));
    var val = el('span', 'tg-bar-val', '–');
    head.appendChild(val);
    var segsWrap = el('div', 'tg-segs');
    var segs = [0, 1, 2].map(function () { var d = el('span', 'tg-seg'); segsWrap.appendChild(d); return d; });
    root.appendChild(head); root.appendChild(segsWrap);
    return {
      root: root,
      update: function (lv) {
        var z = intoxZone(lv);
        root.className = 'tg-bar tone-' + z[0];
        val.textContent = ok(lv) ? Math.max(0, Math.round(lv)) + '/3 · ' + z[1] : '–';
        for (var i = 0; i < 3; i++) {
          var on = ok(lv) && lv > i;
          segs[i].className = 'tg-seg' + (on ? (i === 2 ? ' on-bad' : ' on-warn') : '');
        }
      }
    };
  }

  /* ------------------------------------------------------------------ env tile */
  function createEnvTile(label, unit) {
    var root = el('div', 'tg-tile tone-dim');
    root.appendChild(el('div', 'tg-tile-l', label));
    var row = el('div', 'tg-tile-v');
    var numEl = el('span', 'tg-tile-num', '–');
    row.appendChild(numEl);
    if (unit) row.appendChild(el('span', 'tg-tile-unit', unit));
    var sub = el('div', 'tg-tile-sub', '');
    root.appendChild(row); root.appendChild(sub);
    return {
      root: root,
      update: function (text, zone) {
        root.className = 'tg-tile tone-' + (zone[0] || 'dim');
        numEl.textContent = text;
        sub.textContent = zone[1] || '';
      }
    };
  }

  function createInfoField(label, span2) {
    var root = el('div', 'tg-info' + (span2 ? ' span2' : ''));
    root.appendChild(el('div', 'tg-info-l', label));
    var val = el('div', 'tg-info-v', '–');
    root.appendChild(val);
    return { root: root, val: val };
  }

  /* ------------------------------------------------------------------ ECG animation */
  var ecg = { canvas: null, bpm: 0, tone: 'dim', raf: 0, last: 0, phase: 0, hist: [], active: false };
  var TONE_HEX = { ok: '#3ddc84', warn: '#ffb020', bad: '#ff5252', cool: '#5ab0ff', gold: '#d4a73a', dim: '#5d6b7b' };
  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function ecgSample(phase) {
    if (phase > 0.08 && phase < 0.16) return -0.14 * Math.sin(((phase - 0.08) / 0.08) * Math.PI);
    if (phase >= 0.22 && phase < 0.25) return 0.18 * ((phase - 0.22) / 0.03);
    if (phase >= 0.25 && phase < 0.29) return -0.92 * Math.sin(((phase - 0.25) / 0.04) * Math.PI);
    if (phase >= 0.29 && phase < 0.33) return 0.32 * Math.sin(((phase - 0.29) / 0.04) * Math.PI);
    if (phase >= 0.44 && phase < 0.58) return -0.26 * Math.sin(((phase - 0.44) / 0.14) * Math.PI);
    return 0;
  }

  function drawEcgFrame(dt) {
    var c = ecg.canvas;
    if (!c) return;
    var rect = c.getBoundingClientRect();
    if (rect.width < 12 || rect.height < 12) return;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var w = Math.round(rect.width * dpr), h = Math.round(rect.height * dpr);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    var ctx = c.getContext('2d');
    var points = 96;
    if (ecg.hist.length !== points) ecg.hist = new Array(points).fill(0);

    if (ecg.bpm > 0 && !reduceMotion) {
      ecg.phase = (ecg.phase + dt * (ecg.bpm / 60)) % 1;
      ecg.hist.shift();
      ecg.hist.push(ecgSample(ecg.phase));
    } else if (ecg.bpm > 0) {
      for (var j = 0; j < points; j++) ecg.hist[j] = ecgSample((j / points * 2) % 1);
    } else {
      ecg.hist.shift();
      ecg.hist.push(0);
    }

    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(34, 48, 66, 0.7)';
    ctx.lineWidth = Math.max(1, dpr * 0.75);
    for (var y = h / 4; y < h; y += h / 4) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
    for (var x = w / 8; x < w; x += w / 8) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }

    var col = TONE_HEX[ecg.tone] || TONE_HEX.dim;
    ctx.strokeStyle = col;
    ctx.lineWidth = Math.max(1.6, dpr * 1.6);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    var mid = h * 0.56, amp = h * 0.40;
    for (var i = 0; i < points; i++) {
      var px = (i / (points - 1)) * w;
      var py = mid + ecg.hist[i] * amp;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke();

    var ly = mid + ecg.hist[points - 1] * amp;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(w - 2.5 * dpr, ly, 2.6 * dpr, 0, Math.PI * 2);
    ctx.fill();
  }

  function ecgLoop(now) {
    if (!ecg.active) { ecg.raf = 0; return; }
    var dash = document.getElementById('dash');
    var visible = dash && !dash.hidden && !document.hidden;
    var dt = ecg.last ? Math.min(0.05, (now - ecg.last) / 1000) : 0.016;
    ecg.last = now;
    if (visible) drawEcgFrame(dt);
    if (!reduceMotion) ecg.raf = requestAnimationFrame(ecgLoop);
    else ecg.raf = 0;
  }

  function ensureEcg() {
    ecg.active = true;
    if (reduceMotion) { drawEcgFrame(0); return; }
    if (!ecg.raf) { ecg.last = 0; ecg.raf = requestAnimationFrame(ecgLoop); }
  }
  function stopEcg() {
    ecg.active = false;
    if (ecg.raf) { cancelAnimationFrame(ecg.raf); ecg.raf = 0; }
  }

  /* ------------------------------------------------------------------ persistent DOM */
  var ui = null;

  function build(host) {
    var root = el('div', 'tg-wrap');

    // --- 1. Player Information Banner ---
    var pCard = el('section', 'card tg-player');
    var pTop = el('div', 'tg-p-top');
    var pId = el('div', 'tg-p-id');
    var avatar = el('div', 'tg-avatar', '?');
    var pTitle = el('div', 'tg-p-title');
    pTitle.appendChild(el('div', 'tg-eyebrow', 'Player Information'));
    var pName = el('div', 'tg-p-name', 'Pilot');
    pTitle.appendChild(pName);
    pId.appendChild(avatar); pId.appendChild(pTitle);

    var pRight = el('div', 'tg-p-right');
    var armBadge = el('span', 'tg-badge tone-dim');
    armBadge.appendChild(el('span', 'tg-bdot'));
    var armText = el('span', '', 'Armistice: –');
    armBadge.appendChild(armText);
    var uecBox = el('div', 'tg-uec');
    var uecVal = el('span', 'tg-uec-val', '–');
    uecBox.appendChild(uecVal);
    uecBox.appendChild(el('span', 'tg-uec-unit', ' aUEC'));
    pRight.appendChild(armBadge); pRight.appendChild(uecBox);
    pTop.appendChild(pId); pTop.appendChild(pRight);

    var pGrid = el('div', 'tg-p-grid');
    var fRole = createInfoField('Crew role');
    var fSeat = createInfoField('Seat name');
    var fCrime = createInfoField('Crime stat');
    var crimeWrap = el('div', 'tg-crime');
    var crimePips = [1, 2, 3, 4, 5].map(function () { var d = el('span', 'tg-pip'); crimeWrap.appendChild(d); return d; });
    var crimeTxt = el('span', 'tg-crime-txt', '–');
    crimeWrap.appendChild(crimeTxt);
    fCrime.val.textContent = '';
    fCrime.val.appendChild(crimeWrap);
    var fLoc = createInfoField('Location', true);
    var fJur = createInfoField('Jurisdiction');
    pGrid.appendChild(fRole.root); pGrid.appendChild(fSeat.root); pGrid.appendChild(fCrime.root);
    pGrid.appendChild(fLoc.root); pGrid.appendChild(fJur.root);
    pCard.appendChild(pTop); pCard.appendChild(pGrid);

    // --- 2. Main 2-column Row (Vitals + Environment) ---
    var mid = el('div', 'tg-mid');

    // Vitals Card
    var vCard = el('section', 'card tg-vitals');
    var vHead = el('div', 'tg-head');
    var vTitle = el('h3', '');
    if (window.TelUI && window.TelUI.ico) vTitle.appendChild(window.TelUI.ico('heart'));
    vTitle.appendChild(document.createTextNode('Vitals'));
    var vLoco = el('span', 'tg-chip', '');
    vHead.appendChild(vTitle); vHead.appendChild(vLoco);

    var dialsRow = el('div', 'tg-dials');
    var dHealth = createDial('Health');
    var dOxygen = createDial('Oxygen');
    var dHunger = createDial('Hunger');
    var dThirst = createDial('Thirst');
    dialsRow.appendChild(dHealth.root); dialsRow.appendChild(dOxygen.root);
    dialsRow.appendChild(dHunger.root); dialsRow.appendChild(dThirst.root);

    // ECG Heart Rate Monitor Box
    var hrBox = el('div', 'tg-ecg tone-dim');
    var hrHead = el('div', 'tg-ecg-head');
    var hrLabel = el('div', 'tg-ecg-label');
    hrLabel.appendChild(el('span', 'tg-ecg-dot'));
    hrLabel.appendChild(el('span', '', 'Heart Rate · ECG'));
    var hrBadge = el('span', 'tg-badge tone-dim', 'No signal');
    hrHead.appendChild(hrLabel); hrHead.appendChild(hrBadge);
    var hrBody = el('div', 'tg-ecg-body');
    var hrRead = el('div', 'tg-ecg-read');
    var hrNum = el('div', 'tg-ecg-bpm', '–');
    hrRead.appendChild(hrNum);
    hrRead.appendChild(el('div', 'tg-ecg-unit', 'BPM'));
    var hrCanvas = el('canvas', 'tg-ecg-canvas');
    ecg.canvas = hrCanvas;
    hrBody.appendChild(hrRead); hrBody.appendChild(hrCanvas);
    hrBox.appendChild(hrHead); hrBox.appendChild(hrBody);

    // Secondary Vitals Bars
    var vBars = el('div', 'tg-bars');
    var bBodyTemp = createBar('Body temp');
    var bIntox = createIntoxBar();
    var bRad = createBar('Radiation');
    vBars.appendChild(bBodyTemp.root); vBars.appendChild(bIntox.root); vBars.appendChild(bRad.root);

    vCard.appendChild(vHead); vCard.appendChild(dialsRow); vCard.appendChild(hrBox); vCard.appendChild(vBars);

    // Environment Card
    var eCard = el('section', 'card tg-env');
    var eHead = el('div', 'tg-head');
    var eTitle = el('h3', '');
    if (window.TelUI && window.TelUI.ico) eTitle.appendChild(window.TelUI.ico('thermo'));
    eTitle.appendChild(document.createTextNode('Environment'));
    eHead.appendChild(eTitle); eHead.appendChild(el('span', 'tg-sub', 'Local conditions'));

    var atmo = el('div', 'tg-atmo tone-dim');
    var atmoIco = el('div', 'tg-atmo-ico');
    var lungsSvg = svg('svg', { viewBox: '0 0 24 24', fill: 'none', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' });
    lungsSvg.appendChild(svg('path', { d: 'M12 3v7M12 10L9.5 12.5M12 10l2.5 2.5M9 10c-3.5-.5-6 3.5-5.5 7.5.3 2.5 2.2 3.5 3.8 2.5 1.5-.9 1.7-3.5 1.7-6zM15 10c3.5-.5 6 3.5 5.5 7.5-.3 2.5-2.2 3.5-3.8 2.5-1.5-.9-1.7-3.5-1.7-6z' }));
    atmoIco.appendChild(lungsSvg);
    var atmoTxt = el('div', 'tg-atmo-txt');
    atmoTxt.appendChild(el('div', 'tg-atmo-l', 'Atmosphere'));
    var atmoStatus = el('div', 'tg-atmo-v', 'Unknown');
    atmoTxt.appendChild(atmoStatus);
    atmo.appendChild(atmoIco); atmo.appendChild(atmoTxt);

    var eTiles = el('div', 'tg-tiles');
    var tGrav = createEnvTile('Gravity', 'G');
    var tPress = createEnvTile('Pressure', 'atm');
    var tExtTemp = createEnvTile('Outside temp', '°C');
    var tRad = createEnvTile('Radiation', '');
    eTiles.appendChild(tGrav.root); eTiles.appendChild(tPress.root);
    eTiles.appendChild(tExtTemp.root); eTiles.appendChild(tRad.root);

    var eFoot = el('div', 'tg-env-foot');
    var bAmbRad = createBar('Ambient radiation');
    eFoot.appendChild(bAmbRad.root);

    eCard.appendChild(eHead); eCard.appendChild(atmo); eCard.appendChild(eTiles); eCard.appendChild(eFoot);

    mid.appendChild(vCard); mid.appendChild(eCard);
    blocks = { player: pCard, dials: dialsRow, ecg: hrBox, vbars: vBars, atmo: atmo, tiles: eTiles, ambrad: eFoot };
    cards = { root: root, player: pCard, mid: mid, vitals: vCard, env: eCard, vParts: [dialsRow, hrBox, vBars], eParts: [atmo, eTiles, eFoot] };
    root.appendChild(pCard); root.appendChild(mid);

    host.textContent = '';
    host.appendChild(root);
    applyLayout();

    return {
      root: root, pCard: pCard, avatar: avatar, pName: pName, armBadge: armBadge, armText: armText,
      uecVal: uecVal, fRole: fRole, fSeat: fSeat, crimePips: crimePips, crimeTxt: crimeTxt,
      fLoc: fLoc, fJur: fJur,
      vCard: vCard, vLoco: vLoco,
      dHealth: dHealth, dOxygen: dOxygen, dHunger: dHunger, dThirst: dThirst,
      hrBox: hrBox, hrBadge: hrBadge, hrNum: hrNum,
      bBodyTemp: bBodyTemp, bIntox: bIntox, bRad: bRad,
      eCard: eCard, atmo: atmo, atmoStatus: atmoStatus,
      tGrav: tGrav, tPress: tPress, tExtTemp: tExtTemp, tRad: tRad, bAmbRad: bAmbRad
    };
  }

  function render(host, state, player) {
    if (!host) return;
    var a = (state && state.actor) || null;
    var p = player || {};
    var v = (a && a.vitals) || null;
    var e = (a && a.env) || null;
    var hasAny = !!(a || (player && Object.keys(player).length));

    if (!hasAny) {
      host.hidden = true;
      stopEcg();
      return;
    }
    host.hidden = false;
    if (!ui || ui.root.parentNode !== host) ui = build(host);

    // Player Information
    var name = p.player_name || '';
    ui.avatar.textContent = initials(name || (a && a.seat_role) || 'P');
    ui.pName.textContent = name || 'Unknown pilot';
    ui.uecVal.textContent = a && ok(a.uec) ? '¤ ' + fmt(a.uec, 0) : '–';

    if (typeof p.armistice === 'boolean') {
      ui.armBadge.className = 'tg-badge tone-' + (p.armistice ? 'ok' : 'bad');
      ui.armText.textContent = p.armistice ? 'Armistice' : 'Hostile / Open';
    } else {
      ui.armBadge.className = 'tg-badge tone-dim';
      ui.armText.textContent = 'Armistice: –';
    }

    ui.fRole.val.textContent = (a && a.seat_role) || '–';
    ui.fSeat.val.textContent = a && a.seat_name ? tidy(a.seat_name) : '–';
    ui.fSeat.val.title = (a && a.seat_name) || '';

    var cs = ok(p.crime_stat) ? Math.max(0, Math.min(5, Math.round(p.crime_stat))) : null;
    for (var i = 0; i < 5; i++) {
      ui.crimePips[i].className = 'tg-pip' + (cs !== null && i < cs ? ' on' : '');
    }
    ui.crimeTxt.className = 'tg-crime-txt ' + (cs === null ? 'tone-dim' : cs > 0 ? 'tone-bad' : 'tone-ok');
    ui.crimeTxt.textContent = cs === null ? '–' : cs === 0 ? 'Clean' : 'CS ' + cs;

    ui.fLoc.val.textContent = p.location || '–';
    ui.fLoc.val.title = p.location || '';
    ui.fJur.val.textContent = p.jurisdiction || '–';
    ui.fJur.val.title = p.jurisdiction || '';

    // Vitals
    var loco = a && a.loco ? locoLabel(a.loco) : '';
    ui.vLoco.textContent = loco;
    ui.vLoco.hidden = !loco;

    var vv = v || {};
    ui.dHealth.update(vv.health);
    ui.dOxygen.update(vv.oxygen);
    ui.dHunger.update(vv.hunger);
    ui.dThirst.update(vv.thirst);

    var bpm = vv.heart_rate;
    var hz = heartZone(bpm);
    ui.hrBox.className = 'tg-ecg tone-' + hz[0];
    ui.hrBadge.className = 'tg-badge tone-' + hz[0];
    ui.hrBadge.textContent = hz[1];
    ui.hrNum.textContent = ok(bpm) ? String(Math.round(bpm)) : '–';
    ecg.bpm = ok(bpm) && bpm > 0 ? bpm : 0;
    ecg.tone = hz[0];
    ensureEcg();

    var btz = bodyTempZone(vv.body_temp);
    var btPct = ok(vv.body_temp) ? ((vv.body_temp - 32) / (41 - 32)) * 100 : 0;
    ui.bBodyTemp.update(ok(vv.body_temp) ? fmt(vv.body_temp, 1) + ' °C' + (btz[1] ? ' · ' + btz[1] : '') : '–', btPct, btz[0]);

    ui.bIntox.update(vv.intox);

    var rad = ok(vv.radiation) ? vv.radiation : undefined;
    var rz = radZone(rad);
    ui.bRad.update(ok(rad) ? fmt(rad, 2) + (rz[1] ? ' · ' + rz[1] : '') : '–', ok(rad) ? (rad / 1.5) * 100 : 0, rz[0]);

    // Environment
    var ee = e || {};
    if (typeof ee.breathable === 'boolean') {
      ui.atmo.className = 'tg-atmo tone-' + (ee.breathable ? 'ok' : 'bad');
      ui.atmoStatus.textContent = ee.breathable ? 'Breathable · Helmet optional' : 'Hazardous · Helmet required';
    } else {
      ui.atmo.className = 'tg-atmo tone-dim';
      ui.atmoStatus.textContent = 'Atmosphere unknown';
    }

    ui.tGrav.update(ok(ee.gravity) ? fmt(ee.gravity, 2) : '–', gravZone(ee.gravity));
    ui.tPress.update(ok(ee.pressure) ? fmt(ee.pressure, 2) : '–', pressZone(ee.pressure));
    ui.tExtTemp.update(ok(ee.outside_temp) ? fmt(ee.outside_temp, 1) : '–', extTempZone(ee.outside_temp));
    ui.tRad.update(ok(rad) ? fmt(rad, 2) : '–', rz);
    ui.bAmbRad.update(ok(rad) ? fmt(rad, 2) + ' / 1.50' : '–', ok(rad) ? (rad / 1.5) * 100 : 0, rz[0]);
  }

  /* ------------------------------------------------------------------ customize */
  var KEY = 'sct.dash.v1';
  var BLOCK_LABELS = [['player', 'Player information'], ['dials', 'Health / oxygen / food / water dials'], ['ecg', 'Heart rate monitor'], ['vbars', 'Body temp, intoxication, radiation bars'],
    ['atmo', 'Atmosphere status'], ['tiles', 'Gravity, pressure and temperature tiles'], ['ambrad', 'Ambient radiation bar']];
  var OPTION_LABELS = [['playerBottom', 'Move player information to the bottom'], ['swap', 'Show Environment before Vitals'], ['compact', 'Compact spacing']];
  var DEFAULT_CFG = { player: true, dials: true, ecg: true, vbars: true, atmo: true, tiles: true, ambrad: true, playerBottom: false, swap: false, compact: false };
  var blocks = null, cards = null;
  function loadCfg() {
    var out = {}, k, raw = null;
    for (k in DEFAULT_CFG) out[k] = DEFAULT_CFG[k];
    try { raw = JSON.parse(window.localStorage.getItem(KEY) || 'null'); } catch (e) { raw = null; }
    if (raw && typeof raw === 'object') for (k in DEFAULT_CFG) if (typeof raw[k] === 'boolean') out[k] = raw[k];
    return out;
  }
  var cfg = loadCfg();
  function saveCfg() { try { window.localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* storage can be unavailable */ } }
  function applyLayout() {
    if (!blocks || !cards) return;
    for (var k in blocks) blocks[k].hidden = !cfg[k];
    cards.vitals.hidden = cards.vParts.every(function (n) { return n.hidden; });
    cards.env.hidden = cards.eParts.every(function (n) { return n.hidden; });
    cards.mid.classList.toggle('single', cards.vitals.hidden || cards.env.hidden);
    cards.player.style.order = cfg.playerBottom ? '2' : '0';
    cards.mid.style.order = '1';
    cards.vitals.style.order = cfg.swap ? '2' : '0';
    cards.root.classList.toggle('compact', cfg.compact);
  }
  function initCustomize() {
    var btn = document.getElementById('dash-custom'), panel = document.getElementById('dash-custom-panel'), boxes = document.getElementById('dash-custom-boxes'), reset = document.getElementById('dash-custom-reset');
    if (!btn || !panel || !boxes) return;
    function row(key, label) {
      var l = el('label', 'check'), c = el('input'); c.type = 'checkbox'; c.checked = !!cfg[key];
      c.addEventListener('change', function () { cfg[key] = c.checked; saveCfg(); applyLayout(); });
      l.appendChild(c); l.appendChild(document.createTextNode(label)); return l;
    }
    function fill() {
      boxes.textContent = '';
      BLOCK_LABELS.forEach(function (b) { boxes.appendChild(row(b[0], b[1])); });
      OPTION_LABELS.forEach(function (b) { boxes.appendChild(row(b[0], b[1])); });
    }
    fill();
    btn.addEventListener('click', function () { panel.hidden = !panel.hidden; btn.setAttribute('aria-expanded', String(!panel.hidden)); btn.textContent = panel.hidden ? 'Customize' : 'Done'; });
    reset.addEventListener('click', function () { for (var k in DEFAULT_CFG) cfg[k] = DEFAULT_CFG[k]; saveCfg(); applyLayout(); fill(); });
  }
  initCustomize();

  window.DashUI = { render: render, stop: stopEcg };
})();
