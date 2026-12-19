'use strict';
/**
 * Panels tab: pages of widgets the member lays out themselves (and built-in Flight / Combat / Survival pages to start from).
 * Live data comes from the raw telemetry frame. Layouts are saved on this PC through the main process, which validates them.
 * All DOM is built with createElement / textContent; positions are set through the CSS object model (the page's CSP forbids inline style attributes).
 * Buttons never fire in edit mode, and a game action only ever goes out from a person's click.
 */
(function () {
  var P = window.Panels, NS = 'http://www.w3.org/2000/svg';
  var ROW = 44, GAP = 6, POLL_MS = 200;
  var layout = null, editing = false, selected = null, frame = null, live = [], hist = {}, flags = {}, timer = null, saveTimer = null, actionNames = null, tab = false, connected = false;
  var $p = function (id) { return document.getElementById(id); };
  var mk = function (tag, cls, text) { return el(tag, cls, text); };
  function svg(tag, attrs, cls) { var e = document.createElementNS(NS, tag); for (var k in attrs) e.setAttribute(k, attrs[k]); if (cls) e.setAttribute('class', cls); return e; }
  var COLORS = ['gold', 'green', 'blue', 'red', 'amber', 'white'];
  var DEFAULT_SIZE = { bar: [3, 1], gauge: [2, 2], value: [3, 2], text: [3, 1], light: [2, 1], weapons: [4, 3], countermeasures: [3, 2], graph: [4, 2], button: [3, 1], label: [4, 1] };
  var MIN_SIZE = { bar: [2, 1], gauge: [2, 2], value: [2, 1], text: [2, 1], light: [1, 1], weapons: [3, 2], countermeasures: [2, 2], graph: [3, 2], button: [2, 1], label: [2, 1] };
  var DEFAULT_SRC = { bar: 'vehicle.state.health', gauge: 'vehicle.state.flight.instruments.speed', value: 'vehicle.state.flight.instruments.speed', text: 'vehicle.state.master_mode.mode', light: 'vehicle.state.flight.state.gear', graph: 'vehicle.state.flight.instruments.speed' };
  var TYPE_LABEL = { bar: 'Bar', gauge: 'Gauge', value: 'Number', text: 'Text', light: 'Light', weapons: 'Weapons', countermeasures: 'Countermeasures', graph: 'Graph', button: 'Button', label: 'Heading' };
  // which property fields each widget type shows
  var FIELDS = { bar: ['title', 'src', 'unit', 'min', 'max', 'dec', 'scale', 'color', 'warnLow', 'warnHigh', 'vertical', 'group'], gauge: ['title', 'src', 'unit', 'min', 'max', 'dec', 'scale', 'color', 'warnLow', 'warnHigh', 'group'], value: ['title', 'src', 'unit', 'dec', 'scale', 'color', 'warnLow', 'warnHigh', 'big', 'group'],
    text: ['title', 'src', 'color', 'group'], light: ['title', 'src', 'invert', 'group'], weapons: ['title', 'group'], countermeasures: ['title', 'group'], graph: ['title', 'src', 'unit', 'min', 'max', 'scale', 'win', 'color', 'group'], button: ['title', 'mode', 'action', 'hold', 'target', 'state', 'color', 'group'], label: ['title', 'color', 'big', 'group'] };

  var page = function () { return layout && layout.pages.find(function (p) { return p.id === layout.active; }) || (layout && layout.pages[0]); };
  var widgetOf = function (id) { var pg = page(); return pg && pg.widgets.find(function (w) { return w.id === id; }); };
  function say2(text, ok) { var m = $p('pn-msg'); m.textContent = text || ''; m.className = 'msg ' + (ok ? 'ok' : 'bad'); }
  function changed() { clearTimeout(saveTimer); saveTimer = setTimeout(function () { window.sct.layoutSave(layout).then(function (r) { if (!r.ok) say2('Could not save: ' + r.error, false); }); }, 400); }

  /* ------------------------------------------------------------ widgets */
  function colorOf(w) { return (w.opts && w.opts.color) || ''; }
  function warnClass(w, n) { var o = w.opts || {}; return n !== null && ((typeof o.warnLow === 'number' && n < o.warnLow) || (typeof o.warnHigh === 'number' && n > o.warnHigh)); }
  var BUILD = {
    bar: function (w) {
      var root = mk('div', 'pw-bar' + (w.opts.vertical ? ' v' : '')), head = mk('div', 'pw-row'), val = mk('span', 'pw-val'), track = mk('div', 'pw-track'), fill = mk('div', 'pw-fill');
      head.appendChild(mk('span', 'pw-title', w.title)); head.appendChild(val); track.appendChild(fill); root.appendChild(head); root.appendChild(track);
      return { el: root, upd: function (f) {
        var r = P.number(f, w), frac = r.n === null ? 0 : Math.max(0, Math.min(1, (r.n - r.min) / (r.max - r.min)));
        if (w.opts.vertical) fill.style.height = (frac * 100) + '%'; else fill.style.width = (frac * 100) + '%';
        val.textContent = r.n === null ? '–' : P.fmt(r.n, w.opts.dec) + (w.opts.unit ? ' ' + w.opts.unit : ''); root.classList.toggle('warn', warnClass(w, r.n));
      } };
    },
    gauge: function (w) {
      var root = mk('div', 'pw-gauge'), s = svg('svg', { viewBox: '0 0 100 62', preserveAspectRatio: 'xMidYMid meet' }), D = 'M10 54 A40 40 0 0 1 90 54';
      var bg = svg('path', { d: D, pathLength: '100', fill: 'none', 'stroke-width': '9', 'stroke-linecap': 'round' }, 'pw-arc-bg'), fg = svg('path', { d: D, pathLength: '100', fill: 'none', 'stroke-width': '9', 'stroke-linecap': 'round', 'stroke-dasharray': '0 100' }, 'pw-arc'), t = svg('text', { x: '50', y: '48', 'text-anchor': 'middle' }, 'pw-gtext');
      s.appendChild(bg); s.appendChild(fg); s.appendChild(t); root.appendChild(s); root.appendChild(mk('div', 'pw-title center', w.title));
      return { el: root, upd: function (f) {
        var r = P.number(f, w), frac = r.n === null ? 0 : Math.max(0, Math.min(1, (r.n - r.min) / (r.max - r.min)));
        fg.setAttribute('stroke-dasharray', (frac * 100).toFixed(1) + ' 100'); t.textContent = r.n === null ? '–' : P.fmt(r.n, w.opts.dec) + (w.opts.unit ? ' ' + w.opts.unit : ''); root.classList.toggle('warn', warnClass(w, r.n));
      } };
    },
    value: function (w) {
      var root = mk('div', 'pw-value' + (w.opts.big ? ' big' : '')), num = mk('div', 'pw-num'), unit = mk('span', 'pw-unit', w.opts.unit || '');
      root.appendChild(mk('div', 'pw-title', w.title)); var line = mk('div', 'pw-line'); line.appendChild(num); line.appendChild(unit); root.appendChild(line);
      return { el: root, upd: function (f) { var r = P.number(f, w); num.textContent = r.n === null ? '–' : P.fmt(r.n, w.opts.dec); root.classList.toggle('warn', warnClass(w, r.n)); } };
    },
    text: function (w) {
      var root = mk('div', 'pw-text'), t = mk('div', 'pw-txt'); root.appendChild(mk('div', 'pw-title', w.title)); root.appendChild(t);
      return { el: root, upd: function (f) { t.textContent = P.pretty(P.get(f, w.src), w.opts); } };
    },
    light: function (w) {
      var root = mk('div', 'pw-light'), dot = mk('span', 'pw-dot'), box = mk('span', 'pw-ltxt'), st = mk('span', 'pw-lstate');
      box.appendChild(mk('span', 'pw-title', w.title)); box.appendChild(st); root.appendChild(dot); root.appendChild(box);
      return { el: root, upd: function (f) {
        var v = P.get(f, w.src), c = P.stateColor(v, w.opts.invert); root.className = 'pw-light lt-' + c.color + (c.blink ? ' blink' : ''); st.textContent = typeof v === 'boolean' ? '' : P.pretty(v, w.opts);
      } };
    },
    weapons: function (w) {
      var root = mk('div', 'pw-weapons'), head = mk('div', 'pw-row'), preset = mk('span', 'pw-val'), list = mk('div', 'pw-wlist'); head.appendChild(mk('span', 'pw-title', w.title || 'Weapons')); head.appendChild(preset); root.appendChild(head); root.appendChild(list);
      var last = '';
      return { el: root, upd: function (f) {
        var ws = P.get(f, 'weapons.weapons'), key = JSON.stringify(ws) + P.get(f, 'weapons.preset_name'); if (key === last) return; last = key;
        preset.textContent = P.get(f, 'weapons.preset_name') || ''; list.textContent = '';
        if (!Array.isArray(ws) || !ws.length) { list.appendChild(mk('div', 'pw-empty', 'No weapons')); return; }
        ws.slice(0, 24).forEach(function (x) { var r = mk('div', 'pw-wrow'); r.appendChild(mk('span', 'pw-wname', String(x.name || 'Weapon'))); r.appendChild(mk('span', 'pw-wdot ' + (x.is_powered ? 'on' : ''), 'PWR')); r.appendChild(mk('span', 'pw-wdot ' + (x.ready_to_fire ? 'rdy' : ''), 'RDY')); list.appendChild(r); });
      } };
    },
    countermeasures: function (w) {
      var root = mk('div', 'pw-cm'), a = mk('div', 'pw-cmv'), b = mk('div', 'pw-cmv'), an = mk('div', 'pw-cmn'), bn = mk('div', 'pw-cmn');
      root.appendChild(mk('div', 'pw-title', w.title || 'Countermeasures')); var row = mk('div', 'pw-cmrow'), ca = mk('div'), cb = mk('div');
      ca.appendChild(an); ca.appendChild(mk('div', 'pw-sub', 'DECOY')); cb.appendChild(bn); cb.appendChild(mk('div', 'pw-sub', 'NOISE')); row.appendChild(ca); row.appendChild(cb); root.appendChild(row);
      return { el: root, upd: function (f) { var d = P.get(f, 'weapons.countermeasures[type=DECOY].amount'), n = P.get(f, 'weapons.countermeasures[type=NOISE].amount'); an.textContent = typeof d === 'number' ? d : '–'; bn.textContent = typeof n === 'number' ? n : '–'; an.classList.toggle('warn', d === 0); bn.classList.toggle('warn', n === 0); } };
    },
    graph: function (w) {
      var root = mk('div', 'pw-graph'), head = mk('div', 'pw-row'), val = mk('span', 'pw-val'), s = svg('svg', { viewBox: '0 0 100 40', preserveAspectRatio: 'none' }), line = svg('polyline', { fill: 'none', 'stroke-width': '1.6', 'vector-effect': 'non-scaling-stroke' }, 'pw-line-p');
      head.appendChild(mk('span', 'pw-title', w.title)); head.appendChild(val); s.appendChild(line); root.appendChild(head); root.appendChild(s);
      var maxPts = Math.max(10, Math.round((w.opts.win || 60) * 1000 / POLL_MS));
      return { el: root, upd: function (f) {
        var r = P.number(f, w), h = hist[w.id] || (hist[w.id] = []); if (r.n !== null) h.push(r.n); while (h.length > maxPts) h.shift();
        val.textContent = r.n === null ? '–' : P.fmt(r.n, w.opts.dec === undefined ? 1 : w.opts.dec) + (w.opts.unit ? ' ' + w.opts.unit : '');
        if (h.length < 2) { line.setAttribute('points', ''); return; }
        var lo = typeof w.opts.min === 'number' ? w.opts.min : Math.min.apply(null, h), hi = typeof w.opts.max === 'number' ? w.opts.max : Math.max.apply(null, h); if (hi - lo < 1e-9) hi = lo + 1;
        var pts = h.map(function (v, i) { return (i / (maxPts - 1) * 100).toFixed(1) + ',' + (38 - Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * 36).toFixed(1); }); line.setAttribute('points', pts.join(' '));
      } };
    },
    button: function (w) {
      var o = w.opts, b = mk('button', 'pw-btn', w.title || 'Button'); b.type = 'button'; var busy = false;
      b.addEventListener('click', function () {
        if (editing || busy) return;
        if (o.mode === 'group') { if (o.target) { flags[o.target] = flags[o.target] === false; applyVisibility(); } return; }
        if (o.mode === 'page') { var t = (o.target || '').toLowerCase(), pg = layout.pages.find(function (p) { return p.name.toLowerCase() === t || p.id === o.target; }); if (pg) { layout.active = pg.id; changed(); renderAll(); } return; }
        if (!o.action) return; busy = true;
        window.sct.gameTrigger(o.action, o.hold || 0).then(function (r) {
          var ok = r.status === 'ok'; b.classList.add(ok ? 'sent' : 'fail'); b.textContent = ok ? 'Sent' : (r.status === 'rate_limited' ? 'Too fast' : r.status === 'map_inactive' || r.status === 'filtered' ? 'Not now' : 'Failed'); b.title = r.message || '';
          setTimeout(function () { b.classList.remove('sent', 'fail'); b.textContent = w.title || 'Button'; b.title = ''; busy = false; }, 900);
        }).catch(function () { b.textContent = w.title || 'Button'; busy = false; });
      });
      return { el: b, upd: function (f) {
        var lit = false;
        if (o.mode === 'group') lit = !!o.target && flags[o.target] !== false; else if (o.mode === 'page') lit = false; else if (o.state) { var c = P.stateColor(P.get(f, o.state)); lit = c.color === 'green' || c.color === 'blue'; }
        b.classList.toggle('lit', lit);
      } };
    },
    label: function (w) { var r = mk('div', 'pw-label' + (w.opts.big ? ' big' : ''), w.title); return { el: r, upd: function () {} }; },
  };

  function applyVisibility() {
    live.forEach(function (l) { var g = l.w.opts.group; l.wrap.hidden = !editing && !!g && flags[g] === false; l.wrap.classList.toggle('grouped', editing && !!g); });
    live.forEach(function (l) { if (l.w.type === 'button' && l.w.opts.mode === 'group') l.upd(frame || {}); });
  }
  function place(wrap, w) { wrap.style.gridColumn = (w.x + 1) + ' / span ' + w.w; wrap.style.gridRow = (w.y + 1) + ' / span ' + w.h; }

  /* ------------------------------------------------------------ rendering */
  function renderAll() {
    renderPages(); renderCanvas(); renderProps(); $p('pn-editbar').hidden = !editing; $p('pn-edit').textContent = editing ? 'Done' : 'Edit layout'; $p('pn-edit').classList.toggle('primary', editing); syncTools();
  }
  function renderPages() {
    var nav = $p('pn-pages'); nav.textContent = '';
    layout.pages.forEach(function (p) {
      var b = mk('button', 'tab' + (p.id === layout.active ? ' active' : ''), p.name); b.type = 'button';
      b.addEventListener('click', function () { if (layout.active === p.id) return; layout.active = p.id; selected = null; changed(); renderAll(); }); nav.appendChild(b);
    });
  }
  function renderCanvas() {
    var cv = $p('pn-canvas'), pg = page(); cv.textContent = ''; live = []; cv.className = 'pn-canvas' + (editing ? ' editing' : '');
    if (!pg) return;
    cv.style.setProperty('--accent', pg.accent); cv.style.fontSize = pg.scale + 'rem';
    var rows = 6; pg.widgets.forEach(function (w) { rows = Math.max(rows, w.y + w.h); }); cv.style.minHeight = ((rows + (editing ? 3 : 0)) * (ROW + GAP)) + 'px';
    if (!pg.widgets.length) cv.appendChild(mk('div', 'pw-emptypage', editing ? 'Empty page. Add widgets from the bar above.' : 'This page is empty. Press “Edit layout” to add widgets.'));
    pg.widgets.forEach(function (w) {
      var b = BUILD[w.type]; if (!b) return; var inst = b(w), wrap = mk('div', 'pw pw-' + w.type + (colorOf(w) ? ' pc-' + colorOf(w) : '') + (w.id === selected ? ' sel' : '')); wrap.dataset.id = w.id; place(wrap, w);
      wrap.appendChild(inst.el);
      if (editing) { var rz = mk('span', 'rz'); rz.title = 'Drag to resize'; wrap.appendChild(rz); wrap.appendChild(mk('span', 'pw-tag', TYPE_LABEL[w.type] + (w.opts.group ? ' · group ' + w.opts.group : ''))); }
      cv.appendChild(wrap); live.push({ w: w, wrap: wrap, upd: inst.upd });
    });
    applyVisibility(); tick();
  }
  function tick() { var f = frame || {}; live.forEach(function (l) { try { l.upd(f); } catch (e) { /* a bad widget must never stop the others */ } }); }

  /* ------------------------------------------------------------ editing: drag, resize, add */
  function collides(pg, w) { return pg.widgets.some(function (o) { return o !== w && w.x < o.x + o.w && o.x < w.x + w.w && w.y < o.y + o.h && o.y < w.y + w.h; }); }
  function settle(pg, w) { var n = 0; while (collides(pg, w) && n++ < 400) w.y += 1; }
  function onPointerDown(e) {
    if (!editing) return; var wrap = e.target.closest('.pw'); if (!wrap) { if (selected) { selected = null; renderCanvas(); renderProps(); } return; }
    var w = widgetOf(wrap.dataset.id); if (!w) return; e.preventDefault();
    var resize = e.target.classList.contains('rz'), cv = $p('pn-canvas'), rect = cv.getBoundingClientRect(), cw = (rect.width + GAP) / P.COLS, ch = ROW + GAP, start = { x: e.clientX, y: e.clientY }, orig = { x: w.x, y: w.y, w: w.w, h: w.h };
    if (selected !== w.id) { selected = w.id; document.querySelectorAll('.pw.sel').forEach(function (n) { n.classList.remove('sel'); }); wrap.classList.add('sel'); renderProps(); }
    wrap.setPointerCapture(e.pointerId); wrap.classList.add('drag');
    var move = function (ev) {
      var dx = Math.round((ev.clientX - start.x) / cw), dy = Math.round((ev.clientY - start.y) / ch), min = MIN_SIZE[w.type] || [1, 1];
      if (resize) { w.w = Math.max(min[0], Math.min(P.COLS - orig.x, orig.w + dx)); w.h = Math.max(min[1], Math.min(30, orig.h + dy)); }
      else { w.x = Math.max(0, Math.min(P.COLS - orig.w, orig.x + dx)); w.y = Math.max(0, orig.y + dy); }
      place(wrap, w);
    };
    var up = function () {
      wrap.removeEventListener('pointermove', move); wrap.removeEventListener('pointerup', up); wrap.removeEventListener('pointercancel', up); wrap.classList.remove('drag');
      settle(page(), w); changed(); renderCanvas();
    };
    wrap.addEventListener('pointermove', move); wrap.addEventListener('pointerup', up); wrap.addEventListener('pointercancel', up);
  }
  function addWidget(type) {
    var pg = page(), size = DEFAULT_SIZE[type], src = DEFAULT_SRC[type] || '', y = 0; pg.widgets.forEach(function (w) { y = Math.max(y, w.y + w.h); });
    var opts = P.defaultsFor(src); if (type === 'button') opts = { mode: 'action', action: 'v_deploy_landing_system' };
    var w = { id: P.newId(), type: type, x: 0, y: y, w: size[0], h: size[1], title: type === 'button' ? 'Landing gear' : type === 'label' ? 'Heading' : (P.BY_PATH[src] ? P.BY_PATH[src].label : ''), src: src, opts: opts };
    pg.widgets.push(w); selected = w.id; changed(); renderCanvas(); renderProps();
    var n = document.querySelector('.pw[data-id="' + w.id + '"]'); if (n && n.scrollIntoView) n.scrollIntoView({ block: 'nearest' });
  }

  /* ------------------------------------------------------------ properties panel */
  function field(label, input) { var r = mk('label', 'pp-field'); r.appendChild(mk('span', 'pp-label', label)); r.appendChild(input); return r; }
  function numIn(w, key, ph) {
    var i = mk('input'); i.type = 'number'; i.step = 'any'; i.placeholder = ph || 'auto'; i.value = typeof w.opts[key] === 'number' ? w.opts[key] : '';
    i.addEventListener('input', function () { if (i.value === '' || !isFinite(Number(i.value))) delete w.opts[key]; else w.opts[key] = Number(i.value); changed(); renderCanvas(); }); return i;
  }
  function checkIn(w, key) { var i = mk('input'); i.type = 'checkbox'; i.checked = !!w.opts[key]; i.addEventListener('change', function () { if (i.checked) w.opts[key] = true; else delete w.opts[key]; changed(); renderCanvas(); }); return i; }
  function srcInput(w, key, applyDefaults) {
    var box = mk('div', 'pp-src'), sel = mk('select'), txt = mk('input'); txt.type = 'text'; txt.placeholder = 'telemetry path'; txt.spellcheck = false; txt.maxLength = 120;
    var cur = key === 'src' ? w.src : (w.opts[key] || ''); sel.appendChild(new Option(P.BY_PATH[cur] ? P.BY_PATH[cur].label : (cur ? 'Custom path' : (key === 'state' ? 'None' : 'Choose…')), '', true, true)); sel.options[0].disabled = key === 'src';
    if (key === 'state') sel.appendChild(new Option('None', '__none'));
    var groups = {}; P.CATALOG.forEach(function (e) { (groups[e.group] = groups[e.group] || []).push(e); });
    Object.keys(groups).forEach(function (g) { var og = document.createElement('optgroup'); og.label = g; groups[g].forEach(function (e) { og.appendChild(new Option(e.label, e.path)); }); sel.appendChild(og); });
    txt.value = cur;
    var set = function (path, fromSelect) {
      if (key === 'src') { w.src = path; if (fromSelect) { var e = P.BY_PATH[path]; if (e) { w.title = e.label; w.opts = Object.assign({}, w.opts, P.defaultsFor(path)); ['warnLow', 'warnHigh'].forEach(function (k) { if (!(P.defaultsFor(path))[k]) delete w.opts[k]; }); } } }
      else if (path) w.opts[key] = path; else delete w.opts[key];
      changed(); renderCanvas(); if (fromSelect) renderProps();
    };
    sel.addEventListener('change', function () { set(sel.value === '__none' ? '' : sel.value, true); });
    txt.addEventListener('change', function () { var v = txt.value.trim(); if (/^[A-Za-z0-9_.\[\]=\-]{0,120}$/.test(v)) set(v, false); else txt.value = cur; });
    box.appendChild(sel); box.appendChild(txt); return box;
  }
  function renderProps() {
    var box = $p('pn-props'), w = selected && widgetOf(selected); box.textContent = ''; box.hidden = !(editing && w); if (!editing || !w) return;
    box.appendChild(mk('h3', null, TYPE_LABEL[w.type]));
    FIELDS[w.type].forEach(function (k) {
      var o = w.opts, i;
      if (k === 'title') { i = mk('input'); i.type = 'text'; i.maxLength = 40; i.value = w.title; i.addEventListener('input', function () { w.title = i.value; changed(); renderCanvas(); }); box.appendChild(field('Title', i)); }
      else if (k === 'src') box.appendChild(field('Shows', srcInput(w, 'src')));
      else if (k === 'state') box.appendChild(field('Lit by (optional)', srcInput(w, 'state')));
      else if (k === 'unit') { i = mk('input'); i.type = 'text'; i.maxLength = 12; i.value = o.unit || ''; i.addEventListener('input', function () { if (i.value) o.unit = i.value; else delete o.unit; changed(); renderCanvas(); }); box.appendChild(field('Unit', i)); }
      else if (k === 'min') box.appendChild(field('Minimum', numIn(w, 'min')));
      else if (k === 'max') box.appendChild(field('Maximum', numIn(w, 'max')));
      else if (k === 'dec') box.appendChild(field('Decimals', numIn(w, 'dec', '1')));
      else if (k === 'scale') box.appendChild(field('Multiply by', numIn(w, 'scale', '1')));
      else if (k === 'warnLow') box.appendChild(field('Warn below', numIn(w, 'warnLow', 'off')));
      else if (k === 'warnHigh') box.appendChild(field('Warn above', numIn(w, 'warnHigh', 'off')));
      else if (k === 'win') box.appendChild(field('History (seconds)', numIn(w, 'win', '60')));
      else if (k === 'hold') box.appendChild(field('Hold (ms, 0 = tap)', numIn(w, 'hold', '0')));
      else if (k === 'vertical') box.appendChild(field('Vertical', checkIn(w, 'vertical')));
      else if (k === 'invert') box.appendChild(field('On = bad (red)', checkIn(w, 'invert')));
      else if (k === 'big') box.appendChild(field('Large text', checkIn(w, 'big')));
      else if (k === 'color') { i = mk('select'); i.appendChild(new Option('Page accent', '')); COLORS.forEach(function (c) { i.appendChild(new Option(c.charAt(0).toUpperCase() + c.slice(1), c)); }); i.value = o.color || ''; i.addEventListener('change', function () { if (i.value) o.color = i.value; else delete o.color; changed(); renderCanvas(); }); box.appendChild(field('Colour', i)); }
      else if (k === 'group') { i = mk('input'); i.type = 'text'; i.maxLength = 30; i.placeholder = 'always shown'; i.value = o.group || ''; i.addEventListener('change', function () { if (i.value.trim()) o.group = i.value.trim(); else delete o.group; changed(); renderCanvas(); }); box.appendChild(field('Show only when group is on', i)); }
      else if (k === 'mode') { i = mk('select'); [['action', 'Send a game action'], ['group', 'Show / hide a group'], ['page', 'Go to a page']].forEach(function (m) { i.appendChild(new Option(m[1], m[0])); }); i.value = o.mode || 'action'; i.addEventListener('change', function () { o.mode = i.value; changed(); renderCanvas(); renderProps(); }); box.appendChild(field('Button does', i)); }
      else if (k === 'action' && (o.mode || 'action') === 'action') {
        i = mk('input'); i.type = 'text'; i.maxLength = 100; i.value = o.action || ''; i.setAttribute('list', 'pn-actions'); i.spellcheck = false; i.placeholder = 'e.g. v_deploy_landing_system';
        i.addEventListener('change', function () { var v = i.value.trim(); if (/^[A-Za-z0-9_.\-]{1,100}$/.test(v)) o.action = v; else { delete o.action; i.value = ''; } changed(); renderCanvas(); }); box.appendChild(field('Game action', i)); loadActionNames();
      }
      else if (k === 'target' && o.mode === 'group') { i = mk('input'); i.type = 'text'; i.maxLength = 30; i.value = o.target || ''; i.placeholder = 'group name'; i.addEventListener('change', function () { o.target = i.value.trim(); changed(); renderCanvas(); }); box.appendChild(field('Group name', i)); }
      else if (k === 'target' && o.mode === 'page') { i = mk('select'); layout.pages.forEach(function (p) { i.appendChild(new Option(p.name, p.name)); }); i.value = o.target || layout.pages[0].name; if (!o.target) o.target = i.value; i.addEventListener('change', function () { o.target = i.value; changed(); }); box.appendChild(field('Page', i)); }
    });
    var del = mk('button', 'btn danger', 'Delete widget'); del.type = 'button'; del.addEventListener('click', function () { var pg = page(); pg.widgets = pg.widgets.filter(function (x) { return x.id !== w.id; }); selected = null; changed(); renderCanvas(); renderProps(); });
    var dup = mk('button', 'btn', 'Duplicate'); dup.type = 'button'; dup.addEventListener('click', function () { var pg = page(), c = JSON.parse(JSON.stringify(w)); c.id = P.newId(); c.y = w.y + w.h; settle(pg, c); pg.widgets.push(c); selected = c.id; changed(); renderCanvas(); renderProps(); });
    var row = mk('div', 'row'); row.appendChild(dup); row.appendChild(del); box.appendChild(row);
  }
  function loadActionNames() {
    if (actionNames !== null) return; actionNames = [];
    var dl = $p('pn-actions'); window.sct.gameActions().then(function (r) { if (r && r.ok) { actionNames = r.actions.map(function (a) { return a.action_name; }); dl.textContent = ''; actionNames.forEach(function (n) { dl.appendChild(new Option(n, n)); }); } else actionNames = null; }).catch(function () { actionNames = null; });
  }

  /* ------------------------------------------------------------ page tools */
  var delArmed = 0;
  function bindTools() {
    var pal = $p('pn-palette'); P.TYPES.forEach(function (t) { var b = mk('button', 'btn', '+ ' + TYPE_LABEL[t]); b.type = 'button'; b.addEventListener('click', function () { addWidget(t); }); pal.appendChild(b); });
    var tpl = $p('pn-tpl'); Object.keys(P.TEMPLATES).forEach(function (k) { tpl.appendChild(new Option(P.TEMPLATES[k].name, k)); });
    $p('pn-edit').addEventListener('click', function () { editing = !editing; selected = null; renderAll(); });
    $p('pn-canvas').addEventListener('pointerdown', onPointerDown);
    $p('pn-add').addEventListener('click', function () { if (layout.pages.length >= 20) return say2('That is the page limit (20).', false); var p = P.TEMPLATES[tpl.value].build(); layout.pages.push(p); layout.active = p.id; selected = null; changed(); renderAll(); });
    $p('pn-dup').addEventListener('click', function () { if (layout.pages.length >= 20) return say2('That is the page limit (20).', false); var c = JSON.parse(JSON.stringify(page())); c.id = P.newId(); c.name = (c.name + ' copy').slice(0, 30); c.widgets.forEach(function (w) { w.id = P.newId(); }); layout.pages.push(c); layout.active = c.id; changed(); renderAll(); });
    $p('pn-name').addEventListener('input', function () { var pg = page(); pg.name = $p('pn-name').value.slice(0, 30) || 'Page'; changed(); renderPages(); });
    $p('pn-accent').addEventListener('input', function () { var pg = page(); pg.accent = $p('pn-accent').value; $p('pn-canvas').style.setProperty('--accent', pg.accent); changed(); });
    $p('pn-scale').addEventListener('input', function () { var pg = page(); pg.scale = Number($p('pn-scale').value); $p('pn-canvas').style.fontSize = pg.scale + 'rem'; changed(); });
    $p('pn-del').addEventListener('click', function () {
      var b = $p('pn-del'); if (layout.pages.length <= 1) return say2('You need at least one page.', false);
      if (!delArmed) { delArmed = setTimeout(function () { delArmed = 0; b.textContent = 'Delete page'; }, 3000); b.textContent = 'Click again to delete'; return; }
      clearTimeout(delArmed); delArmed = 0; b.textContent = 'Delete page'; var id = layout.active; layout.pages = layout.pages.filter(function (p) { return p.id !== id; }); layout.active = layout.pages[0].id; selected = null; changed(); renderAll();
    });
    $p('pn-reset').addEventListener('click', function () { var b = $p('pn-reset'); if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Click again to reset'; setTimeout(function () { b.dataset.armed = ''; b.textContent = 'Reset all'; }, 3000); return; } b.dataset.armed = ''; b.textContent = 'Reset all'; layout = P.defaultLayout(); selected = null; flags = {}; changed(); renderAll(); say2('Restored the built-in pages.', true); });
    $p('pn-export').addEventListener('click', async function () { var r = await window.sct.layoutExport(layout); if (r.ok) say2('Exported to ' + r.file, true); else if (!r.canceled) say2(r.error, false); });
    $p('pn-import').addEventListener('click', async function () {
      var r = await window.sct.layoutImport(); if (!r.ok) { if (!r.canceled) say2(r.error, false); return; }
      var room = 20 - layout.pages.length, add = r.layout.pages.slice(0, Math.max(0, room)); add.forEach(function (p) { p.id = P.newId(); p.widgets.forEach(function (w) { w.id = P.newId(); }); layout.pages.push(p); });
      if (add.length) { layout.active = add[0].id; changed(); renderAll(); } say2(add.length ? 'Imported ' + add.length + ' page' + (add.length > 1 ? 's' : '') + (add.length < r.layout.pages.length ? ' (page limit reached)' : '') : 'No room: 20 pages is the limit.', !!add.length);
    });
  }
  function syncTools() { var pg = page(); if (!pg) return; $p('pn-name').value = pg.name; $p('pn-accent').value = pg.accent; $p('pn-scale').value = pg.scale; }

  /* ------------------------------------------------------------ live data */
  function poll() {
    window.sct.gameRaw().then(function (d) {
      connected = !!(d && d.connected && d.frame); frame = connected ? d.frame : null; var n = $p('pn-empty'); n.hidden = connected;
      if (!connected) n.textContent = (typeof lastGame !== 'undefined' && lastGame.game === 'auth') ? (lastGame.text || 'Enter the game telemetry passphrase in Setup.') : 'No telemetry yet. Start Star Citizen with Game Telemetry on and the passphrase saved in Setup. Widgets will fill in as data arrives.';
      tick();
    }).catch(function () { /* keep the last frame */ });
  }
  async function init() {
    if (layout) return; var r = await window.sct.layoutLoad();
    layout = r && r.ok && r.layout && r.layout.pages.length ? r.layout : P.defaultLayout(); if (r && r.ok === false) say2('Could not read your saved layout (' + r.error + '). Showing the built-in pages.', false);
    bindTools(); renderAll();
  }
  window.pnOpen = async function (open) {
    tab = open; clearInterval(timer); timer = null; if (!open) return; await init(); poll(); timer = setInterval(poll, POLL_MS);
  };
  window.pnLayout = function () { return layout; };
})();
