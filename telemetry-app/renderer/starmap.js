'use strict';
/**
 * Stellarock Fleet Atlas — Interactive 2.5D/3D Starmap for Stanton, Nyx, and Pyro.
 * Renders each star system's star, orbital rings, asteroid belts, planets, moons/stations,
 * and live (or simulated) org crew locations.
 */
(function () {
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  };

  // ---- Star System Definitions ----
  const SYSTEMS = {
    stanton: {
      id: 'stanton',
      name: 'STANTON',
      label: 'Stanton',
      star: { name: 'STANTON', color: '#ffd98e', glow: 'rgba(255, 196, 92, 0.55)', radius: 18 },
      belt: { name: 'AARON HALO', orbit: 0.56, width: 0.045, count: 420, color: 'rgba(155, 185, 210, 0.55)', labelAngle: 2.35 },
      bodies: [
        {
          id: 'hurston', name: 'Hurston', orbit: 0.30, angle: 0.85, radius: 10,
          color: '#b86b38', dark: '#3b1e0e', rim: 'rgba(235, 150, 90, 0.45)', style: 'rock',
          locations: ['Lorville', 'Everus Harbor', 'Arial', 'Aberdeen', 'Magda', 'Ita'],
        },
        {
          id: 'crusader', name: 'Crusader', orbit: 0.45, angle: 5.55, radius: 15,
          color: '#d2b494', dark: '#4c3828', rim: 'rgba(235, 200, 165, 0.45)', style: 'gas',
          locations: ['Orison', 'Seraphim Station', 'Cellin', 'Daymar', 'Yela'],
        },
        {
          id: 'arccorp', name: 'ArcCorp', orbit: 0.72, angle: 3.45, radius: 11,
          color: '#5a463d', dark: '#1a1311', rim: 'rgba(255, 155, 90, 0.35)', style: 'city',
          locations: ['Area18', 'Baijini Point', 'Lyria', 'Wala'],
        },
        {
          id: 'microtech', name: 'microTech', orbit: 0.90, angle: 5.15, radius: 10.5,
          color: '#9ee4fa', dark: '#274c5e', rim: 'rgba(140, 230, 255, 0.55)', style: 'ice',
          locations: ['New Babbage', 'Port Tressler', 'Calliope', 'Clio', 'Euterpe'],
        },
      ],
    },
    nyx: {
      id: 'nyx',
      name: 'NYX',
      label: 'Nyx',
      star: { name: 'NYX', color: '#ff9c4a', glow: 'rgba(255, 130, 55, 0.6)', radius: 16 },
      belt: { name: 'GLACIEM RING', orbit: 0.36, width: 0.035, count: 360, color: 'rgba(145, 205, 245, 0.55)', labelAngle: 5.2 },
      outerBelt: { name: 'KEEGER BELT', orbit: 0.88, width: 0.045, count: 400, color: 'rgba(175, 190, 205, 0.42)', labelAngle: 4.95 },
      bodies: [
        {
          id: 'nyx1', name: 'Nyx I', orbit: 0.19, angle: 5.55, radius: 9.5,
          color: '#b8b2a6', dark: '#242320', rim: 'rgba(220, 215, 200, 0.45)', style: 'rock',
          locations: ['Nyx I', "People's Service Station Delta"],
          aliases: ['Nyx I L1', 'PSS Delta'],
        },
        {
          id: 'levski', name: 'Levski', orbit: 0.36, angle: 3.95, radius: 7,
          color: '#7f8c96', dark: '#20262b', rim: 'rgba(165, 195, 215, 0.45)', style: 'rock',
          locations: ['Levski', 'Glaciem Ring', 'Transit Point Glaciem Alpha', 'Transit Point Glaciem Bravo', 'Transit Point Glaciem Charlie'],
        },
        {
          id: 'pyro_gateway', name: 'Pyro Gateway', orbit: 0.54, angle: 2.05, radius: 5.5,
          color: '#6ec4e8', dark: '#183442', rim: 'rgba(110, 210, 245, 0.5)', style: 'ice',
          locations: ['Pyro Gateway'],
          aliases: ['Jump Point (Pyro)'],
        },
        {
          id: 'stanton_gateway', name: 'Stanton Gateway', orbit: 0.54, angle: 4.10, radius: 5.5,
          color: '#6ec4e8', dark: '#183442', rim: 'rgba(110, 210, 245, 0.5)', style: 'ice',
          locations: ['Stanton Gateway'],
          aliases: ['Jump Point (Castra)'],
        },
        {
          id: 'pss_alpha', name: "People's Service Station Alpha", orbit: 0.88, angle: 3.45, radius: 5.5,
          color: '#59d494', dark: '#163826', rim: 'rgba(90, 225, 155, 0.5)', style: 'rock',
          locations: ["People's Service Station Alpha"],
          aliases: ['PSS Alpha', 'Keeger Alpha'],
        },
        {
          id: 'pss_lambda', name: "People's Service Station Lambda", orbit: 0.88, angle: 0.45, radius: 5.5,
          color: '#59d494', dark: '#163826', rim: 'rgba(90, 225, 155, 0.5)', style: 'rock',
          locations: ["People's Service Station Lambda"],
          aliases: ['PSS Lambda', 'Keeger Lambda'],
        },
        {
          id: 'pss_theta', name: "People's Service Station Theta", orbit: 0.88, angle: 5.55, radius: 5.5,
          color: '#59d494', dark: '#163826', rim: 'rgba(90, 225, 155, 0.5)', style: 'rock',
          locations: ["People's Service Station Theta"],
          aliases: ['PSS Theta', 'Keeger Theta'],
        },
      ],
    },
    pyro: {
      id: 'pyro',
      name: 'PYRO',
      label: 'Pyro',
      star: { name: 'PYRO', color: '#ff9b5e', glow: 'rgba(255, 105, 45, 0.6)', radius: 20 },
      belt: { name: 'AKIRO CLUSTER', orbit: 0.60, width: 0.04, count: 320, color: 'rgba(215, 145, 115, 0.5)', labelAngle: 2.5 },
      bodies: [
        {
          id: 'pyam_exhang', name: 'PYAM-EXHANG-0-1', orbit: 0.15, angle: 1.1, radius: 5,
          color: '#e0a94f', dark: '#3b290c', rim: 'rgba(245, 195, 95, 0.55)', style: 'rock',
          locations: ['PYAM-EXHANG-0-1'],
          aliases: ['PYAM Exec Hangar', 'Executive Hangar'],
        },
        {
          id: 'pyro1', name: 'Pyro I', orbit: 0.24, angle: 0.4, radius: 8,
          color: '#8e3d28', dark: '#2e1008', rim: 'rgba(255, 120, 70, 0.45)', style: 'rock',
          locations: ['Pyro I'],
        },
        {
          id: 'monox', name: 'Monox', orbit: 0.36, angle: 2.7, radius: 9.5,
          color: '#b88c4f', dark: '#3d2c15', rim: 'rgba(225, 175, 100, 0.4)', style: 'rock',
          locations: ['Monox'],
        },
        {
          id: 'checkmate', name: 'Checkmate', orbit: 0.36, angle: 2.1, radius: 5.5,
          color: '#6ec4e8', dark: '#183442', rim: 'rgba(110, 210, 245, 0.5)', style: 'ice',
          locations: ['Checkmate', 'Checkmate Station'],
        },
        {
          id: 'bloom', name: 'Bloom', orbit: 0.49, angle: 5.4, radius: 10.5,
          color: '#5a997d', dark: '#1b3328', rim: 'rgba(120, 210, 170, 0.45)', style: 'rock',
          locations: ['Orbituary', 'Bloom'],
        },
        {
          id: 'pyam_sup_3_4', name: 'PYAM-SUPVISR-3-4', orbit: 0.49, angle: 4.65, radius: 4.8,
          color: '#59d494', dark: '#163826', rim: 'rgba(90, 225, 155, 0.5)', style: 'rock',
          locations: ['PYAM-SUPVISR-3-4'],
        },
        {
          id: 'pyam_sup_3_5', name: 'PYAM-SUPVISR-3-5', orbit: 0.49, angle: 5.05, radius: 4.8,
          color: '#59d494', dark: '#163826', rim: 'rgba(90, 225, 155, 0.5)', style: 'rock',
          locations: ['PYAM-SUPVISR-3-5'],
        },
        {
          id: 'pyro4', name: 'Pyro IV', orbit: 0.68, angle: 1.5, radius: 8.5,
          color: '#7d6c63', dark: '#28211e', rim: 'rgba(180, 155, 145, 0.35)', style: 'rock',
          locations: ['Pyro IV'],
        },
        {
          id: 'pyro5', name: 'Pyro V', orbit: 0.79, angle: 4.1, radius: 14.5,
          color: '#c97e4f', dark: '#452614', rim: 'rgba(240, 155, 95, 0.45)', style: 'gas',
          locations: ['Gaslight', 'Ignis', 'Vatra', 'Adir', 'Fairo', 'Fuego', 'Vuur'],
        },
        {
          id: 'terminus', name: 'Terminus', orbit: 0.92, angle: 5.95, radius: 10,
          color: '#6d8599', dark: '#1f2933', rim: 'rgba(140, 185, 220, 0.45)', style: 'ice',
          locations: ['Ruin Station', 'Terminus'],
        },
      ],
    },
  };

  const SYSTEM_ORDER = ['nyx', 'stanton', 'pyro'];

  // ---- State ----
  let rootEl = null;
  let built = false;
  let isOpen = false;
  let rafId = 0;
  let bgCanvas = null;
  let bgW = 0;
  let bgH = 0;
  const textWidthCache = new Map();

  function requestRender() {
    if (!isOpen || rafId) return;
    rafId = window.requestAnimationFrame(renderFrame);
  }

  let activeSystem = 'stanton';
  let namedOnly = false;
  let focusBodyId = null;
  let hoverBodyId = null;
  let expandedBodies = { hurston: false, crusader: false, arccorp: false, microtech: false };

  // Camera state
  const cam = { yaw: 0, pitch: 0.44, zoom: 1.0, targetYaw: 0, targetPitch: 0.44, targetZoom: 1.0, panX: 0, panY: 0, targetPanX: 0, targetPanY: 0 };
  let dragging = false;
  let dragStart = { x: 0, y: 0, yaw: 0, pitch: 0, moved: false };
  let projectedBodies = [];

  // Live telemetry inputs
  let liveState = {
    player: null,
    orgRoster: null,
    prefs: null,
    onlineOnlyMode: false,
    connected: false,
    hasOrgAccess: true,
  };

  // Precomputed stars & belt particles (deterministic)
  function mulberry32(a) {
    return function () {
      let t = (a += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const STARFIELD = (() => {
    const rnd = mulberry32(1337);
    const out = [];
    for (let i = 0; i < 240; i++) {
      out.push({ x: rnd(), y: rnd(), r: 0.5 + rnd() * 1.2, a: 0.2 + rnd() * 0.65 });
    }
    return out;
  })();
  const BELT_PARTICLES = {};
  Object.keys(SYSTEMS).forEach((sid, idx) => {
    const sys = SYSTEMS[sid];
    const mkPts = (b, seedOffset) => {
      const rnd = mulberry32(9001 + idx * 77 + seedOffset);
      const pts = [];
      for (let i = 0; i < b.count; i++) {
        pts.push({
          a: rnd() * Math.PI * 2,
          dr: (rnd() - 0.5) * b.width * 2,
          sz: 0.7 + rnd() * 1.3,
          op: 0.35 + rnd() * 0.65,
        });
      }
      return pts;
    };
    if (sys.belt) BELT_PARTICLES[sid] = mkPts(sys.belt, 0);
    if (sys.outerBelt) BELT_PARTICLES[sid + '_outer'] = mkPts(sys.outerBelt, 313);
  });

  // ---- Location Matching Helpers ----
  function findSystemAndBody(text) {
    const low = String(text || '').toLowerCase();
    if (!low) return { sysId: '', bodyId: '' };
    for (const sid of Object.keys(SYSTEMS)) {
      const sys = SYSTEMS[sid];
      for (const b of sys.bodies) {
        if (low.includes(b.name.toLowerCase())) return { sysId: sid, bodyId: b.id };
        for (const loc of b.locations) {
          if (low.includes(loc.toLowerCase())) return { sysId: sid, bodyId: b.id };
        }
        if (Array.isArray(b.aliases)) {
          for (const al of b.aliases) {
            if (low.includes(al.toLowerCase())) return { sysId: sid, bodyId: b.id };
          }
        }
      }
      if (low.includes(sys.label.toLowerCase())) return { sysId: sid, bodyId: '' };
    }
    return { sysId: '', bodyId: '' };
  }

  function parseMemberLoc(v) {
    if (!v) return { sysId: '', bodyId: '', sublocation: '', raw: '' };
    const raw = (v.location || (v.crew && v.crew.location) || '').trim();
    const jur = (v.jurisdiction || (v.crew && v.crew.jurisdiction) || '').trim();
    const parts = raw ? raw.split(/\s*[›>\/]\s*/).filter(Boolean) : [];
    const sysName = (v.system || parts[0] || '').trim();
    const planetName = (v.planet || parts[1] || '').trim();
    const sub = (v.sublocation || (parts.length > 2 ? parts.slice(2).join(' / ') : (parts.length === 1 ? parts[0] : ''))).trim();

    let match = findSystemAndBody([sysName, planetName, sub, raw, jur].filter(Boolean).join(' '));
    if (!match.sysId && sysName) {
      const sl = sysName.toLowerCase();
      if (SYSTEMS[sl]) match.sysId = sl;
    }
    return {
      sysId: match.sysId,
      bodyId: match.bodyId,
      sublocation: sub || planetName || '',
      raw,
    };
  }

  function getActiveCrew() {
    const members = (liveState.orgRoster && Array.isArray(liveState.orgRoster.members)) ? liveState.orgRoster.members : [];
    const onlineOnly = liveState.onlineOnlyMode || !!(liveState.orgRoster && liveState.orgRoster.online_only);
    const list = [];
    const seenMe = new Set();

    members.forEach((m) => {
      if (!m) return;
      const v = m.view || {};
      const parsed = parseMemberLoc(v);
      const shipName = v.ship ? (v.ship.name || v.ship.class || 'In ship') : (v.crew && v.crew.loco ? 'On foot' : 'Area unavailable');
      if (m.me) seenMe.add(m.name);
      list.push({
        name: m.name || 'Pilot',
        system: parsed.sysId,
        body: parsed.bodyId,
        sublocation: parsed.sublocation,
        ship: parsed.sysId ? shipName : (onlineOnly ? 'Online' : 'Area unavailable'),
        me: !!m.me,
        unknown: !parsed.sysId,
      });
    });

    // Include local player if not already in org roster
    const p = liveState.player;
    if (p && (p.system || p.location || p.player_name) && !seenMe.size) {
      const parsed = parseMemberLoc(p);
      list.unshift({
        name: p.player_name || 'YOU',
        system: parsed.sysId,
        body: parsed.bodyId,
        sublocation: parsed.sublocation,
        ship: parsed.sysId ? 'Local telemetry' : 'Area unavailable',
        me: true,
        unknown: !parsed.sysId,
      });
    }
    return list;
  }

  // ---- DOM Building ----
  let refs = {};

  function buildUI() {
    if (built || !rootEl) return;
    built = true;
    rootEl.textContent = '';

    // Top bar inside Starmap
    const topbar = el('div', 'sm-topbar');
    const brand = el('div', 'sm-brand');
    brand.appendChild(el('span', 'sm-brand-title', 'FLEET ATLAS'));
    topbar.appendChild(brand);

    const sysTabs = el('div', 'sm-sys-tabs');
    sysTabs.setAttribute('role', 'tablist');
    SYSTEM_ORDER.forEach((sid) => {
      const b = el('button', 'sm-sys-tab' + (sid === activeSystem ? ' active' : ''), SYSTEMS[sid].label);
      b.type = 'button';
      b.dataset.sys = sid;
      b.addEventListener('click', () => selectSystem(sid));
      sysTabs.appendChild(b);
    });
    topbar.appendChild(sysTabs);

    const topRight = el('div', 'sm-top-right');
    const modePill = el('span', 'sm-pill sm-mode-btn', 'LIVE');
    const shareBadge = el('span', 'sm-pill sm-share-pill', 'CREW SHARING OFF');
    topRight.appendChild(modePill);
    topRight.appendChild(shareBadge);
    topbar.appendChild(topRight);

    // Main 2-column body (stage + right crew panel)
    const body = el('div', 'sm-body');

    // Center canvas stage
    const stage = el('div', 'sm-stage');
    const canvas = el('canvas', 'sm-canvas');
    stage.appendChild(canvas);

    // Right sidebar: Crew by Location
    const right = el('aside', 'sm-right');
    const crewHead = el('div', 'sm-crew-head');
    crewHead.appendChild(el('span', 'sm-crew-title', 'CREW BY LOCATION'));
    const crewBadge = el('span', 'sm-crew-badge', 'LIVE');
    crewHead.appendChild(crewBadge);
    right.appendChild(crewHead);

    const crewGroups = el('div', 'sm-crew-groups');
    right.appendChild(crewGroups);

    body.appendChild(stage);
    body.appendChild(right);

    // Bottom toolbar
    const foot = el('div', 'sm-foot');
    const footControls = el('div', 'sm-foot-controls');
    const btnRotate = el('button', 'sm-foot-btn', 'Rotate (Drag)');
    btnRotate.type = 'button';
    btnRotate.addEventListener('click', () => {
      cam.targetYaw += 0.45;
      requestRender();
    });
    const btnZoom = el('button', 'sm-foot-btn', 'Zoom (+)');
    btnZoom.type = 'button';
    btnZoom.addEventListener('click', () => {
      cam.targetZoom = Math.min(2.8, cam.targetZoom * 1.25);
      requestRender();
    });
    const btnReset = el('button', 'sm-foot-btn', 'Reset view');
    btnReset.type = 'button';
    btnReset.addEventListener('click', resetView);
    const btnSysView = el('button', 'sm-foot-btn sm-foot-btn-active', 'System view');
    btnSysView.type = 'button';
    btnSysView.addEventListener('click', () => {
      focusBodyId = null;
      cam.targetZoom = 1.0;
      cam.targetPanX = 0;
      cam.targetPanY = 0;
      refreshUI();
    });

    const namedLabel = el('label', 'sm-foot-check');
    const namedCheck = el('input');
    namedCheck.type = 'checkbox';
    namedCheck.checked = namedOnly;
    namedCheck.addEventListener('change', () => {
      namedOnly = namedCheck.checked;
      refreshUI();
    });
    namedLabel.appendChild(namedCheck);
    namedLabel.appendChild(el('span', '', 'Named location groups only'));

    footControls.appendChild(btnRotate);
    footControls.appendChild(btnZoom);
    footControls.appendChild(btnReset);
    footControls.appendChild(btnSysView);
    footControls.appendChild(namedLabel);

    const disclaimer = el('div', 'sm-foot-note', 'Illustrative orbits · Not to scale · Live shared crew locations');
    foot.appendChild(footControls);
    foot.appendChild(disclaimer);

    rootEl.appendChild(topbar);
    rootEl.appendChild(body);
    rootEl.appendChild(foot);

    refs = {
      sysTabs, modePill, shareBadge,
      canvas, stage, crewBadge, crewGroups,
      btnSysView, disclaimer,
    };

    bindCanvasEvents(canvas);
    refreshUI();
  }

  function resetView() {
    focusBodyId = null;
    cam.targetYaw = 0;
    cam.targetPitch = 0.44;
    cam.targetZoom = 1.0;
    cam.targetPanX = 0;
    cam.targetPanY = 0;
    refreshUI();
  }

  function selectSystem(sid) {
    if (!SYSTEMS[sid]) return;
    activeSystem = sid;
    focusBodyId = null;
    cam.targetZoom = 1.0;
    cam.targetPanX = 0;
    cam.targetPanY = 0;
    refreshUI();
  }

  function focusBody(bodyId) {
    focusBodyId = focusBodyId === bodyId ? null : bodyId;
    if (focusBodyId) {
      cam.targetZoom = Math.max(cam.targetZoom, 1.45);
    } else {
      cam.targetZoom = 1.0;
      cam.targetPanX = 0;
      cam.targetPanY = 0;
    }
    refreshUI();
  }

  function bindCanvasEvents(canvas) {
    canvas.addEventListener('mousedown', (e) => {
      dragging = true;
      dragStart = { x: e.clientX, y: e.clientY, yaw: cam.targetYaw, pitch: cam.targetPitch, moved: false };
    });
    window.addEventListener('mousemove', (e) => {
      if (dragging) {
        const dx = e.clientX - dragStart.x;
        const dy = e.clientY - dragStart.y;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) dragStart.moved = true;
        cam.targetYaw = dragStart.yaw + dx * 0.0065;
        cam.targetPitch = Math.max(0.14, Math.min(1.15, dragStart.pitch + dy * 0.0055));
        requestRender();
        return;
      }
      if (!isOpen) return;
      const rect = canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      let hit = null;
      for (const pb of projectedBodies) {
        const dist = Math.hypot(mx - pb.x, my - pb.y);
        if (dist <= Math.max(16, pb.r + 8)) {
          hit = pb.id;
          break;
        }
      }
      if (hit !== hoverBodyId) {
        hoverBodyId = hit;
        canvas.style.cursor = hit ? 'pointer' : 'grab';
        requestRender();
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (!dragging) return;
      const wasMoved = dragStart.moved;
      dragging = false;
      if (!wasMoved) {
        const rect = canvas.getBoundingClientRect();
        const mx = e.clientX - rect.left;
        const my = e.clientY - rect.top;
        let hitBody = null;
        for (const pb of projectedBodies) {
          if (Math.hypot(mx - pb.x, my - pb.y) <= Math.max(16, pb.r + 8)) {
            hitBody = pb.id;
            break;
          }
        }
        if (hitBody) {
          focusBody(hitBody);
        } else if (focusBodyId || cam.targetZoom > 1.01) {
          focusBodyId = null;
          cam.targetZoom = 1.0;
          cam.targetPanX = 0;
          cam.targetPanY = 0;
          refreshUI();
        }
      }
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      cam.targetZoom = Math.max(0.55, Math.min(2.8, cam.targetZoom * factor));
      requestRender();
    }, { passive: false });
    window.addEventListener('resize', () => {
      if (isOpen) requestRender();
    });
  }

  // ---- Refresh Sidebar & Header DOM ----
  function refreshUI() {
    if (!built) return;
    const crew = getActiveCrew();
    const sys = SYSTEMS[activeSystem];

    // System counts
    const sysCounts = { stanton: 0, nyx: 0, pyro: 0 };
    let unknownCount = 0;
    crew.forEach((c) => {
      if (c.unknown || !c.system) unknownCount++;
      else if (sysCounts[c.system] !== undefined) sysCounts[c.system]++;
    });

    // Top tabs (with crew count badges)
    refs.sysTabs.querySelectorAll('.sm-sys-tab').forEach((b) => {
      const sid = b.dataset.sys;
      const cnt = sysCounts[sid] || 0;
      b.classList.toggle('active', sid === activeSystem);
      b.textContent = cnt > 0 ? `${SYSTEMS[sid].label} (${cnt})` : SYSTEMS[sid].label;
    });

    // Mode & sharing pills
    refs.modePill.textContent = 'LIVE';
    const sharingOn = !liveState.onlineOnlyMode && !!(liveState.prefs && liveState.prefs.share_location);
    refs.shareBadge.textContent = sharingOn ? 'CREW SHARING ON' : 'CREW SHARING OFF';
    refs.shareBadge.classList.toggle('on', sharingOn);

    refs.crewBadge.textContent = 'LIVE';
    refs.btnSysView.classList.toggle('sm-foot-btn-active', !focusBodyId);
    refs.disclaimer.textContent = 'Illustrative orbits · Not to scale · Live shared crew locations';

    // Right: Crew grouped by location
    refs.crewGroups.textContent = '';
    const groups = new Map();
    crew.forEach((c) => {
      if (c.unknown || !c.system) {
        if (namedOnly) return;
        const key = 'UNKNOWN AREA';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(c);
        return;
      }
      if (c.system !== activeSystem) return;
      const bodyObj = sys.bodies.find((b) => b.id === c.body);
      const bName = bodyObj ? bodyObj.name.toUpperCase() : sys.name;
      const subName = c.sublocation ? c.sublocation.toUpperCase() : '';
      const key = subName && subName !== bName ? (bName + ' / ' + subName) : bName;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(c);
    });

    if (!groups.size) {
      refs.crewGroups.appendChild(el('div', 'sm-crew-empty', 'No crew currently tracked in ' + sys.label + '.'));
    } else {
      groups.forEach((members, title) => {
        const card = el('div', 'sm-crew-card');
        const head = el('div', 'sm-crew-card-h');
        head.appendChild(el('span', '', title));
        head.appendChild(el('span', 'sm-crew-card-cnt', String(members.length)));
        card.appendChild(head);
        members.forEach((m) => {
          const row = el('div', 'sm-crew-row' + (m.me ? ' me' : ''));
          const av = el('div', 'sm-crew-av', m.name.slice(0, 2).toUpperCase());
          const info = el('div', 'sm-crew-info');
          info.appendChild(el('div', 'sm-crew-name', m.name));
          info.appendChild(el('div', 'sm-crew-sub', m.ship || 'On foot'));
          row.appendChild(av);
          row.appendChild(info);
          card.appendChild(row);
        });
        refs.crewGroups.appendChild(card);
      });
    }

    requestRender();
  }

  // ---- 2.5D/3D Canvas Render Loop ----
  function project3D(wx, wy, wz, cx, cy, scale) {
    const cosY = Math.cos(cam.yaw), sinY = Math.sin(cam.yaw);
    const rx = wx * cosY - wz * sinY;
    const rz = wx * sinY + wz * cosY;
    const cosP = Math.cos(cam.pitch), sinP = Math.sin(cam.pitch);
    const ry = wy * cosP - rz * sinP;
    const rz2 = wy * sinP + rz * cosP;
    const persp = 1 / (1 + rz2 * 0.00075);
    return {
      x: cx + rx * scale * persp,
      y: cy + ry * scale * persp,
      z: rz2,
      scale: persp,
    };
  }

  function drawPlanet(ctx, x, y, r, body, starX, starY) {
    ctx.save();
    // Subtle atmospheric rim
    ctx.beginPath();
    ctx.arc(x, y, r * 1.18, 0, Math.PI * 2);
    ctx.fillStyle = body.rim;
    ctx.globalAlpha = 0.25;
    ctx.fill();
    ctx.globalAlpha = 1;

    // Sphere body clipped
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.clip();

    // Directional lighting from star
    const dx = starX - x, dy = starY - y;
    const len = Math.hypot(dx, dy) || 1;
    const lx = x + (dx / len) * r * 0.45;
    const ly = y + (dy / len) * r * 0.45;
    const grad = ctx.createRadialGradient(lx, ly, r * 0.1, x, y, r * 1.15);
    grad.addColorStop(0, body.color);
    grad.addColorStop(0.75, body.color);
    grad.addColorStop(1, body.dark);
    ctx.fillStyle = grad;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);

    // Style details
    if (body.style === 'gas') {
      ctx.fillStyle = 'rgba(255, 240, 220, 0.18)';
      for (let i = -2; i <= 2; i++) {
        ctx.fillRect(x - r, y + i * (r * 0.34), r * 2, r * 0.14);
      }
    } else if (body.style === 'city') {
      ctx.fillStyle = 'rgba(255, 180, 90, 0.55)';
      for (let i = 0; i < 9; i++) {
        const ax = x + Math.sin(i * 2.1) * r * 0.55;
        const ay = y + Math.cos(i * 1.7) * r * 0.55;
        ctx.fillRect(ax, ay, 1.4, 1.4);
      }
    } else if (body.style === 'ice') {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.beginPath();
      ctx.arc(lx, ly, r * 0.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Shadow terminator
    const sgrad = ctx.createRadialGradient(lx, ly, r * 0.3, x - (dx / len) * r * 0.5, y - (dy / len) * r * 0.5, r * 1.4);
    sgrad.addColorStop(0, 'rgba(0,0,0,0)');
    sgrad.addColorStop(1, 'rgba(2, 6, 12, 0.72)');
    ctx.fillStyle = sgrad;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.restore();
  }

  function renderFrame() {
    rafId = 0;
    if (!isOpen || !refs.canvas) return;
    const canvas = refs.canvas;
    const rect = refs.stage.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(300, Math.floor(rect.width));
    const h = Math.max(240, Math.floor(rect.height));
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }

    // Smooth camera interpolation
    cam.yaw += (cam.targetYaw - cam.yaw) * 0.18;
    cam.pitch += (cam.targetPitch - cam.pitch) * 0.18;
    cam.zoom += (cam.targetZoom - cam.zoom) * 0.18;

    const sys = SYSTEMS[activeSystem];
    const maxR = Math.min(w * 0.43, h * 0.54) * cam.zoom;

    // Focus pan target
    if (focusBodyId) {
      const fb = sys.bodies.find((b) => b.id === focusBodyId);
      if (fb) {
        const bx = Math.cos(fb.angle) * fb.orbit * maxR;
        const bz = Math.sin(fb.angle) * fb.orbit * maxR;
        const fp = project3D(bx, 0, bz, 0, 0, 1);
        cam.targetPanX = -fp.x;
        cam.targetPanY = -fp.y;
      }
    } else {
      cam.targetPanX = 0;
      cam.targetPanY = 0;
    }
    cam.panX += (cam.targetPanX - cam.panX) * 0.18;
    cam.panY += (cam.targetPanY - cam.panY) * 0.18;

    const cx = w * 0.5 + cam.panX;
    const cy = h * 0.52 + cam.panY;

    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Cached background + starfield
    if (!bgCanvas || bgW !== w || bgH !== h) {
      bgCanvas = document.createElement('canvas');
      bgCanvas.width = w;
      bgCanvas.height = h;
      bgW = w;
      bgH = h;
      const bctx = bgCanvas.getContext('2d');
      const bg = bctx.createRadialGradient(w * 0.5, h * 0.5, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.75);
      bg.addColorStop(0, '#0a131f');
      bg.addColorStop(1, '#04070b');
      bctx.fillStyle = bg;
      bctx.fillRect(0, 0, w, h);
      for (const s of STARFIELD) {
        bctx.fillStyle = 'rgba(210, 230, 255, ' + s.a + ')';
        bctx.fillRect(s.x * w, s.y * h, s.r, s.r);
      }
    }
    ctx.drawImage(bgCanvas, 0, 0, w, h);

    // Orbit ellipses
    sys.bodies.forEach((b) => {
      const isFocus = focusBodyId === b.id || hoverBodyId === b.id;
      ctx.beginPath();
      const steps = 64;
      for (let i = 0; i <= steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        const p = project3D(Math.cos(a) * b.orbit * maxR, 0, Math.sin(a) * b.orbit * maxR, cx, cy, 1);
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = isFocus ? 'rgba(90, 215, 245, 0.55)' : 'rgba(130, 175, 210, 0.24)';
      ctx.lineWidth = isFocus ? 1.5 : 1;
      ctx.stroke();
    });

    // Asteroid belts (batched fill, no per-particle globalAlpha churn)
    const drawBelt = (belt, pts) => {
      if (!belt || !pts) return;
      ctx.fillStyle = belt.color;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i += 2) {
        const pt = pts[i];
        const rad = (belt.orbit + pt.dr) * maxR;
        const p = project3D(Math.cos(pt.a) * rad, 0, Math.sin(pt.a) * rad, cx, cy, 1);
        ctx.rect(p.x, p.y, pt.sz, pt.sz);
      }
      ctx.fill();
      const lp = project3D(Math.cos(belt.labelAngle) * belt.orbit * maxR, 0, Math.sin(belt.labelAngle) * belt.orbit * maxR, cx, cy, 1);
      ctx.fillStyle = '#d7e8f5';
      ctx.beginPath();
      ctx.arc(lp.x, lp.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(180, 220, 245, 0.7)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(lp.x, lp.y);
      ctx.lineTo(lp.x + 16, lp.y - 16);
      ctx.lineTo(lp.x + 26, lp.y - 16);
      ctx.stroke();
      ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = '#cfe4f5';
      ctx.fillText(belt.name, lp.x + 30, lp.y - 13);
    };
    drawBelt(sys.belt, BELT_PARTICLES[activeSystem]);
    drawBelt(sys.outerBelt, BELT_PARTICLES[activeSystem + '_outer']);

    // Star
    const starP = project3D(0, 0, 0, cx, cy, 1);
    const starR = sys.star.radius * Math.min(1.4, Math.max(0.8, cam.zoom * 0.9));
    const corona = ctx.createRadialGradient(starP.x, starP.y, starR * 0.2, starP.x, starP.y, starR * 3.2);
    corona.addColorStop(0, '#ffffff');
    corona.addColorStop(0.25, sys.star.color);
    corona.addColorStop(0.55, sys.star.glow);
    corona.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = corona;
    ctx.beginPath();
    ctx.arc(starP.x, starP.y, starR * 3.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#eaf3fc';
    ctx.textAlign = 'center';
    ctx.fillText(sys.star.name.split('').join(' '), starP.x, starP.y + starR * 1.9 + 8);
    ctx.textAlign = 'left';

    // Crew counts per body
    const crew = getActiveCrew();
    const crewByBody = {};
    crew.forEach((c) => {
      if (c.system === activeSystem && c.body) {
        crewByBody[c.body] = (crewByBody[c.body] || 0) + 1;
      }
    });

    // Sort bodies back-to-front
    const items = sys.bodies.map((b) => {
      const p = project3D(Math.cos(b.angle) * b.orbit * maxR, 0, Math.sin(b.angle) * b.orbit * maxR, cx, cy, 1);
      return { b, p, r: b.radius * Math.min(1.6, Math.max(0.75, cam.zoom * 0.85)) * p.scale };
    }).sort((a, b) => b.p.z - a.p.z);

    projectedBodies = [];
    const labels = [];
    const compact = w < 640;
    const titleFont = compact ? '600 9.5px "Segoe UI", system-ui, sans-serif' : '600 10.5px "Segoe UI", system-ui, sans-serif';
    const badgeFont = '700 9.5px "Segoe UI", system-ui, sans-serif';

    items.forEach(({ b, p, r }) => {
      projectedBodies.push({ id: b.id, x: p.x, y: p.y, r });
      drawPlanet(ctx, p.x, p.y, r, b, starP.x, starP.y);

      const isActive = focusBodyId === b.id || hoverBodyId === b.id;
      if (isActive) {
        ctx.strokeStyle = '#5ee2ff';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 4, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Moon sub-dots when focused
      if (focusBodyId === b.id && b.locations.length > 1) {
        const mCount = Math.min(4, b.locations.length);
        for (let i = 0; i < mCount; i++) {
          const ma = (i / mCount) * Math.PI * 2 + 0.4;
          const mr = r + 18 + i * 7;
          ctx.strokeStyle = 'rgba(130, 185, 225, 0.25)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, mr, mr * 0.48, 0, 0, Math.PI * 2);
          ctx.stroke();
          const mx = p.x + Math.cos(ma) * mr;
          const my = p.y + Math.sin(ma) * mr * 0.48;
          ctx.fillStyle = '#9ac8e8';
          ctx.beginPath();
          ctx.arc(mx, my, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Prepare modern label tile
      const cnt = crewByBody[b.id] || 0;
      const title = b.name.toUpperCase();
      const tKey = titleFont + '|' + title;
      let titleW = textWidthCache.get(tKey);
      if (titleW === undefined) {
        ctx.font = titleFont;
        titleW = ctx.measureText(title).width;
        textWidthCache.set(tKey, titleW);
      }
      const crewTxt = cnt > 0 ? String(cnt) : '';
      let badgeW = 0;
      if (cnt > 0) {
        const bKey = badgeFont + '|' + crewTxt;
        let cw = textWidthCache.get(bKey);
        if (cw === undefined) {
          ctx.font = badgeFont;
          cw = ctx.measureText(crewTxt).width;
          textWidthCache.set(bKey, cw);
        }
        badgeW = cw + 18;
      }
      const tileW = Math.ceil(16 + titleW + (badgeW ? badgeW + 8 : 0) + 8);
      const tileH = 22;

      const ang = Math.atan2(p.y - starP.y, p.x - starP.x);
      const dist = r + 24;
      let lx = p.x + Math.cos(ang) * dist - tileW * 0.5;
      let ly = p.y + Math.sin(ang) * dist - tileH * 0.5;
      lx = Math.max(8, Math.min(w - tileW - 8, lx));
      ly = Math.max(8, Math.min(h - tileH - 8, ly));

      labels.push({ b, p, r, x: lx, y: ly, w: tileW, h: tileH, cnt, crewTxt, title, active: isActive });
    });

    // Iterative collision avoidance so label tiles never overlap
    const pad = 6;
    for (let iter = 0; iter < 14; iter++) {
      for (let i = 0; i < labels.length; i++) {
        for (let j = i + 1; j < labels.length; j++) {
          const a = labels[i], c = labels[j];
          const ox = Math.min(a.x + a.w + pad, c.x + c.w + pad) - Math.max(a.x, c.x);
          const oy = Math.min(a.y + a.h + pad, c.y + c.h + pad) - Math.max(a.y, c.y);
          if (ox > 0 && oy > 0) {
            if (ox < oy) {
              const push = ox * 0.52;
              if (a.x + a.w * 0.5 < c.x + c.w * 0.5) { a.x -= push; c.x += push; }
              else { a.x += push; c.x -= push; }
            } else {
              const push = oy * 0.52;
              if (a.y + a.h * 0.5 < c.y + c.h * 0.5) { a.y -= push; c.y += push; }
              else { a.y += push; c.y -= push; }
            }
          }
        }
      }
      for (const lb of labels) {
        lb.x = Math.max(8, Math.min(w - lb.w - 8, lb.x));
        lb.y = Math.max(8, Math.min(h - lb.h - 8, lb.y));
      }
    }

    // Draw leader lines and modern glassmorphic tiles
    labels.forEach((lb) => {
      const cxTile = Math.max(lb.x, Math.min(lb.x + lb.w, lb.p.x));
      const cyTile = Math.max(lb.y, Math.min(lb.y + lb.h, lb.p.y));
      ctx.strokeStyle = lb.active ? 'rgba(94, 226, 255, 0.85)' : 'rgba(130, 185, 225, 0.42)';
      ctx.lineWidth = lb.active ? 1.3 : 1;
      ctx.beginPath();
      ctx.moveTo(lb.p.x, lb.p.y);
      ctx.lineTo(cxTile, cyTile);
      ctx.stroke();

      ctx.fillStyle = lb.active ? 'rgba(14, 30, 48, 0.94)' : 'rgba(9, 17, 27, 0.86)';
      ctx.strokeStyle = lb.active ? 'rgba(94, 226, 255, 0.85)' : (lb.cnt > 0 ? 'rgba(85, 205, 235, 0.55)' : 'rgba(120, 165, 205, 0.28)');
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(lb.x, lb.y, lb.w, lb.h, 6);
      ctx.fill();
      ctx.stroke();

      // Color indicator dot
      ctx.fillStyle = lb.b.color;
      ctx.beginPath();
      ctx.arc(lb.x + 9, lb.y + lb.h * 0.5, 3, 0, Math.PI * 2);
      ctx.fill();

      // Title
      ctx.font = titleFont;
      ctx.fillStyle = lb.active ? '#ffffff' : '#dce9f7';
      ctx.fillText(lb.title, lb.x + 17, lb.y + 14.5);

      // Inline crew count pill
      if (lb.cnt > 0) {
        ctx.font = badgeFont;
        const bw = ctx.measureText(lb.crewTxt).width + 14;
        const bx = lb.x + lb.w - bw - 4;
        const by = lb.y + 3;
        ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
        ctx.strokeStyle = 'rgba(88, 209, 245, 0.55)';
        ctx.beginPath();
        ctx.roundRect(bx, by, bw, lb.h - 6, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#8ee4ff';
        ctx.fillText(lb.crewTxt, bx + 7, by + 11.5);
      }
    });

    const moving = dragging
      || Math.abs(cam.targetYaw - cam.yaw) > 0.001
      || Math.abs(cam.targetPitch - cam.pitch) > 0.001
      || Math.abs(cam.targetZoom - cam.zoom) > 0.001
      || Math.abs(cam.targetPanX - cam.panX) > 0.25
      || Math.abs(cam.targetPanY - cam.panY) > 0.25;
    if (moving) {
      requestRender();
    } else {
      cam.yaw = cam.targetYaw;
      cam.pitch = cam.targetPitch;
      cam.zoom = cam.targetZoom;
      cam.panX = cam.targetPanX;
      cam.panY = cam.targetPanY;
    }
  }

  // ---- Public API ----
  window.StarmapUI = {
    init(container) {
      rootEl = container;
      buildUI();
    },
    setOpen(open) {
      isOpen = !!open;
      if (isOpen) {
        if (!built && rootEl) buildUI();
        refreshUI();
        if (!rafId) rafId = window.requestAnimationFrame(renderFrame);
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    },
    update(next) {
      if (next) Object.assign(liveState, next);
      if (built) refreshUI();
    },
  };
})();
