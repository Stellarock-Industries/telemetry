'use strict';
/**
 * Stellarock Fleet Atlas — True-Scale 3D WebGL Starmap (Three.js)
 * Driven by exact 3D game-file coordinates extracted from Star Citizen (starmap-data.js)
 * for Stanton, Pyro, and Nyx, integrated with live org telemetry.
 */
(function () {
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  };

  const DATA = window.STARMAP_DATA || { version: 'unknown', systems: {}, connections: [] };
  const MATH = window.StarmapMath;
  const LOOKUP = MATH ? MATH.buildLookupIndex(DATA) : {};
  const SYSTEM_ORDER = ['stanton', 'pyro', 'nyx'].filter((id) => DATA.systems && DATA.systems[id]);

  // Distinct visual styling per Star Citizen body/location kind
  const KIND_META = {
    star:         { label: 'Star',            color: '#ffd27d', hex: 0xffd27d, size: 1.6 },
    planet:       { label: 'Planet',          color: '#6ec8ff', hex: 0x6ec8ff, size: 0.9 },
    moon:         { label: 'Moon',            color: '#a8c6e0', hex: 0xa8c6e0, size: 0.55 },
    gateway:      { label: 'Jump Gateway',    color: '#5ee2ff', hex: 0x5ee2ff, size: 0.72 },
    station:      { label: 'Station',         color: '#4de3a3', hex: 0x4de3a3, size: 0.52 },
    landing_zone: { label: 'Landing Zone',    color: '#ffd166', hex: 0xffd166, size: 0.45 },
    lagrange:     { label: 'Lagrange Point',  color: '#b388ff', hex: 0xb388ff, size: 0.46 },
    comm_array:   { label: 'Comm Array',      color: '#ff9e64', hex: 0xff9e64, size: 0.36 },
    jump_point:   { label: 'Jump Tunnel',     color: '#38bdf8', hex: 0x38bdf8, size: 0.45 },
    asteroid_qt:  { label: 'Cluster / RAB',   color: '#f48fb1', hex: 0xf48fb1, size: 0.42 },
    outpost:      { label: 'Outpost',         color: '#9fb4c7', hex: 0x9fb4c7, size: 0.30 },
    asteroid:     { label: 'Asteroid',        color: '#8899aa', hex: 0x8899aa, size: 0.28 },
    poi:          { label: 'POI',             color: '#94a3b8', hex: 0x94a3b8, size: 0.28 },
    other:        { label: 'Location',        color: '#94a3b8', hex: 0x94a3b8, size: 0.28 },
  };

  // Recognizable palette hints for major Star Citizen planets
  const BODY_COLORS = {
    hurston: 0xc9733e,
    crusader: 0xd9b391,
    arccorp: 0x9e634c,
    microtech: 0x9ce3fa,
    'pyro i': 0xa84832,
    monox: 0xc49452,
    bloom: 0x5ba382,
    'pyro iv': 0x8c776b,
    'pyro v': 0xd48555,
    terminus: 0x728ea6,
    'nyx i': 0xbdb7aa,
    levski: 0x8594a1,
  };

  // ---- State ----
  let rootEl = null;
  let built = false;
  let isOpen = false;
  let rafId = 0;

  let activeSystem = SYSTEM_ORDER.includes('stanton') ? 'stanton' : (SYSTEM_ORDER[0] || 'stanton');
  let namedOnly = false;
  let selectedUuid = null;
  let hoverUuid = null;
  let measureFromUuid = null;
  let measureToUuid = null;
  let searchQuery = '';

  const layers = {
    stations: true,
    lagrange: true,
    commArrays: false,
    outposts: false,
    belts: true,
    oms: true,
    labels: true,
  };

  let liveState = {
    player: null,
    orgRoster: null,
    prefs: null,
    onlineOnlyMode: false,
    connected: false,
    hasOrgAccess: true,
  };

  // Three.js scene objects
  let THREE = null;
  let renderer = null;
  let scene = null;
  let camera = null;
  let controls = null;
  let resizeObs = null;
  let sysGroup = null;
  let measureGroup = null;
  let omGroup = null;
  let crewGroup = null;
  let raycaster = null;
  let pointerNdc = null;
  let pickMeshes = [];
  let markerVisuals = []; // { obj, coreMesh, haloSprite, scenePos, baseRadius }
  let labelPool = [];
  let glowTexture = null;

  // Smooth fly-to animation
  let camAnim = null; // { startPos, endPos, startTarget, endTarget, t, dur }

  // ---- Helpers ----
  function getSysData(sid) {
    return (DATA.systems && DATA.systems[sid]) || { id: sid, name: sid.toUpperCase(), label: sid, rings: [], objects: [] };
  }

  function isObjectVisible(obj) {
    if (!obj) return false;
    switch (obj.kind) {
      case 'star':
      case 'planet':
      case 'moon':
        return true;
      case 'gateway':
      case 'station':
      case 'landing_zone':
        return layers.stations;
      case 'lagrange':
        return layers.lagrange;
      case 'comm_array':
        return layers.commArrays;
      case 'asteroid_qt':
      case 'outpost':
      case 'asteroid':
      case 'poi':
      case 'jump_point':
        return layers.outposts || obj.uuid === selectedUuid || obj.uuid === measureFromUuid || obj.uuid === measureToUuid;
      default:
        return layers.outposts;
    }
  }

  function getActiveCrew() {
    const members = (liveState.orgRoster && Array.isArray(liveState.orgRoster.members)) ? liveState.orgRoster.members : [];
    const onlineOnly = liveState.onlineOnlyMode || !!(liveState.orgRoster && liveState.orgRoster.online_only);
    const list = [];
    const seenMe = new Set();

    const mapOne = (name, info, shipName, isMe) => {
      const m = MATH ? MATH.matchTelemetryLocation(DATA, LOOKUP, info) : { sysId: '', obj: null, anchorObj: null, sublocation: '' };
      return {
        name,
        system: m.sysId,
        obj: m.obj,
        anchorObj: m.anchorObj,
        sublocation: m.sublocation,
        ship: m.sysId ? shipName : (onlineOnly ? 'Online' : 'Area unavailable'),
        me: isMe,
        unknown: !m.sysId,
      };
    };

    members.forEach((m) => {
      if (!m) return;
      const v = m.view || {};
      const shipName = v.ship ? (v.ship.name || v.ship.class || 'In ship') : (v.crew && v.crew.loco ? 'On foot' : 'Area unavailable');
      if (m.me) seenMe.add(m.name);
      list.push(mapOne(m.name || 'Pilot', v, shipName, !!m.me));
    });

    const p = liveState.player;
    if (p && (p.system || p.location || p.player_name) && !seenMe.size) {
      list.unshift(mapOne(p.player_name || 'YOU', p, 'Local telemetry', true));
    }
    return list;
  }

  function makeGlowTexture() {
    if (glowTexture || !THREE) return glowTexture;
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.28, 'rgba(255,255,255,0.65)');
    g.addColorStop(0.65, 'rgba(255,255,255,0.14)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    glowTexture = new THREE.CanvasTexture(c);
    return glowTexture;
  }

  // ---- DOM Building ----
  let refs = {};

  function buildUI() {
    if (built || !rootEl) return;
    built = true;
    rootEl.textContent = '';

    // Top bar
    const topbar = el('div', 'sm-topbar');
    const brand = el('div', 'sm-brand');
    brand.appendChild(el('span', 'sm-brand-title', 'FLEET ATLAS 3D'));
    brand.appendChild(el('span', 'sm-ver-pill', 'SC ' + (DATA.version || 'LIVE')));
    topbar.appendChild(brand);

    const sysTabs = el('div', 'sm-sys-tabs');
    sysTabs.setAttribute('role', 'tablist');
    SYSTEM_ORDER.forEach((sid) => {
      const b = el('button', 'sm-sys-tab' + (sid === activeSystem ? ' active' : ''), getSysData(sid).label);
      b.type = 'button';
      b.dataset.sys = sid;
      b.addEventListener('click', () => selectSystem(sid));
      sysTabs.appendChild(b);
    });
    topbar.appendChild(sysTabs);

    // Quick search box
    const searchWrap = el('div', 'sm-search-wrap');
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.className = 'sm-search-input';
    searchInput.placeholder = 'Jump to planet, station, LP, outpost…';
    searchInput.setAttribute('aria-label', 'Search starmap locations');
    searchInput.autocomplete = 'off';
    const searchResults = el('div', 'sm-search-results');
    searchResults.hidden = true;
    searchInput.addEventListener('input', () => {
      searchQuery = searchInput.value.trim();
      renderSearchResults();
    });
    searchInput.addEventListener('focus', () => {
      if (searchInput.value.trim()) renderSearchResults();
    });
    document.addEventListener('click', (e) => {
      if (!searchWrap.contains(e.target)) searchResults.hidden = true;
    });
    searchWrap.appendChild(searchInput);
    searchWrap.appendChild(searchResults);
    topbar.appendChild(searchWrap);

    const topRight = el('div', 'sm-top-right');
    const modePill = el('span', 'sm-pill sm-mode-btn', 'LIVE');
    const shareBadge = el('span', 'sm-pill sm-share-pill', 'CREW SHARING OFF');
    topRight.appendChild(modePill);
    topRight.appendChild(shareBadge);
    topbar.appendChild(topRight);

    // Main 2-column body (3D stage + right crew panel)
    const body = el('div', 'sm-body');
    const stage = el('div', 'sm-stage');
    const canvasHost = el('div', 'sm-canvas-host');
    const labelLayer = el('div', 'sm-labels');
    const inspector = el('div', 'sm-inspector');
    inspector.hidden = true;
    const webglError = el('div', 'sm-webgl-err');
    webglError.hidden = true;

    stage.appendChild(canvasHost);
    stage.appendChild(labelLayer);
    stage.appendChild(inspector);
    stage.appendChild(webglError);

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

    const mkBtn = (text, fn, cls) => {
      const b = el('button', 'sm-foot-btn' + (cls ? ' ' + cls : ''), text);
      b.type = 'button';
      b.addEventListener('click', fn);
      return b;
    };
    const mkToggle = (labelText, key) => {
      const lbl = el('label', 'sm-foot-check');
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = !!layers[key];
      chk.addEventListener('change', () => {
        layers[key] = chk.checked;
        if (key === 'labels') {
          updateProjectedLabels();
        } else {
          rebuildSystemScene();
          if (selectedUuid) refreshInspector();
          updateProjectedLabels();
        }
      });
      lbl.appendChild(chk);
      lbl.appendChild(el('span', '', labelText));
      return lbl;
    };

    footControls.appendChild(mkBtn('Reset 3D', () => resetView(false)));
    footControls.appendChild(mkBtn('Top-down', () => resetView(true)));
    const btnClearMeasure = mkBtn('Clear ruler', () => {
      measureFromUuid = null;
      measureToUuid = null;
      rebuildMeasure();
      refreshInspector();
    });
    btnClearMeasure.hidden = true;
    footControls.appendChild(btnClearMeasure);

    footControls.appendChild(mkToggle('Stations', 'stations'));
    footControls.appendChild(mkToggle('Lagrange', 'lagrange'));
    footControls.appendChild(mkToggle('Comm Arrays', 'commArrays'));
    footControls.appendChild(mkToggle('Outposts/Clusters', 'outposts'));
    footControls.appendChild(mkToggle('Belts', 'belts'));
    footControls.appendChild(mkToggle('OMs', 'oms'));
    footControls.appendChild(mkToggle('Labels', 'labels'));

    const namedLabel = el('label', 'sm-foot-check');
    const namedCheck = document.createElement('input');
    namedCheck.type = 'checkbox';
    namedCheck.checked = namedOnly;
    namedCheck.addEventListener('change', () => {
      namedOnly = namedCheck.checked;
      refreshUI();
    });
    namedLabel.appendChild(namedCheck);
    namedLabel.appendChild(el('span', '', 'Named crew only'));
    footControls.appendChild(namedLabel);

    const disclaimer = el('div', 'sm-foot-note', 'Game-file 3D coordinates (SC ' + (DATA.version || 'LIVE') + ') · 1 unit = 1 Gm');
    foot.appendChild(footControls);
    foot.appendChild(disclaimer);

    rootEl.appendChild(topbar);
    rootEl.appendChild(body);
    rootEl.appendChild(foot);

    refs = {
      sysTabs, modePill, shareBadge, searchInput, searchResults,
      stage, canvasHost, labelLayer, inspector, webglError,
      crewBadge, crewGroups, btnClearMeasure, disclaimer,
    };

    initThree();
    refreshUI();
  }

  // ---- Three.js Scene Setup ----
  function initThree() {
    THREE = window.THREE_ATLAS;
    if (!THREE || !THREE.WebGLRenderer) {
      refs.webglError.hidden = false;
      refs.webglError.textContent = '3D engine (Three.js) failed to load.';
      return;
    }
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        logarithmicDepthBuffer: true,
        powerPreference: 'high-performance',
      });
    } catch (err) {
      refs.webglError.hidden = false;
      refs.webglError.textContent = 'WebGL unavailable: ' + (err && err.message ? err.message : 'context failed');
      return;
    }

    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setClearColor(0x05090f, 1);
    refs.canvasHost.appendChild(renderer.domElement);

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(46, 1.5, 0.0002, 1200);
    camera.position.set(0, 65, 65);

    controls = new THREE.OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.minDistance = 0.0025;
    controls.maxDistance = 350;
    controls.maxPolarAngle = Math.PI * 0.96;

    raycaster = new THREE.Raycaster();
    pointerNdc = new THREE.Vector2();

    // Subtle ambient + directional star light
    scene.add(new THREE.AmbientLight(0x88a8c8, 0.55));
    const starLight = new THREE.PointLight(0xfff1d6, 2.4, 0, 0);
    starLight.position.set(0, 0, 0);
    scene.add(starLight);

    // Background distant starfield
    const starCount = 1200;
    const starPos = new Float32Array(starCount * 3);
    let seed = 4242;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < starCount; i++) {
      const u = rnd() * 2 - 1;
      const theta = rnd() * Math.PI * 2;
      const rad = 260 + rnd() * 220;
      const sq = Math.sqrt(1 - u * u);
      starPos[i * 3] = rad * sq * Math.cos(theta);
      starPos[i * 3 + 1] = rad * u;
      starPos[i * 3 + 2] = rad * sq * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({ color: 0xcbe2ff, size: 0.9, sizeAttenuation: true, transparent: true, opacity: 0.65 });
    scene.add(new THREE.Points(starGeo, starMat));

    sysGroup = new THREE.Group();
    measureGroup = new THREE.Group();
    omGroup = new THREE.Group();
    crewGroup = new THREE.Group();
    scene.add(sysGroup);
    scene.add(measureGroup);
    scene.add(omGroup);
    scene.add(crewGroup);

    bindStagePointerEvents(renderer.domElement);

    if (typeof ResizeObserver !== 'undefined') {
      resizeObs = new ResizeObserver(() => resizeRenderer());
      resizeObs.observe(refs.stage);
    }
    window.addEventListener('resize', resizeRenderer);
    resizeRenderer();
    rebuildSystemScene();
    resetView(false, true);
  }

  function resizeRenderer() {
    if (!renderer || !camera || !refs.stage) return;
    const rect = refs.stage.getBoundingClientRect();
    const w = Math.max(240, Math.floor(rect.width));
    const h = Math.max(200, Math.floor(rect.height));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function clearGroup(group) {
    if (!group) return;
    while (group.children.length) {
      const child = group.children[0];
      group.remove(child);
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    }
  }

  function getSystemExtentGm(sid) {
    const sys = getSysData(sid);
    let maxR = 45;
    (sys.objects || []).forEach((o) => {
      if (!isObjectVisible(o)) return;
      const r = Math.hypot(o.x, o.y) * MATH.SC_TO_GM;
      if (r > maxR && r < 200) maxR = r;
    });
    return Math.ceil(maxR / 10) * 10 + 10;
  }

  function rebuildSystemScene() {
    if (!scene || !THREE || !MATH) return;
    clearGroup(sysGroup);
    pickMeshes = [];
    markerVisuals = [];

    const sys = getSysData(activeSystem);
    const extent = getSystemExtentGm(activeSystem);

    // 1. Polar radar grid on ecliptic plane (10 Gm concentric rings + 30 deg spokes)
    const gridMat = new THREE.LineBasicMaterial({ color: 0x1d3147, transparent: true, opacity: 0.45 });
    for (let r = 10; r <= extent; r += 10) {
      const pts = [];
      const segs = 96;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      }
      const g = new THREE.BufferGeometry().setFromPoints(pts);
      sysGroup.add(new THREE.Line(g, gridMat));
    }
    for (let deg = 0; deg < 360; deg += 30) {
      const a = (deg * Math.PI) / 180;
      const g = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(Math.cos(a) * extent, 0, Math.sin(a) * extent),
      ]);
      sysGroup.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x162638, transparent: true, opacity: 0.35 })));
    }

    // 2. Asteroid belts / rings (Aaron Halo, Yela Ring, Glaciem Ring, Keeger Belt)
    if (layers.belts && Array.isArray(sys.rings)) {
      const byUuid = new Map((sys.objects || []).map((o) => [o.uuid, o]));
      sys.rings.forEach((ring) => {
        const parent = ring.parent_uuid ? byUuid.get(ring.parent_uuid) : null;
        const center = parent ? MATH.toSceneCoords(parent.x, parent.y, parent.z) : { x: 0, y: 0, z: 0 };
        const innerGm = (ring.inner || 0) * MATH.SC_TO_GM;
        const outerGm = (ring.outer || 0) * MATH.SC_TO_GM;
        const depthGm = Math.max((ring.depth || 0) * MATH.SC_TO_GM, (outerGm - innerGm) * 0.05);
        if (!(outerGm > innerGm)) return;

        const count = innerGm > 1 ? 1600 : 500;
        const posArr = new Float32Array(count * 3);
        let s = 7331;
        const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
        for (let i = 0; i < count; i++) {
          const rad = innerGm + rnd() * (outerGm - innerGm);
          const ang = rnd() * Math.PI * 2;
          const dy = (rnd() - 0.5) * depthGm;
          posArr[i * 3] = center.x + Math.cos(ang) * rad;
          posArr[i * 3 + 1] = center.y + dy;
          posArr[i * 3 + 2] = center.z + Math.sin(ang) * rad;
        }
        const bGeo = new THREE.BufferGeometry();
        bGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
        const bMat = new THREE.PointsMaterial({
          color: 0x9ec4e6,
          size: innerGm > 1 ? 0.22 : 0.002,
          sizeAttenuation: true,
          transparent: true,
          opacity: 0.48,
        });
        sysGroup.add(new THREE.Points(bGeo, bMat));
      });
    }

    // 3. Objects + planetary orbit rings + vertical Z-stems
    const tex = makeGlowTexture();
    const orbitMat = new THREE.LineBasicMaterial({ color: 0x3b658c, transparent: true, opacity: 0.36 });
    const stemMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.35 });
    const sphereGeo = new THREE.SphereGeometry(1, 20, 16);

    (sys.objects || []).forEach((obj) => {
      if (!isObjectVisible(obj)) return;
      const sc = MATH.toSceneCoords(obj.x, obj.y, obj.z);
      const km = KIND_META[obj.kind] || KIND_META.other;
      const lowName = obj.name.toLowerCase();
      const hex = BODY_COLORS[lowName] || km.hex;

      // Planet orbital circle around star
      if (obj.kind === 'planet') {
        const orbitR = Math.hypot(sc.x, sc.z);
        if (orbitR > 0.1) {
          const pts = [];
          const segs = 128;
          for (let i = 0; i <= segs; i++) {
            const a = (i / segs) * Math.PI * 2;
            pts.push(new THREE.Vector3(Math.cos(a) * orbitR, 0, Math.sin(a) * orbitR));
          }
          sysGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), orbitMat));
        }
      }

      // Vertical Z-stem for objects significantly above/below the ecliptic plane (> 30,000 km)
      if (Math.abs(sc.y) > 0.03) {
        const stemGeo = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(sc.x, 0, sc.z),
          new THREE.Vector3(sc.x, sc.y, sc.z),
        ]);
        sysGroup.add(new THREE.Line(stemGeo, stemMat));
      }

      // True-scale sphere for Star / Planet / Moon (plus adaptive tactical marker)
      const trueRadiusGm = (obj.size && obj.size > 0) ? obj.size * MATH.SC_TO_GM : 0;
      let coreMesh = null;
      if (obj.kind === 'star' || obj.kind === 'planet' || obj.kind === 'moon') {
        const mat = obj.kind === 'star'
          ? new THREE.MeshBasicMaterial({ color: hex })
          : new THREE.MeshStandardMaterial({ color: hex, roughness: 0.78, metalness: 0.08 });
        coreMesh = new THREE.Mesh(sphereGeo, mat);
        coreMesh.position.set(sc.x, sc.y, sc.z);
        const rInit = Math.max(trueRadiusGm, km.size * 0.3);
        coreMesh.scale.setScalar(rInit);
        coreMesh.userData = { uuid: obj.uuid, obj };
        sysGroup.add(coreMesh);
        pickMeshes.push(coreMesh);
      } else {
        const mat = new THREE.MeshBasicMaterial({ color: hex });
        coreMesh = new THREE.Mesh(sphereGeo, mat);
        coreMesh.position.set(sc.x, sc.y, sc.z);
        coreMesh.scale.setScalar(km.size * 0.16);
        coreMesh.userData = { uuid: obj.uuid, obj };
        sysGroup.add(coreMesh);
        pickMeshes.push(coreMesh);
      }

      // Subtle glow sprite for stars, planets, gateways, stations, comm arrays
      let haloSprite = null;
      if (tex && ['star', 'planet', 'gateway', 'station', 'comm_array'].includes(obj.kind)) {
        const spMat = new THREE.SpriteMaterial({
          map: tex,
          color: hex,
          transparent: true,
          opacity: obj.kind === 'star' ? 0.9 : (obj.kind === 'comm_array' ? 0.32 : 0.42),
          depthWrite: false,
        });
        haloSprite = new THREE.Sprite(spMat);
        haloSprite.position.set(sc.x, sc.y, sc.z);
        sysGroup.add(haloSprite);
      }

      markerVisuals.push({
        obj,
        coreMesh,
        haloSprite,
        scenePos: new THREE.Vector3(sc.x, sc.y, sc.z),
        trueRadiusGm,
        baseSize: km.size,
      });
    });

    rebuildOMMarkers();
    rebuildMeasure();
    rebuildCrewBeacons();
  }

  function rebuildOMMarkers() {
    clearGroup(omGroup);
    if (!scene || !THREE || !MATH || !layers.oms || !selectedUuid) return;
    const sys = getSysData(activeSystem);
    const body = (sys.objects || []).find((o) => o.uuid === selectedUuid);
    if (!body || !body.om || !(body.size > 0)) return;

    const oms = MATH.computeProceduralOMs(body);
    const center = MATH.toSceneCoords(body.x, body.y, body.z);
    const rGm = ((body.size * ((body.qt && body.qt.sub) || 1.5)) * MATH.SC_TO_GM);

    // Three equatorial/meridian orbital rings for OM context
    const ringMat = new THREE.LineBasicMaterial({ color: 0x5ee2ff, transparent: true, opacity: 0.25 });
    const mkCircle = (axis) => {
      const pts = [];
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        if (axis === 'xz') pts.push(new THREE.Vector3(center.x + Math.cos(a) * rGm, center.y, center.z + Math.sin(a) * rGm));
        else pts.push(new THREE.Vector3(center.x + Math.cos(a) * rGm, center.y + Math.sin(a) * rGm, center.z));
      }
      omGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ringMat));
    };
    mkCircle('xz');
    mkCircle('xy');

    const omGeo = new THREE.OctahedronGeometry(Math.max(rGm * 0.045, 0.00018), 0);
    const omMat = new THREE.MeshBasicMaterial({ color: 0x5ee2ff });
    oms.forEach((om) => {
      const p = MATH.toSceneCoords(om.x, om.y, om.z);
      const m = new THREE.Mesh(omGeo, omMat);
      m.position.set(p.x, p.y, p.z);
      omGroup.add(m);
    });
  }

  function rebuildMeasure() {
    clearGroup(measureGroup);
    if (refs.btnClearMeasure) {
      refs.btnClearMeasure.hidden = !measureFromUuid && !measureToUuid;
    }
    if (!scene || !THREE || !MATH || !measureFromUuid || !measureToUuid) return;
    const sys = getSysData(activeSystem);
    const a = (sys.objects || []).find((o) => o.uuid === measureFromUuid);
    const b = (sys.objects || []).find((o) => o.uuid === measureToUuid);
    if (!a || !b) return;

    const pa = MATH.toSceneCoords(a.x, a.y, a.z);
    const pb = MATH.toSceneCoords(b.x, b.y, b.z);
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(pa.x, pa.y, pa.z),
      new THREE.Vector3(pb.x, pb.y, pb.z),
    ]);
    const mat = new THREE.LineBasicMaterial({ color: 0xf0b849, transparent: true, opacity: 0.92 });
    measureGroup.add(new THREE.Line(geo, mat));
  }

  function rebuildCrewBeacons() {
    clearGroup(crewGroup);
    if (!scene || !THREE || !MATH) return;
    const crew = getActiveCrew();
    const seen = new Set();
    crew.forEach((c) => {
      if (c.system !== activeSystem) return;
      const target = c.obj || c.anchorObj;
      if (!target || seen.has(target.uuid)) return;
      seen.add(target.uuid);
      const p = MATH.toSceneCoords(target.x, target.y, target.z);
      const ringGeo = new THREE.RingGeometry(0.45, 0.58, 32);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: c.me ? 0xf0b849 : 0x3ddc84,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      });
      const mesh = new THREE.Mesh(ringGeo, ringMat);
      mesh.position.set(p.x, p.y, p.z);
      mesh.userData = { targetPos: new THREE.Vector3(p.x, p.y, p.z), isBeacon: true };
      crewGroup.add(mesh);
    });
  }

  // ---- Pointer / Picking ----
  function bindStagePointerEvents(domEl) {
    let downPos = null;
    domEl.addEventListener('pointerdown', (e) => {
      downPos = { x: e.clientX, y: e.clientY };
      camAnim = null;
    });
    domEl.addEventListener('pointermove', (e) => {
      if (!raycaster || !camera || !pickMeshes.length) return;
      const rect = domEl.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(pickMeshes, false);
      const hitUuid = hits.length && hits[0].object.userData ? hits[0].object.userData.uuid : null;
      if (hitUuid !== hoverUuid) {
        hoverUuid = hitUuid;
        domEl.style.cursor = hitUuid ? 'pointer' : 'grab';
      }
    });
    domEl.addEventListener('pointerup', (e) => {
      if (!downPos) return;
      const moved = Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5;
      downPos = null;
      if (moved || e.button !== 0) return;
      if (!raycaster || !camera || !pickMeshes.length) return;
      const rect = domEl.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(pickMeshes, false);
      if (hits.length && hits[0].object.userData && hits[0].object.userData.obj) {
        selectObject(hits[0].object.userData.obj, true);
      }
    });
  }

  // ---- Navigation & Focus ----
  function resetView(topDown, instant) {
    if (!camera || !controls) return;
    selectedUuid = null;
    rebuildOMMarkers();
    refreshInspector();

    const ext = getSystemExtentGm(activeSystem);
    const endTarget = new THREE.Vector3(0, 0, 0);
    const endPos = topDown
      ? new THREE.Vector3(0, ext * 1.45, 0.01)
      : new THREE.Vector3(0, ext * 0.92, ext * 0.98);

    if (instant) {
      controls.target.copy(endTarget);
      camera.position.copy(endPos);
      controls.update();
    } else {
      flyTo(endTarget, endPos);
    }
  }

  function flyTo(endTarget, endPos) {
    if (!camera || !controls) return;
    camAnim = {
      startPos: camera.position.clone(),
      endPos: endPos.clone(),
      startTarget: controls.target.clone(),
      endTarget: endTarget.clone(),
      t: 0,
      dur: 0.45,
    };
  }

  function selectObject(obj, focusCamera) {
    if (!obj) return;
    if (measureFromUuid && !measureToUuid && obj.uuid !== measureFromUuid) {
      measureToUuid = obj.uuid;
      rebuildMeasure();
    }
    selectedUuid = obj.uuid;
    rebuildOMMarkers();
    refreshInspector();

    if (focusCamera && MATH && THREE && camera && controls) {
      const p = MATH.toSceneCoords(obj.x, obj.y, obj.z);
      const target = new THREE.Vector3(p.x, p.y, p.z);
      // Frame closer for moons/stations/planets based on real size or context
      let dist = 4.5;
      if (obj.kind === 'star') dist = getSystemExtentGm(activeSystem) * 0.9;
      else if (obj.kind === 'planet') dist = Math.max(0.06, ((obj.size || 1e6) * MATH.SC_TO_GM) * 90);
      else if (obj.kind === 'moon') dist = Math.max(0.02, ((obj.size || 3e5) * MATH.SC_TO_GM) * 55);
      else if (obj.kind === 'landing_zone' || obj.kind === 'outpost') dist = 0.03;
      else if (obj.kind === 'station' || obj.kind === 'gateway' || obj.kind === 'lagrange') dist = 1.6;
      const offset = new THREE.Vector3(dist * 0.55, dist * 0.65, dist * 0.85);
      flyTo(target, target.clone().add(offset));
    }
  }

  function selectSystem(sid) {
    if (!DATA.systems || !DATA.systems[sid]) return;
    activeSystem = sid;
    selectedUuid = null;
    measureFromUuid = null;
    measureToUuid = null;
    rebuildSystemScene();
    resetView(false, false);
    refreshUI();
  }

  // ---- Search ----
  function renderSearchResults() {
    if (!refs.searchResults) return;
    const q = searchQuery.toLowerCase();
    refs.searchResults.textContent = '';
    if (!q) {
      refs.searchResults.hidden = true;
      return;
    }
    const hits = [];
    SYSTEM_ORDER.forEach((sid) => {
      const sys = getSysData(sid);
      (sys.objects || []).forEach((o) => {
        if (o.name.toLowerCase().includes(q)) {
          hits.push({ sid, sysLabel: sys.label, obj: o, sameSys: sid === activeSystem });
        }
      });
    });
    hits.sort((a, b) => (b.sameSys - a.sameSys) || a.obj.name.localeCompare(b.obj.name));
    const top = hits.slice(0, 18);
    if (!top.length) {
      refs.searchResults.appendChild(el('div', 'sm-search-empty', 'No matching locations.'));
    } else {
      top.forEach((h) => {
        const km = KIND_META[h.obj.kind] || KIND_META.other;
        const row = el('button', 'sm-search-item');
        row.type = 'button';
        row.appendChild(el('span', 'sm-search-name', h.obj.name));
        row.appendChild(el('span', 'sm-search-meta', h.sysLabel + ' · ' + km.label));
        row.addEventListener('click', () => {
          refs.searchResults.hidden = true;
          refs.searchInput.value = h.obj.name;
          if (h.sid !== activeSystem) {
            activeSystem = h.sid;
            rebuildSystemScene();
            refreshUI();
          }
          // Ensure selected object is rendered even if its layer was hidden
          if (!isObjectVisible(h.obj)) {
            selectedUuid = h.obj.uuid;
            rebuildSystemScene();
          }
          selectObject(h.obj, true);
        });
        refs.searchResults.appendChild(row);
      });
    }
    refs.searchResults.hidden = false;
  }

  // ---- Inspector Card ----
  function refreshInspector() {
    if (!refs.inspector) return;
    refs.inspector.textContent = '';
    if (!selectedUuid) {
      refs.inspector.hidden = true;
      return;
    }
    const sys = getSysData(activeSystem);
    const obj = (sys.objects || []).find((o) => o.uuid === selectedUuid);
    if (!obj) {
      refs.inspector.hidden = true;
      return;
    }
    refs.inspector.hidden = false;
    const km = KIND_META[obj.kind] || KIND_META.other;

    const head = el('div', 'sm-insp-head');
    const titleWrap = el('div', 'sm-insp-title-wrap');
    titleWrap.appendChild(el('div', 'sm-insp-kind', sys.label + ' · ' + km.label));
    titleWrap.appendChild(el('div', 'sm-insp-name', obj.name));
    head.appendChild(titleWrap);
    const closeBtn = el('button', 'sm-insp-close');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close details');
    const closeSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    closeSvg.setAttribute('viewBox', '0 0 12 12');
    closeSvg.setAttribute('aria-hidden', 'true');
    const closePath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    closePath.setAttribute('d', 'M2.5 2.5l7 7M9.5 2.5l-7 7');
    closePath.setAttribute('stroke', 'currentColor');
    closePath.setAttribute('stroke-width', '1.6');
    closePath.setAttribute('stroke-linecap', 'round');
    closeSvg.appendChild(closePath);
    closeBtn.appendChild(closeSvg);
    closeBtn.addEventListener('click', () => {
      selectedUuid = null;
      rebuildOMMarkers();
      refreshInspector();
    });
    head.appendChild(closeBtn);
    refs.inspector.appendChild(head);

    const grid = el('div', 'sm-insp-grid');
    const addStat = (k, v) => {
      const row = el('div', 'sm-insp-row');
      row.appendChild(el('span', 'sm-insp-k', k));
      row.appendChild(el('span', 'sm-insp-v', v));
      grid.appendChild(row);
    };
    const starDist = Math.hypot(obj.x, obj.y, obj.z);
    if (obj.kind !== 'star') addStat('From Star', MATH.formatDistance(starDist));
    addStat('Z Offset', (obj.z >= 0 ? '+' : '−') + MATH.formatDistance(Math.abs(obj.z)));
    addStat('XYZ (km)', [Math.round(obj.x / 1000), Math.round(obj.y / 1000), Math.round(obj.z / 1000)].map((n) => n.toLocaleString()).join(', '));
    if (obj.size) addStat('Radius', MATH.formatDistance(obj.size));
    if (obj.qt && obj.qt.ar) addStat('QT Arrival', MATH.formatDistance(obj.qt.ar));
    if (obj.jur) addStat('Jurisdiction', obj.jur);
    if (obj.om && obj.size) {
      const omDist = obj.size * ((obj.qt && obj.qt.sub) || 1.5);
      addStat('OM Orbit (1–6)', MATH.formatDistance(omDist) + ' from center');
    }
    refs.inspector.appendChild(grid);

    // Distance ruler readout
    if (measureFromUuid) {
      const fromObj = (sys.objects || []).find((o) => o.uuid === measureFromUuid);
      const toObj = measureToUuid ? (sys.objects || []).find((o) => o.uuid === measureToUuid) : null;
      const ruler = el('div', 'sm-insp-ruler');
      if (fromObj && toObj) {
        const dMeters = MATH.distanceMeters(fromObj, toObj);
        ruler.textContent = fromObj.name + ' → ' + toObj.name + ': ' + MATH.formatDistance(dMeters);
      } else if (fromObj) {
        ruler.textContent = 'Measuring from ' + fromObj.name + ' — click another object…';
      }
      refs.inspector.appendChild(ruler);
    }

    const actions = el('div', 'sm-insp-actions');
    const btnFocus = el('button', 'sm-foot-btn', 'Zoom to body');
    btnFocus.type = 'button';
    btnFocus.addEventListener('click', () => selectObject(obj, true));
    actions.appendChild(btnFocus);

    const btnMeasure = el('button', 'sm-foot-btn', measureFromUuid === obj.uuid ? 'Measuring…' : 'Measure distance');
    btnMeasure.type = 'button';
    btnMeasure.addEventListener('click', () => {
      measureFromUuid = obj.uuid;
      measureToUuid = null;
      rebuildMeasure();
      refreshInspector();
    });
    actions.appendChild(btnMeasure);
    refs.inspector.appendChild(actions);
  }

  // ---- Sidebar & Header Refresh ----
  function refreshUI() {
    if (!built) return;
    const crew = getActiveCrew();
    const sys = getSysData(activeSystem);

    const sysCounts = {};
    SYSTEM_ORDER.forEach((sid) => { sysCounts[sid] = 0; });
    crew.forEach((c) => {
      if (!c.unknown && c.system && sysCounts[c.system] !== undefined) sysCounts[c.system]++;
    });

    refs.sysTabs.querySelectorAll('.sm-sys-tab').forEach((b) => {
      const sid = b.dataset.sys;
      const cnt = sysCounts[sid] || 0;
      b.classList.toggle('active', sid === activeSystem);
      b.textContent = cnt > 0 ? getSysData(sid).label + ' (' + cnt + ')' : getSysData(sid).label;
    });

    refs.modePill.textContent = 'LIVE';
    const sharingOn = !liveState.onlineOnlyMode && !!(liveState.prefs && liveState.prefs.share_location);
    refs.shareBadge.textContent = sharingOn ? 'CREW SHARING ON' : 'CREW SHARING OFF';
    refs.shareBadge.classList.toggle('on', sharingOn);
    refs.crewBadge.textContent = 'LIVE';

    refs.crewGroups.textContent = '';
    const groups = new Map();
    crew.forEach((c) => {
      if (c.unknown || !c.system) {
        if (namedOnly) return;
        if (!groups.has('UNKNOWN AREA')) groups.set('UNKNOWN AREA', []);
        groups.get('UNKNOWN AREA').push(c);
        return;
      }
      if (c.system !== activeSystem) return;
      const anchor = c.anchorObj || c.obj;
      const bName = anchor ? anchor.name.toUpperCase() : sys.name;
      const subName = c.sublocation ? c.sublocation.toUpperCase() : '';
      const key = subName && subName !== bName ? (bName + ' / ' + subName) : bName;
      if (!groups.has(key)) groups.set(key, { title: key, target: c.obj || c.anchorObj, members: [] });
      groups.get(key).members.push(c);
    });

    if (!groups.size) {
      refs.crewGroups.appendChild(el('div', 'sm-crew-empty', 'No crew currently tracked in ' + sys.label + '.'));
    } else {
      groups.forEach((g) => {
        const members = Array.isArray(g) ? g : g.members;
        const title = Array.isArray(g) ? 'UNKNOWN AREA' : g.title;
        const targetObj = Array.isArray(g) ? null : g.target;
        const card = el('div', 'sm-crew-card');
        const head = el('div', 'sm-crew-card-h' + (targetObj ? ' clickable' : ''));
        head.appendChild(el('span', '', title));
        head.appendChild(el('span', 'sm-crew-card-cnt', String(members.length)));
        if (targetObj) {
          head.title = 'Focus ' + targetObj.name;
          head.addEventListener('click', () => selectObject(targetObj, true));
        }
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

    rebuildCrewBeacons();
  }

  // ---- 3D Render Loop & Projected HTML Labels ----
  let lastFrameMs = 0;
  const _projVec = null;

  function renderFrame(nowMs) {
    rafId = 0;
    if (!isOpen || !renderer || !scene || !camera) return;

    const dt = lastFrameMs ? Math.min(0.05, (nowMs - lastFrameMs) / 1000) : 0.016;
    lastFrameMs = nowMs;

    // Smooth camera fly-to interpolation
    if (camAnim) {
      camAnim.t += dt / camAnim.dur;
      const k = camAnim.t >= 1 ? 1 : 1 - Math.pow(1 - camAnim.t, 3);
      controls.target.lerpVectors(camAnim.startTarget, camAnim.endTarget, k);
      camera.position.lerpVectors(camAnim.startPos, camAnim.endPos, k);
      if (camAnim.t >= 1) camAnim = null;
    }

    controls.update();

    // Keep markers readable across massive Gm-to-km zoom ranges
    const camPos = camera.position;
    markerVisuals.forEach((mv) => {
      const dist = camPos.distanceTo(mv.scenePos);
      const km = KIND_META[mv.obj.kind] || KIND_META.other;
      if (mv.obj.kind === 'star' || mv.obj.kind === 'planet' || mv.obj.kind === 'moon') {
        const minScreenR = dist * 0.0065 * km.size;
        const r = Math.max(mv.trueRadiusGm, minScreenR);
        mv.coreMesh.scale.setScalar(r);
        if (mv.haloSprite) mv.haloSprite.scale.setScalar(r * (mv.obj.kind === 'star' ? 5.2 : 2.9));
      } else {
        const s = Math.max(0.0005, dist * 0.0045 * km.size);
        mv.coreMesh.scale.setScalar(s);
        if (mv.haloSprite) mv.haloSprite.scale.setScalar(s * 4.2);
      }
    });

    // Scale crew beacons subtly with camera distance
    crewGroup.children.forEach((b) => {
      if (b.userData && b.userData.targetPos) {
        const dist = camPos.distanceTo(b.userData.targetPos);
        b.scale.setScalar(Math.max(0.002, dist * 0.018));
      }
    });

    renderer.render(scene, camera);
    updateProjectedLabels();

    if (isOpen) {
      rafId = window.requestAnimationFrame(renderFrame);
    }
  }

  function updateProjectedLabels() {
    if (!refs.labelLayer || !camera || !THREE || !refs.stage) return;
    refs.labelLayer.hidden = !layers.labels;
    if (!layers.labels) return;
    const rect = refs.stage.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    if (w < 10 || h < 10) return;

    const crew = getActiveCrew();
    const crewByUuid = {};
    crew.forEach((c) => {
      if (c.system !== activeSystem) return;
      const t = c.anchorObj || c.obj;
      if (t) crewByUuid[t.uuid] = (crewByUuid[t.uuid] || 0) + 1;
    });

    const camDistTarget = camera.position.distanceTo(controls.target);
    const sys = getSysData(activeSystem);
    const selectedObj = selectedUuid ? (sys.objects || []).find((o) => o.uuid === selectedUuid) : null;

    const candidates = [];
    const vec = new THREE.Vector3();

    markerVisuals.forEach((mv) => {
      const o = mv.obj;
      const isCrew = !!crewByUuid[o.uuid];
      const isSel = o.uuid === selectedUuid || o.uuid === measureFromUuid || o.uuid === measureToUuid;
      const isMajor = o.kind === 'star' || o.kind === 'planet' || o.kind === 'gateway';
      const isChildOfSel = selectedObj && o.parent_uuid === selectedObj.uuid;
      const distToCam = camera.position.distanceTo(mv.scenePos);
      const showByZoom = (o.kind === 'moon' && (camDistTarget < 25 || isChildOfSel))
        || (o.kind === 'station' && (camDistTarget < 75 || distToCam < 35))
        || (o.kind === 'lagrange' && (camDistTarget < 85 || distToCam < 45))
        || (o.kind === 'comm_array' && distToCam < 35)
        || ((o.kind === 'landing_zone' || o.kind === 'asteroid_qt') && distToCam < 18)
        || (o.kind === 'outpost' && distToCam < 8);

      if (!isMajor && !isSel && !isCrew && !isChildOfSel && !showByZoom) return;

      vec.copy(mv.scenePos).project(camera);
      if (vec.z < -1 || vec.z > 1) return;
      const sx = (vec.x * 0.5 + 0.5) * w;
      const sy = (-vec.y * 0.5 + 0.5) * h;
      if (sx < -40 || sx > w + 40 || sy < -20 || sy > h + 20) return;

      const prio = isSel ? 100 : (isCrew ? 80 : (o.kind === 'planet' ? 60 : (o.kind === 'gateway' ? 50 : (o.kind === 'star' ? 40 : 20))));
      candidates.push({ obj: o, sx, sy, prio, crew: crewByUuid[o.uuid] || 0, isSel });
    });

    // Include OM labels when zoomed into a selected planet/moon
    if (layers.oms && selectedObj && selectedObj.om && selectedObj.size > 0 && camDistTarget < 3.5) {
      MATH.computeProceduralOMs(selectedObj).forEach((om) => {
        const sc = MATH.toSceneCoords(om.x, om.y, om.z);
        vec.set(sc.x, sc.y, sc.z).project(camera);
        if (vec.z >= -1 && vec.z <= 1) {
          const sx = (vec.x * 0.5 + 0.5) * w;
          const sy = (-vec.y * 0.5 + 0.5) * h;
          candidates.push({ obj: { uuid: selectedObj.uuid + ':' + om.name, name: om.name, kind: 'om', z: 0 }, sx, sy, prio: 75, crew: 0, isSel: false, parentTarget: selectedObj });
        }
      });
    }

    candidates.sort((a, b) => b.prio - a.prio);

    // Simple 2D bounding-box cull so labels never stack on top of each other
    const placed = [];
    const visible = [];
    for (const c of candidates) {
      if (visible.length >= 42) break;
      const estW = Math.min(180, c.obj.name.length * 6.8 + 26 + (c.crew ? 22 : 0));
      const estH = 20;
      const x1 = c.sx - estW * 0.5;
      const y1 = c.sy - 26;
      const x2 = x1 + estW;
      const y2 = y1 + estH;
      let overlaps = false;
      if (!c.isSel && !c.crew) {
        for (const p of placed) {
          if (x1 < p.x2 && x2 > p.x1 && y1 < p.y2 && y2 > p.y1) {
            overlaps = true;
            break;
          }
        }
      }
      if (overlaps) continue;
      placed.push({ x1, y1, x2, y2 });
      visible.push(c);
    }

    // Reuse pooled DOM elements
    while (labelPool.length < visible.length) {
      const btn = el('button', 'sm-tag');
      btn.type = 'button';
      const dot = el('span', 'sm-tag-dot');
      const txt = el('span', 'sm-tag-txt');
      const cnt = el('span', 'sm-tag-cnt');
      btn.appendChild(dot);
      btn.appendChild(txt);
      btn.appendChild(cnt);
      btn.addEventListener('click', () => {
        if (btn._targetObj) selectObject(btn._targetObj, true);
      });
      refs.labelLayer.appendChild(btn);
      labelPool.push({ btn, dot, txt, cnt });
    }

    for (let i = 0; i < labelPool.length; i++) {
      const slot = labelPool[i];
      if (i >= visible.length) {
        slot.btn.hidden = true;
        slot.btn._targetObj = null;
        continue;
      }
      const c = visible[i];
      const km = KIND_META[c.obj.kind] || KIND_META.other;
      slot.btn.hidden = false;
      slot.btn._targetObj = c.parentTarget || c.obj;
      slot.btn.className = 'sm-tag' + (c.isSel ? ' active' : '') + (c.crew ? ' has-crew' : '') + (c.obj.kind === 'om' ? ' om' : '');
      slot.dot.style.background = c.obj.kind === 'om' ? '#5ee2ff' : km.color;
      slot.txt.textContent = c.obj.name;
      if (c.crew > 0) {
        slot.cnt.hidden = false;
        slot.cnt.textContent = String(c.crew);
      } else {
        slot.cnt.hidden = true;
      }
      slot.btn.style.transform = `translate3d(${Math.round(c.sx)}px, ${Math.round(c.sy - 14)}px, 0) translate(-50%, -100%)`;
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
        resizeRenderer();
        refreshUI();
        if (!rafId) rafId = window.requestAnimationFrame(renderFrame);
      } else if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
        lastFrameMs = 0;
      }
    },
    update(next) {
      if (next) Object.assign(liveState, next);
      if (built) refreshUI();
    },
  };
})();
